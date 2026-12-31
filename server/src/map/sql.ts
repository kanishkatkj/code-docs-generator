/** One piece of SQL. Strings and comments are never mistaken for commands. */
export interface Token {
  kind: 'word' | 'name' | 'text' | 'sign';
  /** Without quotes. */
  value: string;
  /** In capitals, for comparing. Empty for quoted names and text, because those are never commands. */
  word: string;
  start: number;
  end: number;
}

const SPACE = /\s+/y;
const WORD = /[\p{L}_][\p{L}\p{N}_$]*/uy;
const NUMBER = /\d[\w.]*/y;
const DOLLAR = /\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/uy;

/** Splits SQL into statements. Works for the common kinds: Postgres, MySQL, SQLite and SQL Server. */
export function readSql(sql: string): Token[][] {
  const mysql = isMysql(sql);
  const statements: Token[][] = [];
  let now: Token[] = [];
  let at = 0;
  const match = (pattern: RegExp) => {
    pattern.lastIndex = at;
    return pattern.exec(sql)?.[0];
  };
  const add = (kind: Token['kind'], end: number, value: string) => {
    now.push({ kind, value, word: kind === 'word' || kind === 'sign' ? value.toUpperCase() : '', start: at, end });
    at = end;
  };
  const lineEnd = () => {
    const end = sql.indexOf('\n', at);
    return end < 0 ? sql.length : end;
  };
  /** The end of something quoted. A doubled quote is part of the text. */
  const closing = (quote: string, slashes: boolean) => {
    for (let i = at + 1; i < sql.length; i++) {
      if (slashes && sql[i] === '\\') i++;
      else if (sql[i] === quote) {
        if (sql[i + 1] !== quote) return i + 1;
        i++;
      }
    }
    return sql.length;
  };

  while (at < sql.length) {
    const c = sql[at];
    const space = match(SPACE);
    if (space) at += space.length;
    else if (sql.startsWith('--', at) || (mysql && c === '#')) at = lineEnd();
    // Commands for the psql program, like \connect, end with the line.
    else if (c === '\\' && !now.length) at = lineEnd();
    else if (sql.startsWith('/*', at)) at = commentEnd(sql, at);
    else if (c === "'") {
      const end = closing("'", mysql || now.at(-1)?.word === 'E' && now.at(-1)?.end === at);
      add('text', end, sql.slice(at + 1, end - 1));
    } else if (c === '"' || c === '`' || (c === '[' && /[\p{L}_]/u.test(sql[at + 1] ?? ''))) {
      const end = closing(c === '[' ? ']' : c, false);
      add('name', end, sql.slice(at + 1, end - 1).replaceAll(c + c, c));
    } else if (c === '$' && match(DOLLAR)) {
      const quote = match(DOLLAR)!;
      const close = sql.indexOf(quote, at + quote.length);
      add('text', close < 0 ? sql.length : close + quote.length, sql.slice(at + quote.length, close < 0 ? undefined : close));
    } else if (c === ';') {
      at++;
      if (now.length) statements.push(now);
      // A backup holds the rows of a table as plain lines after this command.
      if (now[0]?.word === 'COPY' && now.at(-1)?.word === 'STDIN') {
        const end = sql.indexOf('\n\\.', at);
        at = end < 0 ? sql.length : end + 3;
      }
      now = [];
    } else {
      const text = match(WORD) ?? match(NUMBER);
      if (text) add('word', at + text.length, text);
      else add('sign', at + 1, c);
    }
  }
  if (now.length) statements.push(now);
  return statements;
}

/** MySQL has its own comments, escapes and ways to add an index. Backticks in a comment don't count. */
export const isMysql = (sql: string) => /\b(?:table|exists|column|add|into)\s+`|[(,]\s*`|\bENGINE\s*=/i.test(sql.replace(/--.*/g, ''));

function commentEnd(sql: string, start: number): number {
  let depth = 0;
  const edge = /\/\*|\*\//g;
  edge.lastIndex = start;
  for (let m = edge.exec(sql); m; m = edge.exec(sql)) {
    depth += m[0] === '/*' ? 1 : -1;
    if (!depth) return edge.lastIndex;
  }
  return sql.length;
}
