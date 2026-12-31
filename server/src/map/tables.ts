import ts from 'typescript';
import type { Project } from './project.ts';
import { isMysql, readSql, type Token } from './sql.ts';
import type { Column, Place, Problem, Reference, Table } from './types.ts';

/** Ways of describing tables in code instead of SQL. */
const IN_CODE: Record<string, string> = { '@prisma/client': 'Prisma', prisma: 'Prisma', 'drizzle-orm': 'Drizzle', typeorm: 'TypeORM', sequelize: 'Sequelize', mongoose: 'Mongoose', knex: 'Knex', '@mikro-orm/core': 'MikroORM' };

const TESTS = /(^|\/)(tests?|__tests__|fixtures?|__fixtures__|mocks?|examples?|seeds?)\//i;
/** Files, and parts of files, that undo a change. */
const UNDO_FILE = /(^|[/._-])(down|undo|rollback|revert)\.sql$/i;
const UNDO_PART = /^\s*--\s*(migrate:down|\+goose\s+down|\+migrate\s+down|@down|@undo)\b.*$/im;

/** Where a column's type ends. */
const AFTER_TYPE = new Set(['NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'CHECK', 'REFERENCES', 'COLLATE', 'CONSTRAINT', 'GENERATED', 'AS', 'AUTO_INCREMENT', 'AUTOINCREMENT', 'IDENTITY', 'COMMENT', 'ON', 'KEY', 'CHARSET', 'STORAGE', 'COMPRESSION', 'AFTER', 'FIRST', 'USING', 'INVISIBLE', 'VISIBLE', 'VIRTUAL', 'STORED']);
const NOT_COLUMNS = new Set(['PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'EXCLUDE']);
const NOT_COLUMNS_MYSQL = new Set(['KEY', 'INDEX', 'FULLTEXT', 'SPATIAL']);

/**
 * Follows a project's SQL files in order, like the database would: tables that are made, changed, renamed
 * and deleted. What is left at the end are the tables of today, each with the lines that made it.
 */
export function findTables(files: Map<string, string>, project: Project, packages: Record<string, string[]>): { tables: Table[]; problems: Problem[] } {
  const sql = [...files.keys()].filter((f) => f.endsWith('.sql') && !TESTS.test(f) && !UNDO_FILE.test(f))
    .sort(new Intl.Collator('en', { numeric: true }).compare);
  const database = new Database();
  for (const file of sql) database.run(file, files.get(file)!);
  const tables = [...database.tables.values()].map(({ names: _, ...t }) => t);
  return { tables, problems: [...database.problems, ...madeInCode(project), ...(tables.length ? [] : describedInCode(files, packages))] };
}

function describedInCode(files: Map<string, string>, packages: Record<string, string[]>): Problem[] {
  const prisma = [...files.keys()].find((f) => f.endsWith('.prisma'));
  const name = Object.keys(IN_CODE).find((p) => packages[p]);
  const [title, file] = prisma ? ['Prisma', prisma] : name ? [IN_CODE[name], packages[name][0]] : [];
  return title ? [{ kind: 'database', message: `Uses ${title} for its data. Its tables can't be read yet, only ones in .sql files.`, file: file!, lines: [1, 1] }] : [];
}

function madeInCode(project: Project): Problem[] {
  const problems: Problem[] = [];
  for (const source of project.sources) {
    if (project.isTest(source) || !/create\s+table/i.test(source.text)) continue;
    const look = (node: ts.Node): void => {
      const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) ? node.text : '';
      const name = /^\s*create\s+table\s+(?:if\s+not\s+exists\s+)?["`]?([\w.]*)/i.exec(text);
      if (name) problems.push({ kind: 'database', message: `The table ${name[1] ? `"${name[1]}"` : 'here'} is made by code. Only tables in .sql files can be read.`, ...project.place(node) });
      ts.forEachChild(node, look);
    };
    look(source);
  }
  return problems;
}

/** A reference, with its name so that a later change can remove it. */
type Building = Table & { names: Map<Reference, string> };

const key = (name: string) => name.toLowerCase();

class Database {
  readonly tables = new Map<string, Building>();
  readonly problems: Problem[] = [];
  private file = '';
  private sql = '';
  private mysql = false;
  private starts: number[] = [];

  run(file: string, content: string): void {
    this.file = file;
    this.sql = content.slice(0, UNDO_PART.exec(content)?.index);
    this.mysql = isMysql(this.sql);
    this.starts = [0];
    for (let i = this.sql.indexOf('\n'); i >= 0; i = this.sql.indexOf('\n', i + 1)) this.starts.push(i + 1);
    for (const tokens of readSql(this.sql)) this.statement(tokens);
  }

  private place(tokens: Token[]): Place {
    const line = (at: number) => {
      let [low, high] = [0, this.starts.length];
      while (high - low > 1) {
        const middle = (low + high) >> 1;
        if (this.starts[middle] <= at) low = middle;
        else high = middle;
      }
      return low + 1;
    };
    return { file: this.file, lines: [line(tokens[0].start), line(tokens.at(-1)!.end - 1)] };
  }

  private report(tokens: Token[], message: string): void {
    this.problems.push({ kind: 'database', message, ...this.place(tokens) });
  }

  private statement(tokens: Token[]): void {
    const read = new Reader(tokens);
    if (read.skip('CREATE')) {
      const temporary = ['TEMP', 'TEMPORARY'].some((w) => tokens.slice(1, 4).some((t) => t.word === w));
      while (read.skip('GLOBAL', 'LOCAL', 'TEMP', 'TEMPORARY', 'UNLOGGED', 'FOREIGN', 'VIRTUAL'));
      if (read.skip('TABLE') && !temporary) this.create(tokens, read);
    } else if (read.skip('ALTER')) {
      read.skip('FOREIGN');
      if (read.skip('TABLE')) this.alter(tokens, read);
    } else if (read.skip('DROP')) {
      read.skip('FOREIGN');
      if (read.skip('TABLE')) this.drop(read);
    } else if (read.skip('RENAME') && read.skip('TABLE')) {
      for (const part of split(read.rest())) {
        const each = new Reader(part);
        const from = each.name();
        each.skip('TO');
        this.rename(tokens, from, each.name());
      }
    } else if (read.skip('DO') && tokens.some((t) => t.kind === 'text' && /\b(create|alter|drop)\s+table\b/i.test(t.value))) {
      this.report(tokens, 'Tables are changed inside a block of code in this SQL file, which can\'t be followed.');
    }
  }

  private create(tokens: Token[], read: Reader): void {
    const softly = read.skipAll('IF', 'NOT', 'EXISTS');
    const name = read.name();
    if (!name) return;
    // One piece of a table that was split up. The whole table is already there.
    if (read.skipAll('PARTITION', 'OF')) return;
    if (this.tables.has(key(name))) {
      if (!softly) this.report(tokens, `The table "${name}" is made more than once. Only the first is shown.`);
      return;
    }
    const table: Building = { name, columns: [], references: [], ...this.place(tokens), names: new Map() };
    const body = read.brackets();
    if (!body) {
      this.report(tokens, `The columns of the table "${name}" come from something else, so they are unknown.`);
    } else {
      for (const part of split(body)) this.item(table, part);
      const extra = read.rest();
      if (extra.some((t) => t.word === 'INHERITS') || body.some((t, i) => t.word === 'LIKE' && (i === 0 || body[i - 1].word === ','))) {
        this.report(tokens, `Some columns of the table "${name}" are copied from another table, and are missing here.`);
      }
    }
    this.tables.set(key(name), table);
  }

  /** A column, or a rule about columns. */
  private item(table: Building, tokens: Token[]): void {
    const read = new Reader(tokens);
    const named = read.skip('CONSTRAINT') ? (NOT_COLUMNS.has(read.peek()) ? '' : read.name()) : '';
    const word = read.peek();
    if (word === 'LIKE') return;
    if (named || NOT_COLUMNS.has(word) || (this.mysql && NOT_COLUMNS_MYSQL.has(word))) {
      if (!read.skipAll('FOREIGN', 'KEY')) return;
      if (read.peek() !== '(') read.name();
      const columns = (read.brackets() ?? []).filter((t) => t.word !== ',').map((t) => t.value);
      if (read.skip('REFERENCES')) this.refer(table, columns, read, tokens, named);
      return;
    }
    const name = read.name(true);
    if (!name) return;
    const type: Token[] = [];
    for (let depth = 0; read.more(); read.next()) {
      const t = read.now()!;
      if (!depth && (AFTER_TYPE.has(t.word) || (type.length && t.word === 'CHARACTER' && read.peek(1) === 'SET'))) break;
      if (t.word === '(') depth++;
      if (t.word === ')') depth--;
      type.push(t);
    }
    const column: Column = { name, type: type.length ? this.sql.slice(type[0].start, type.at(-1)!.end).replace(/\s+/g, ' ') : '', ...this.place(tokens) };
    const old = table.columns.findIndex((c) => key(c.name) === key(name));
    if (old >= 0) table.columns[old] = column;
    else table.columns.push(column);
    let rule = '';
    for (let depth = 0; read.more(); read.next()) {
      const t = read.now()!;
      if (t.word === '(') depth++;
      else if (t.word === ')') depth--;
      else if (!depth && t.word === 'CONSTRAINT') rule = tokens[tokens.indexOf(t) + 1]?.value ?? '';
      else if (!depth && t.word === 'REFERENCES') {
        read.next();
        this.refer(table, [name], read, tokens, rule);
        break;
      }
    }
  }

  private refer(table: Building, columns: string[], read: Reader, tokens: Token[], name: string): void {
    const to = read.name();
    if (!to) return;
    const reference: Reference = { columns, table: to, ...this.place(tokens) };
    table.references.push(reference);
    // The name Postgres gives when there is none.
    table.names.set(reference, key(name || `${table.name.split('.').at(-1)}_${columns.join('_')}_fkey`));
  }

  private alter(tokens: Token[], read: Reader): void {
    const softly = read.skipAll('IF', 'EXISTS');
    read.skip('ONLY');
    const name = read.name();
    const table = this.tables.get(key(name));
    if (!table) {
      if (name && !softly) this.report(tokens, `The table "${name}" is changed, but nothing in the SQL files makes it.`);
      return;
    }
    for (const part of split(read.rest())) this.change(table, part);
  }

  private change(table: Building, tokens: Token[]): void {
    const read = new Reader(tokens);
    const column = (name: string) => table.columns.find((c) => key(c.name) === key(name));
    if (read.skip('ADD')) {
      read.skip('COLUMN');
      read.skipAll('IF', 'NOT', 'EXISTS');
      const several = read.peek() === '(' ? read.brackets() : undefined;
      for (const part of several ? split(several) : [read.rest()]) if (part.length) this.item(table, part);
    } else if (read.skip('DROP')) {
      const rule = read.skip('CONSTRAINT') || read.skipAll('FOREIGN', 'KEY');
      if (!rule && (read.skip('INDEX', 'PRIMARY', 'CHECK') || (this.mysql && read.skip('KEY')))) return;
      if (!rule) read.skip('COLUMN');
      read.skipAll('IF', 'EXISTS');
      const name = key(read.name(true));
      if (rule) table.references = table.references.filter((r) => table.names.get(r) !== name);
      else {
        table.columns = table.columns.filter((c) => key(c.name) !== name);
        table.references = table.references.filter((r) => !r.columns.some((c) => key(c) === name));
      }
    } else if (read.skip('RENAME')) {
      if (read.skip('CONSTRAINT')) {
        const from = key(read.name(true));
        read.skip('TO');
        const to = key(read.name(true));
        for (const [r, name] of table.names) if (name === from) table.names.set(r, to);
      } else if (read.skip('TO', 'AS')) this.rename(tokens, table.name, read.name());
      else if (!(this.mysql && read.skip('INDEX', 'KEY'))) {
        read.skip('COLUMN');
        const from = read.name(true);
        read.skip('TO');
        this.renameColumn(table, from, read.name(true));
      }
    } else if (read.skip('MODIFY')) {
      read.skip('COLUMN');
      this.item(table, read.rest());
    } else if (read.skip('CHANGE')) {
      read.skip('COLUMN');
      const from = read.name(true);
      this.renameColumn(table, from, new Reader(read.rest()).name(true));
      this.item(table, read.rest());
    } else if (read.skip('ALTER')) {
      read.skip('COLUMN');
      const changed = column(read.name(true));
      read.skipAll('SET', 'DATA');
      if (!changed || !read.skip('TYPE')) return;
      const type = until(read.rest(), 'USING', 'COLLATE');
      if (type.length) changed.type = this.sql.slice(type[0].start, type.at(-1)!.end).replace(/\s+/g, ' ');
    }
  }

  private renameColumn(table: Building, from: string, to: string): void {
    const column = table.columns.find((c) => key(c.name) === key(from));
    if (!column || !to) return;
    column.name = to;
    for (const r of table.references) r.columns = r.columns.map((c) => (key(c) === key(from) ? to : c));
  }

  private rename(tokens: Token[], from: string, to: string): void {
    const table = this.tables.get(key(from));
    if (!to) return;
    if (!table) return this.report(tokens, `The table "${from}" is renamed, but nothing in the SQL files makes it.`);
    // The new name has no schema in front, but the table stays in the same one.
    const schema = from.includes('.') && !to.includes('.') ? `${from.slice(0, from.lastIndexOf('.'))}.` : '';
    this.tables.delete(key(from));
    table.name = schema + to;
    this.tables.set(key(table.name), table);
    for (const t of this.tables.values()) for (const r of t.references) if (key(r.table) === key(from)) r.table = table.name;
  }

  private drop(read: Reader): void {
    read.skipAll('IF', 'EXISTS');
    const all = read.rest();
    for (const part of split(all)) {
      const name = key(new Reader(part).name());
      this.tables.delete(name);
      // Without CASCADE the other tables keep pointing to it. SQLite projects delete a table and make it again this way.
      if (all.at(-1)?.word === 'CASCADE') for (const t of this.tables.values()) t.references = t.references.filter((r) => key(r.table) !== name);
    }
  }
}

/** Splits at commas that aren't inside brackets. */
function split(tokens: Token[]): Token[][] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const t of tokens) {
    if (t.word === '(') depth++;
    if (t.word === ')') depth--;
    if (t.word === ',' && !depth) parts.push([]);
    else parts.at(-1)!.push(t);
  }
  return parts.filter((p) => p.length);
}

const until = (tokens: Token[], ...words: string[]) => {
  const end = tokens.findIndex((t) => words.includes(t.word));
  return end < 0 ? tokens : tokens.slice(0, end);
};

/** Reads a statement from left to right. */
class Reader {
  private at = 0;
  private readonly tokens: Token[];
  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }
  now = () => this.tokens[this.at] as Token | undefined;
  peek = (ahead = 0) => this.tokens[this.at + ahead]?.word ?? '';
  next = () => { this.at++; };
  more = () => this.at < this.tokens.length;
  rest = () => this.tokens.slice(this.at);

  /** Passes one of these words, if it comes next. */
  skip(...words: string[]): boolean {
    if (!this.peek() || !words.includes(this.peek())) return false;
    this.at++;
    return true;
  }

  /** Passes these words, if all of them come next. */
  skipAll(...words: string[]): boolean {
    if (!words.every((w, i) => this.peek(i) === w)) return false;
    this.at += words.length;
    return true;
  }

  /** A name like users or shop.users. The usual schemas are left out, because the same table is often written both ways. */
  name(single = false): string {
    const parts: string[] = [];
    while (this.now() && (this.now()!.kind === 'word' || this.now()!.kind === 'name')) {
      parts.push(this.now()!.value);
      this.at++;
      if (single || this.peek() !== '.') break;
      this.at++;
    }
    if (parts.length > 1 && /^(public|dbo|main)$/i.test(parts[0])) parts.shift();
    return parts.join('.');
  }

  /** What is inside the brackets that come next. */
  brackets(): Token[] | undefined {
    if (this.peek() !== '(') return undefined;
    const from = ++this.at;
    for (let depth = 1; this.more(); this.at++) {
      if (this.peek() === '(') depth++;
      if (this.peek() === ')' && !--depth) return this.tokens.slice(from, this.at++);
    }
    return this.tokens.slice(from);
  }
}
