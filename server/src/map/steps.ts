import ts from 'typescript';
import { bare, walk, type Project } from './project.ts';
import { readSql } from './sql.ts';
import type { Step, Table, TableUse } from './types.ts';

type Func = ts.FunctionLikeDeclaration;
const hasBody = (n: ts.Node): n is Func => ts.isFunctionLike(n) && !!(n as Func).body;

/** Gives the number of the function behind a handler or check, or nothing when it comes from a package. */
export type Follow = (node: ts.Node, known?: ts.Node) => number | undefined;

/**
 * Follows what a function uses: other functions of the project, and database tables in its SQL.
 * It says what a function can use. What really happens depends on the request.
 */
export function stepFinder(project: Project, tables: Table[]): { steps: Step[]; follow: Follow } {
  const steps: Step[] = [];
  const numbers = new Map<ts.Node, number>();
  const known = new Map(tables.map((t) => [t.name.toLowerCase(), t.name]));
  const sources = new Set(project.sources.filter((s) => !s.fileName.endsWith('.d.ts') && !project.isTest(s)));

  /** If the last answer of `behind` is a function that makes the real one. */
  let made = false;

  /** Where the code behind an expression is: a function, or only its description in an interface. */
  function behind(node: ts.Node | undefined, depth = 0): ts.Node | undefined {
    if (!node || depth > 8) return undefined;
    if (ts.isExpression(node)) node = bare(node);
    if (hasBody(node)) return sources.has(node.getSourceFile()) ? node : undefined;
    if (ts.isMethodSignature(node) || ts.isPropertySignature(node)) {
      // Something like `name: string` is not a function.
      const callable = project.checker.getTypeAtLocation(node).getNonNullableType().getCallSignatures().length > 0;
      return callable && sources.has(node.getSourceFile()) ? node : undefined;
    }
    if (ts.isIdentifier(node)) return behind(project.declaration(node), depth + 1);
    // exports.create = ...
    if (ts.isPropertyAccessExpression(node) && ts.isBinaryExpression(node.parent) && node.parent.left === node) return behind(node.parent.right, depth + 1);
    if (ts.isPropertyAccessExpression(node)) return behind(project.declaration(node.name), depth + 1);
    if (ts.isShorthandPropertyAssignment(node)) return behind(project.checker.getShorthandAssignmentValueSymbol(node)?.valueDeclaration, depth + 1);
    if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node)) return behind(node.initializer, depth + 1);
    if (ts.isExportAssignment(node)) return behind(node.expression, depth + 1);
    if (ts.isBinaryExpression(node)) return behind(node.right, depth + 1);
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) return node.members.find((m) => ts.isConstructorDeclaration(m) && m.body);
    if (ts.isCallExpression(node)) {
      const callee = bare(node.expression);
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'bind') return behind(callee.expression, depth + 1);
      // catchAsync(create) runs `create`. requireRole('admin') runs what requireRole returns.
      const inside = wrapped(node, depth);
      if (inside) return inside;
      made = true;
      return behind(callee, depth + 1);
    }
    return undefined;
  }

  /** The handler in `catchAsync(handler)`. Other functions can be given too, so it has to look like a handler. */
  function wrapped(call: ts.CallExpression, depth = 0): ts.Node | undefined {
    for (const a of call.arguments) {
      const inner = bare(a);
      const found = hasBody(inner) || ts.isIdentifier(inner) || ts.isPropertyAccessExpression(inner) ? behind(inner, depth + 1) : undefined;
      if (found && hasBody(found) && (found.parameters.length > 1 || /^_?req(uest)?$/.test(found.parameters[0]?.name.getText() ?? ''))) return found;
    }
    return undefined;
  }

  function add(node: ts.Node): number {
    const old = numbers.get(node);
    if (old !== undefined) return old;
    const step: Step = { name: nameOf(node), ...project.place(node), calls: [], tables: [] };
    const number = steps.push(step) - 1;
    numbers.set(node, number);
    if (hasBody(node)) look(node, step);
    return number;
  }

  function look(func: Func, step: Step): void {
    const calls = new Set<number>();
    const uses = new Map<string, TableUse>();
    const use = (found: ts.Node | undefined) => {
      // A function inside this one is already part of it.
      for (let n = found; n; n = n.parent) if (n === func) return;
      if (found) calls.add(add(found));
    };
    walk(func, (node) => {
      for (const t of tablesIn(node)) {
        const before = uses.get(t.name);
        uses.set(t.name, { name: t.name, changed: t.changed || !!before?.changed });
      }
      if (ts.isTaggedTemplateExpression(node)) use(behind(node.tag));
      if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return;
      const callee = bare(node.expression);
      if (ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee)) {
        const found = behind(callee);
        // For a query, the table says more than the function that sends it.
        const query = found && !hasBody(found) && node.arguments?.some((a) => tablesIn(a).length || namedText(a).length);
        if (!query) use(found);
      }
      for (const a of node.arguments ?? []) {
        for (const t of namedText(a)) uses.set(t.name, { name: t.name, changed: t.changed || !!uses.get(t.name)?.changed });
        // rows.map(toUser)
        if (ts.isIdentifier(a)) {
          const given = behind(a);
          if (given && hasBody(given)) use(given);
        }
      }
    });
    step.calls = [...calls];
    step.tables = [...uses.values()];
  }

  /** Tables in SQL that is kept under a name, like `db.query(FIND_USER)`. */
  function namedText(node: ts.Node): TableUse[] {
    if (!ts.isIdentifier(node)) return [];
    const d = project.declaration(node);
    return d && ts.isVariableDeclaration(d) && d.initializer ? tablesIn(bare(d.initializer)) : [];
  }

  function tablesIn(node: ts.Node): TableUse[] {
    if (!known.size) return [];
    const text = ts.isStringLiteralLike(node) ? node.text
      : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((s) => ` ${ts.isIdentifier(s.expression) ? plainText(s.expression) : '_'} ${s.literal.text}`).join('') : '';
    // Normal sentences have words like "from" too.
    if (!/^\s*(--.*\n\s*)*(\(|select|insert|update|delete|with|merge|replace|FROM|(LEFT |INNER |RIGHT )?JOIN)\b/i.test(text) || !/\b(from|join|into|update)\b/i.test(text)) return [];
    const found: TableUse[] = [];
    for (const statement of readSql(text)) {
      statement.forEach((t, i) => {
        if (!['FROM', 'JOIN', 'INTO', 'UPDATE'].includes(t.word)) return;
        let next = i + 1;
        if (statement[next]?.word === 'ONLY') next++;
        // shop.users is looked up as it is, and then without the schema.
        const first = statement[next]?.value.toLowerCase();
        const full = statement[next + 1]?.word === '.' ? `${first}.${statement[next + 2]?.value.toLowerCase()}` : first;
        const name = full && (known.get(full) ?? known.get(full.replace(/^(public|dbo|main)\./, '')));
        if (name) found.push({ name, changed: t.word === 'INTO' || t.word === 'UPDATE' || statement[i - 1]?.word === 'DELETE' });
      });
    }
    return found;
  }

  function plainText(node: ts.Identifier): string {
    const d = project.declaration(node);
    const value = d && ts.isVariableDeclaration(d) && d.initializer && bare(d.initializer);
    return value && ts.isStringLiteralLike(value) ? value.text : '_';
  }

  return {
    steps,
    follow: (node, func) => {
      made = false;
      const named = behind(node);
      // The routes were followed further, so they know which function was made.
      const found = (made || !named) && func && hasBody(func) && sources.has(func.getSourceFile()) ? func : named;
      return found && add(found);
    },
  };
}

/** The name people know a function by. Empty when it has none. */
function nameOf(node: ts.Node): string {
  const own = (node as ts.NamedDeclaration).name;
  const { parent } = node;
  if (ts.isConstructorDeclaration(node)) return `new ${node.parent.name?.text ?? 'class'}`;
  if (own) {
    const owner = (ts.isClassLike(parent) || ts.isInterfaceDeclaration(parent)) && parent.name ? `${parent.name.text}.` : '';
    return owner + own.getText();
  }
  for (let n: ts.Node = parent; n && !ts.isStatement(n); n = n.parent) {
    if (ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) return n.name.getText();
    if (ts.isPropertyDeclaration(n)) return `${n.parent.name ? `${n.parent.name.text}.` : ''}${n.name.getText()}`;
    if (ts.isBinaryExpression(n) && ts.isPropertyAccessExpression(n.left)) return n.left.name.text;
    // A function that is given to another one has no name, unless the result gets one, like `const create = catchAsync(() => {})`.
    if (!ts.isCallExpression(n) && !ts.isParenthesizedExpression(n) && !ts.isAsExpression(n)) break;
  }
  return '';
}
