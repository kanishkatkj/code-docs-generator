import ts from 'typescript';
import { askedFor, bare, functionBehind, walk, type Project } from './project.ts';
import type { Follow } from './steps.ts';
import { exportTarget } from './structure.ts';
import type { Guard, Place, Problem, Route } from './types.ts';

/*
 * Express routes can't be read off the page: a path is spread over the files that mount each
 * router, and routers get passed around, built in loops and returned from functions. So this
 * follows the code in the order it would run, keeping track of routers, functions and text.
 * It is only a simulation. No code from the project ever runs.
 */

const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);
const LOOPS = new Set(['forEach', 'map', 'flatMap']);
const MAX_STEPS = 300_000;

interface Path {
  text: string;
  /** A regular expression instead of plain text. */
  pattern: boolean;
}
interface Router {
  app: boolean;
  place: Place;
  events: Event[];
  mounted: boolean;
}
type Event = Place & { conditional: boolean } & (
  | { type: 'route'; method: string; paths: Path[]; guards: Guard[]; step?: number }
  | { type: 'use'; paths: Path[]; items: (Guard | Router)[] }
  /** A check for every route of this router with `:name` in its own path. */
  | { type: 'param'; paths: Path[]; name: string; guard: Guard }
);
type Func = ts.FunctionLikeDeclaration;
type Value =
  | { kind: 'router'; router: Router }
  | { kind: 'path'; router: Router; paths: Path[] | undefined }
  | { kind: 'function'; node: Func; scope: Scope; self?: Value }
  | { kind: 'class'; node: ts.ClassLikeDeclaration; scope: Scope }
  | { kind: 'object'; props: Map<string, Value>; made?: ts.ClassLikeDeclaration }
  | { kind: 'array'; items: Value[]; names?: ts.Expression[] }
  | { kind: 'text' | 'pattern'; text: string }
  | { kind: 'package'; name: string; path: string[] }
  /** Something real that has nothing to do with routes. */
  | { kind: 'other' }
  | { kind: 'unknown' };
interface Scope {
  vars: Map<ts.Node, Value>;
  parent?: Scope;
  self?: Value;
}
interface Module {
  scope: Scope;
  /** `module.exports` and `export default`. */
  exports: Map<string, Value>;
  whole?: Value;
}

const OTHER: Value = { kind: 'other' };
const UNKNOWN: Value = { kind: 'unknown' };
const isFunc = (n: ts.Node): n is Func => ts.isFunctionLike(n) && 'body' in n;

export function findRoutes(project: Project, follow: Follow): { routes: Route[]; problems: Problem[] } {
  const problems: Problem[] = [];
  const routers: Router[] = [];
  const modules = new Map<ts.SourceFile, Module>();
  const running = new Set<ts.Node>();
  const ran = new Set<ts.Node>();
  const seenCalls = new Set<ts.Node>();
  const sources = project.sources.filter((s) => !project.isTest(s));
  let steps = 0;
  let conditions = 0;

  const report = (kind: Problem['kind'], node: ts.Node, message: string) => {
    const at = project.place(node);
    if (!problems.some((p) => p.kind === kind && p.file === at.file && p.lines[0] === at.lines[0])) problems.push({ kind, message, ...at });
  };

  // Following every function would take far too long, so only those that can lead to a route are followed.
  const useful = findUseful(project, sources);

  // --- Names -------------------------------------------------------------------------------

  const lookUp = (scope: Scope | undefined, d: ts.Node): Value | undefined => {
    for (let s = scope; s; s = s.parent) if (s.vars.has(d)) return s.vars.get(d);
  };

  function moduleValue(asked: string, from: ts.SourceFile): Value {
    const file = project.target(asked, from);
    const source = file ? project.source(file) : undefined;
    if (!source) return file || asked.startsWith('.') ? UNKNOWN : { kind: 'package', name: asked.replace(/^node:/, ''), path: [] };
    const module = runModule(source);
    if (module.whole) return module.whole;
    const props = new Map(module.exports);
    const symbol = project.checker.getSymbolAtLocation(source);
    for (const e of symbol ? project.checker.getExportsOfModule(symbol) : []) {
      if (!props.has(e.name)) props.set(e.name, exportValue(e));
    }
    return { kind: 'object', props };
  }

  function exportValue(symbol: ts.Symbol): Value {
    const real = symbol.flags & ts.SymbolFlags.Alias ? project.checker.getAliasedSymbol(symbol) : symbol;
    const d = real.valueDeclaration ?? real.declarations?.[0];
    if (!d) {
      const via = symbol.declarations?.[0];
      return via ? importValue(via) : UNKNOWN;
    }
    return declaredValue(d) ?? UNKNOWN;
  }

  /** The value of something declared at the top of any file. */
  function declaredValue(d: ts.Declaration): Value | undefined {
    const source = d.getSourceFile();
    if (ts.isSourceFile(d)) return moduleValue(`./${source.fileName.split('/').pop()}`, source);
    const module = runModule(source);
    if (ts.isExportAssignment(d)) return module.exports.get('default');
    return lookUp(module.scope, d);
  }

  /** What an import brings in, when the compiler can't follow it: packages and `require` style files. */
  function importValue(d: ts.Node): Value {
    let from: ts.Node = d;
    while (from && !ts.isImportDeclaration(from) && !ts.isExportDeclaration(from) && !ts.isImportEqualsDeclaration(from)) from = from.parent;
    if (!from) return UNKNOWN;
    const spec = ts.isImportEqualsDeclaration(from) ? (ts.isExternalModuleReference(from.moduleReference) ? from.moduleReference.expression : undefined) : from.moduleSpecifier;
    if (!spec || !ts.isStringLiteralLike(spec)) return UNKNOWN;
    const module = moduleValue(spec.text, d.getSourceFile());
    if (ts.isNamespaceImport(d) || ts.isImportEqualsDeclaration(d)) return module;
    const name = ts.isImportSpecifier(d) || ts.isExportSpecifier(d) ? (d.propertyName ?? d.name).text : 'default';
    if (module.kind === 'object' && module.props.has(name)) return module.props.get(name)!;
    return name === 'default' ? module : property(module, name);
  }

  function nameValue(node: ts.Identifier, scope: Scope): Value {
    const symbol = ts.isShorthandPropertyAssignment(node.parent) ? project.checker.getShorthandAssignmentValueSymbol(node.parent) : project.checker.getSymbolAtLocation(node);
    const direct = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    if (!symbol || !direct) return UNKNOWN;
    const known = lookUp(scope, direct);
    if (known) return known;
    if (symbol.flags & ts.SymbolFlags.Alias) {
      const d = project.declaration(node);
      return (d && declaredValue(d)) ?? importValue(direct);
    }
    return UNKNOWN;
  }

  function property(value: Value, name: string): Value {
    if (value.kind === 'package') return { ...value, path: [...value.path, name] };
    if (value.kind === 'object') {
      if (value.props.has(name)) return value.props.get(name)!;
      for (let c = value.made; c; c = parentClass(c)) {
        const m = c.members.find((x) => (ts.isMethodDeclaration(x) || ts.isGetAccessor(x)) && x.name.getText() === name);
        if (m && ts.isMethodDeclaration(m)) return { kind: 'function', node: m, scope: runModule(c.getSourceFile()).scope, self: value };
        if (m) return callFunction({ kind: 'function', node: m as Func, scope: runModule(c.getSourceFile()).scope, self: value }, []);
      }
      return UNKNOWN;
    }
    if (value.kind === 'class') {
      const m = value.node.members.find((x) => ts.isMethodDeclaration(x) && x.name.getText() === name);
      return m ? { kind: 'function', node: m as Func, scope: value.scope, self: value } : UNKNOWN;
    }
    return value.kind === 'unknown' ? UNKNOWN : OTHER;
  }

  function parentClass(node: ts.ClassLikeDeclaration): ts.ClassLikeDeclaration | undefined {
    const parent = node.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0].expression;
    const d = parent && project.declaration(parent);
    return d && ts.isClassLike(d) && d !== node ? d : undefined;
  }

  // --- Running ----------------------------------------------------------------------------

  function runModule(source: ts.SourceFile): Module {
    const existing = modules.get(source);
    if (existing) return existing;
    const module: Module = { scope: { vars: new Map() }, exports: new Map() };
    modules.set(source, module);
    const outer = conditions;
    conditions = 0;
    for (const s of source.statements) {
      if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)) {
        const file = project.target(s.moduleSpecifier.text, source);
        const used = file && project.source(file);
        if (used) runModule(used);
      }
    }
    runBlock(source.statements, module.scope);
    conditions = outer;
    return module;
  }

  /** Runs statements in order. Gives back what they return, preferring a value that is known. */
  function runBlock(statements: readonly ts.Statement[], scope: Scope): Value | undefined {
    for (const s of statements) if (ts.isFunctionDeclaration(s)) scope.vars.set(s, { kind: 'function', node: s, scope });
    let result: Value | undefined;
    for (const s of statements) result = better(result, run(s, scope));
    return result;
  }

  function sometimes<T>(work: () => T): T {
    conditions++;
    try { return work(); } finally { conditions--; }
  }

  function run(s: ts.Statement, scope: Scope): Value | undefined {
    if (ts.isVariableStatement(s)) return void s.declarationList.declarations.forEach((d) => declare(d, scope));
    if (ts.isExpressionStatement(s)) return void evaluate(s.expression, scope);
    if (ts.isReturnStatement(s)) return s.expression ? evaluate(s.expression, scope) : undefined;
    if (ts.isBlock(s)) return runBlock(s.statements, scope);
    if (ts.isClassDeclaration(s)) return void scope.vars.set(s, { kind: 'class', node: s, scope });
    if (ts.isExportAssignment(s)) return void modules.get(s.getSourceFile())!.exports.set('default', evaluate(s.expression, scope));
    if (ts.isIfStatement(s)) {
      evaluate(s.expression, scope);
      return sometimes(() => better(run(s.thenStatement, scope), s.elseStatement && run(s.elseStatement, scope)));
    }
    if (ts.isForOfStatement(s)) {
      const list = evaluate(s.expression, scope);
      const items = list.kind === 'array' ? list.items : [UNKNOWN];
      let result: Value | undefined;
      for (const item of items) {
        const inner: Scope = { vars: new Map(), parent: scope };
        if (ts.isVariableDeclarationList(s.initializer)) bind(s.initializer.declarations[0].name, item, inner);
        result = better(result, run(s.statement, inner));
      }
      return result;
    }
    if (ts.isTryStatement(s)) {
      const main = runBlock(s.tryBlock.statements, scope);
      const failed = s.catchClause && sometimes(() => runBlock(s.catchClause!.block.statements, scope));
      return better(better(main, failed), s.finallyBlock && runBlock(s.finallyBlock.statements, scope));
    }
    if (ts.isSwitchStatement(s)) return sometimes(() => s.caseBlock.clauses.map((c) => runBlock(c.statements, scope)).reduce(better, undefined));
    if (ts.isForStatement(s) || ts.isWhileStatement(s) || ts.isDoStatement(s) || ts.isForInStatement(s)) return sometimes(() => run(s.statement, scope));
    if (ts.isLabeledStatement(s)) return run(s.statement, scope);
    return undefined;
  }

  function better(a: Value | undefined, b: Value | undefined): Value | undefined {
    const rank = (v?: Value) => (!v ? 0 : v.kind === 'unknown' ? 1 : v.kind === 'other' ? 2 : 3);
    return rank(b) > rank(a) ? b : a;
  }

  function declare(d: ts.VariableDeclaration, scope: Scope): void {
    if (d.initializer) bind(d.name, evaluate(d.initializer, scope), scope);
    else scope.vars.set(d, UNKNOWN);
  }

  /** Gives a name its value, also for `const { a, b: [c] } = value`. */
  function bind(name: ts.BindingName, value: Value, scope: Scope): void {
    if (ts.isIdentifier(name)) return void scope.vars.set(name.parent, value);
    name.elements.forEach((e, i) => {
      if (!ts.isBindingElement(e)) return;
      let part: Value = UNKNOWN;
      if (ts.isArrayBindingPattern(name)) part = value.kind === 'array' ? (value.items[i] ?? UNKNOWN) : UNKNOWN;
      else if (!e.dotDotDotToken) part = property(value, (e.propertyName ?? e.name).getText());
      if (part.kind === 'unknown' && e.initializer) part = evaluate(e.initializer, scope);
      bind(e.name, part, scope);
    });
  }

  function assign(target: ts.Expression, value: Value, scope: Scope): void {
    const exported = exportTarget(target);
    const module = modules.get(target.getSourceFile())!;
    if (exported !== undefined) {
      if (exported === '') module.whole = value;
      else if (module.whole?.kind === 'object') module.whole.props.set(exported, value);
      else module.exports.set(exported, value);
      return;
    }
    if (ts.isIdentifier(target)) {
      const d = project.declaration(target);
      for (let s: Scope | undefined = scope; d && s; s = s.parent) if (s.vars.has(d)) return void s.vars.set(d, value);
    } else if (ts.isPropertyAccessExpression(target)) {
      const owner = evaluate(target.expression, scope);
      if (owner.kind === 'object') owner.props.set(target.name.text, value);
    }
  }

  function callFunction(f: Value & { kind: 'function' }, args: Value[]): Value {
    const { node } = f;
    if (!node.body || running.has(node)) return OTHER;
    // A short helper such as `(name) => `/api/${name}`` is always worth following, for its text.
    const short = !ts.isBlock(node.body) || (node.body.statements.length === 1 && ts.isReturnStatement(node.body.statements[0]));
    if (!useful.has(node) && !short && !args.some((a) => holdsRouter(a))) return OTHER;
    running.add(node);
    ran.add(node);
    const scope: Scope = { vars: new Map(), parent: f.scope, self: f.self ?? f.scope.self };
    node.parameters.forEach((p, i) => {
      let value = p.dotDotDotToken ? { kind: 'array', items: args.slice(i) } as Value : (args[i] ?? UNKNOWN);
      if (value.kind === 'unknown' && p.initializer) value = evaluate(p.initializer, scope);
      bind(p.name, value, scope);
      if (ts.isConstructorDeclaration(node) && ts.getModifiers(p)?.length && scope.self?.kind === 'object') scope.self.props.set(p.name.getText(), value);
    });
    const result = ts.isBlock(node.body) ? runBlock(node.body.statements, scope) : evaluate(node.body, scope);
    running.delete(node);
    return result ?? OTHER;
  }

  /** Whoever is handed a router may add routes to it, even if that couldn't be seen beforehand. */
  function holdsRouter(value: Value, depth = 0): boolean {
    if (value.kind === 'router') return true;
    if (depth > 2) return false;
    if (value.kind === 'array') return value.items.some((v) => holdsRouter(v, depth + 1));
    return value.kind === 'object' && [...value.props.values()].some((v) => holdsRouter(v, depth + 1));
  }

  function construct(node: ts.ClassLikeDeclaration, scope: Scope, args: Value[], self: Value & { kind: 'object' }): void {
    if (running.has(node)) return;
    running.add(node);
    const parent = parentClass(node);
    const maker = node.members.find((m) => ts.isConstructorDeclaration(m) && m.body) as ts.ConstructorDeclaration | undefined;
    if (parent && !maker) construct(parent, runModule(parent.getSourceFile()).scope, args, self);
    const inside: Scope = { vars: new Map(), parent: scope, self };
    for (const m of node.members) if (ts.isPropertyDeclaration(m) && m.initializer) self.props.set(m.name.getText(), evaluate(m.initializer, inside));
    if (maker) {
      useful.add(maker);
      callFunction({ kind: 'function', node: maker, scope, self }, args);
    }
    running.delete(node);
  }

  // --- Values -----------------------------------------------------------------------------

  function evaluate(raw: ts.Expression, scope: Scope): Value {
    if (++steps > MAX_STEPS) return UNKNOWN;
    const node = bare(raw);
    if (ts.isIdentifier(node)) return nameValue(node, scope);
    if (ts.isStringLiteralLike(node)) return { kind: 'text', text: node.text };
    if (ts.isRegularExpressionLiteral(node)) return { kind: 'pattern', text: node.text };
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return { kind: 'function', node, scope };
    if (ts.isClassExpression(node)) return { kind: 'class', node, scope };
    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      for (let s: Scope | undefined = scope; s; s = s.parent) if (s.self) return s.self;
      return UNKNOWN;
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      for (const part of node.templateSpans) {
        const value = evaluate(part.expression, scope);
        if (value.kind !== 'text') return UNKNOWN;
        text += value.text + part.literal.text;
      }
      return { kind: 'text', text };
    }
    if (ts.isNumericLiteral(node)) return { kind: 'text', text: node.text };
    if (ts.isArrayLiteralExpression(node)) {
      const items: Value[] = [];
      const names: ts.Expression[] = [];
      for (const e of node.elements) {
        const value = evaluate(ts.isSpreadElement(e) ? e.expression : e, scope);
        const inner = !ts.isSpreadElement(e) ? undefined : value.kind === 'array' ? value : { items: [UNKNOWN], names: undefined };
        items.push(...(inner?.items ?? [value]));
        names.push(...(inner ? (inner.names ?? inner.items.map(() => e as ts.Expression)) : [e]));
      }
      return { kind: 'array', items, names };
    }
    if (ts.isObjectLiteralExpression(node)) return objectValue(node, scope);
    if (ts.isConditionalExpression(node)) return sometimes(() => better(evaluate(node.whenTrue, scope), evaluate(node.whenFalse, scope))!);
    if (ts.isBinaryExpression(node)) return binaryValue(node, scope);
    if (ts.isPropertyAccessExpression(node)) {
      if (exportTarget(node) !== undefined) {
        const module = modules.get(node.getSourceFile())!;
        const name = exportTarget(node)!;
        return name === '' ? (module.whole ?? { kind: 'object', props: module.exports }) : (module.exports.get(name) ?? UNKNOWN);
      }
      const constant = enumText(node);
      return constant ?? property(evaluate(node.expression, scope), node.name.text);
    }
    if (ts.isElementAccessExpression(node)) {
      const owner = evaluate(node.expression, scope);
      const key = evaluate(node.argumentExpression, scope);
      if (key.kind !== 'text') return UNKNOWN;
      return owner.kind === 'array' ? (owner.items[Number(key.text)] ?? UNKNOWN) : property(owner, key.text);
    }
    if (ts.isNewExpression(node)) {
      const made = evaluate(node.expression, scope);
      const args = (node.arguments ?? []).map((a) => evaluate(a, scope));
      if (made.kind === 'class') {
        const self = { kind: 'object' as const, props: new Map<string, Value>(), made: made.node };
        construct(made.node, made.scope, args, self);
        return self;
      }
      return made.kind === 'package' ? callPackage(made, node) : OTHER;
    }
    if (ts.isCallExpression(node)) return callValue(node, scope);
    if (ts.isPrefixUnaryExpression(node)) evaluate(node.operand, scope);
    else if (ts.isVoidExpression(node) || ts.isTypeOfExpression(node)) evaluate(node.expression, scope);
    return OTHER;
  }

  function enumText(node: ts.PropertyAccessExpression): Value | undefined {
    const d = project.declaration(node.name);
    const value = d && ts.isEnumMember(d) ? project.checker.getConstantValue(d) : undefined;
    return value === undefined ? undefined : { kind: 'text', text: String(value) };
  }

  function objectValue(node: ts.ObjectLiteralExpression, scope: Scope): Value {
    const props = new Map<string, Value>();
    const self: Value = { kind: 'object', props };
    for (const p of node.properties) {
      if (ts.isSpreadAssignment(p)) {
        const inner = evaluate(p.expression, scope);
        if (inner.kind === 'object') for (const [k, v] of inner.props) props.set(k, v);
        continue;
      }
      const name = ts.isStringLiteralLike(p.name) ? p.name.text : p.name.getText();
      if (ts.isPropertyAssignment(p)) props.set(name, evaluate(p.initializer, scope));
      else if (ts.isShorthandPropertyAssignment(p)) props.set(name, nameValue(p.name, scope));
      else if (ts.isMethodDeclaration(p)) props.set(name, { kind: 'function', node: p, scope, self });
    }
    return self;
  }

  function binaryValue(node: ts.BinaryExpression, scope: Scope): Value {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.EqualsToken) {
      const value = evaluate(node.right, scope);
      assign(node.left, value, scope);
      return value;
    }
    const left = evaluate(node.left, scope);
    if ([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(op)) {
      const right = sometimes(() => evaluate(node.right, scope));
      return op === ts.SyntaxKind.AmpersandAmpersandToken ? better(right, left)! : better(left.kind === 'other' ? UNKNOWN : left, right)!;
    }
    const right = evaluate(node.right, scope);
    if (op === ts.SyntaxKind.PlusToken) return left.kind === 'text' && right.kind === 'text' ? { kind: 'text', text: left.text + right.text } : UNKNOWN;
    return OTHER;
  }

  function callPackage(made: Value & { kind: 'package' }, node: ts.Expression): Value {
    const path = made.path.filter((p) => p !== 'default').join('.');
    const app = made.name === 'express' && path === '';
    if (!app && !(made.name === 'express' && path === 'Router') && made.name !== 'express-promise-router') return OTHER;
    const router: Router = { app, place: project.place(node), events: [], mounted: false };
    routers.push(router);
    return { kind: 'router', router };
  }

  function callValue(node: ts.CallExpression, scope: Scope): Value {
    seenCalls.add(node);
    const asked = askedFor(node);
    if (asked !== undefined) return moduleValue(asked, node.getSourceFile());
    const args = node.arguments.flatMap((a) => {
      if (!ts.isSpreadElement(a)) return [{ node: a as ts.Expression, value: evaluate(a, scope) }];
      const inner = evaluate(a.expression, scope);
      return inner.kind === 'array' ? inner.items.map((value) => ({ node: a.expression, value })) : [{ node: a.expression, value: UNKNOWN }];
    });
    const values = args.map((a) => a.value);
    const callee = bare(node.expression);

    if (callee.kind === ts.SyntaxKind.SuperKeyword) {
      const self = evaluate(ts.factory.createThis(), scope);
      const inside = ts.findAncestor(node, ts.isClassLike);
      const parent = inside && parentClass(inside);
      if (parent && self.kind === 'object') construct(parent, runModule(parent.getSourceFile()).scope, values, self);
      return OTHER;
    }
    if (ts.isPropertyAccessExpression(callee)) {
      const owner = evaluate(callee.expression, scope);
      const name = callee.name.text;
      if (owner.kind === 'router') return callRouter(owner.router, name, node, args) ?? owner;
      if (owner.kind === 'path') {
        if (METHODS.has(name)) addRoute(owner.router, name, owner.paths, node, args);
        return owner;
      }
      if (owner.kind === 'array') return callArray(owner, name, values);
      const f = property(owner, name);
      if (f.kind === 'function') return callFunction(f, values);
      if (f.kind === 'package') return callPackage(f, node);
      if (owner.kind === 'unknown' && looksLikeRoute(node, values)) report('unknown-router', node, `Could not tell which router "${callee.expression.getText()}" is.`);
      if (owner.kind === 'unknown' && name === 'use' && values.some((v) => v.kind === 'router')) report('unclear-mount', node, `A router is added to "${callee.expression.getText()}", which could not be followed.`);
    } else {
      const f = evaluate(callee, scope);
      if (f.kind === 'function') return callFunction(f, values);
      if (f.kind === 'package') {
        const made = callPackage(f, node);
        if (made.kind === 'router') return made;
      }
    }
    // Something like `connect().then(() => app.get(...))`: the function will run at some point.
    for (const v of values) if (v.kind === 'function' && useful.has(v.node) && !ran.has(v.node)) callFunction(v, []);
    return OTHER;
  }

  function callArray(list: Value & { kind: 'array' }, name: string, args: Value[]): Value {
    const [f] = args;
    if (LOOPS.has(name) && f?.kind === 'function') {
      return { kind: 'array', items: list.items.map((item, i) => callFunction(f, [item, { kind: 'text', text: String(i) }, list])) };
    }
    if (name === 'push') list.items.push(...args);
    if (name === 'concat') return { kind: 'array', items: [...list.items, ...args.flatMap((a) => (a.kind === 'array' ? a.items : [a]))] };
    if (name === 'filter') return list;
    if (name === 'join' && list.items.every((i) => i.kind === 'text')) {
      const by = f?.kind === 'text' ? f.text : ',';
      return { kind: 'text', text: list.items.map((i) => (i as { text: string }).text).join(by) };
    }
    return OTHER;
  }

  // --- Express ----------------------------------------------------------------------------

  type Arg = { node: ts.Expression; value: Value };

  function pathsOf(value: Value): Path[] | undefined {
    if (value.kind === 'text' || value.kind === 'pattern') return [{ text: value.text, pattern: value.kind === 'pattern' }];
    if (value.kind !== 'array') return undefined;
    const all = value.items.map(pathsOf);
    return all.length && all.every((p) => p !== undefined) ? all.flat() : undefined;
  }

  const labelOf = (node: ts.Node): string => {
    if (ts.isExpression(node)) node = bare(node);
    const asked = askedFor(node);
    if (asked) return asked;
    if (ts.isCallExpression(node)) return labelOf(node.expression);
    if (ts.isPropertyAccessExpression(node)) return `${labelOf(node.expression)}.${node.name.text}`;
    if (ts.isIdentifier(node)) return node.text;
    return node.kind === ts.SyntaxKind.ThisKeyword ? 'this' : 'unnamed function';
  };

  /** Middleware can be given as lists inside lists. */
  function flatten(args: Arg[]): Arg[] {
    return args.flatMap(({ node, value }) => {
      if (value.kind !== 'array') return [{ node, value }];
      return flatten(value.items.map((v, i) => ({ node: value.names?.[i] ?? node, value: v })));
    });
  }

  function callRouter(router: Router, name: string, node: ts.CallExpression, args: Arg[]): Value | undefined {
    if (name === 'route' && args.length) return { kind: 'path', router, paths: pathsOf(args[0].value) };
    if (name === 'use') { addUse(router, node, args); return undefined; }
    if (name === 'param' && args.length > 1) { addParam(router, node, args); return undefined; }
    // app.get('port') reads an app setting. A route also needs a handler.
    if (METHODS.has(name) && args.length > 1) { addRoute(router, name, pathsOf(args[0].value), node, args.slice(1)); return undefined; }
    return name === 'get' || !METHODS.has(name) ? OTHER : undefined;
  }

  /** In a long chain, each route starts where its own `.get` is, not where the chain starts. */
  function placeOf(node: ts.CallExpression): Place {
    const place = project.place(node);
    if (ts.isPropertyAccessExpression(node.expression)) place.lines[0] = project.place(node.expression.name).lines[0];
    return place;
  }

  const stepOf = ({ node, value }: Arg) => follow(node, value.kind === 'function' ? value.node : undefined);
  const guardOf = (arg: Arg, conditional: boolean): Guard => {
    const step = stepOf(arg);
    return { name: labelOf(arg.node), conditional, ...(step !== undefined && { step }) };
  };

  function addRoute(router: Router, method: string, paths: Path[] | undefined, node: ts.CallExpression, handlers: Arg[]): void {
    if (!paths) return report('unclear-path', node, `The path of this ${method.toUpperCase()} route is worked out while the app runs.`);
    const all = flatten(handlers);
    const guards = all.slice(0, -1).map((h) => guardOf(h, false));
    const last = all.at(-1);
    router.events.push({ type: 'route', method: method.toUpperCase(), paths, guards, step: last && stepOf(last), conditional: conditions > 0, ...placeOf(node) });
  }

  function addParam(router: Router, node: ts.CallExpression, [names, handler]: Arg[]): void {
    for (const { text: name } of pathsOf(names.value) ?? []) {
      const guard = { ...guardOf(handler, conditions > 0), name: `check of :${name}` };
      router.events.push({ type: 'param', paths: [{ text: '/', pattern: false }], name, guard, conditional: conditions > 0, ...placeOf(node) });
    }
  }

  function addUse(router: Router, node: ts.CallExpression, args: Arg[]): void {
    if (!args.length) return;
    let paths = pathsOf(args[0].value);
    let rest = paths ? args.slice(1) : args;
    if (!paths && args.length > 1 && args[0].value.kind === 'unknown' && args.slice(1).some((a) => a.value.kind === 'router')) {
      return report('unclear-path', node, 'A router is mounted under a path that is worked out while the app runs.');
    }
    paths ??= [{ text: '/', pattern: false }];
    rest = flatten(rest);
    const items: (Guard | Router)[] = [];
    for (const { node: n, value } of rest) {
      if (value.kind === 'router') { value.router.mounted = true; items.push(value.router); continue; }
      if (value.kind === 'unknown') report('unclear-mount', node, `Could not tell what "${labelOf(n)}" is. If it is a router, its routes are missing.`);
      // Four parameters make it an error handler, which normal requests skip.
      if (value.kind === 'function' && value.node.parameters.length === 4) continue;
      items.push(guardOf({ node: n, value }, conditions > 0));
    }
    router.events.push({ type: 'use', paths, items, conditional: conditions > 0, ...placeOf(node) });
  }

  function looksLikeRoute(node: ts.CallExpression, values?: Value[]): boolean {
    const callee = bare(node.expression);
    const [first] = node.arguments;
    const last = node.arguments.at(-1);
    if (!ts.isPropertyAccessExpression(callee) || !METHODS.has(callee.name.text) || node.arguments.length < 2) return false;
    if (!ts.isStringLiteralLike(first) || !first.text.startsWith('/')) return false;
    if (values) return values.at(-1)!.kind === 'function';
    const d = last && (ts.isIdentifier(last) ? project.declaration(last) : bare(last as ts.Expression));
    return !!d && (isFunc(d) || (ts.isVariableDeclaration(d) && !!d.initializer && isFunc(bare(d.initializer))));
  }

  // --- Putting it together ----------------------------------------------------------------

  for (const source of sources) runModule(source);
  // Functions that nothing in the project calls, for example an app that only tests start.
  const waiting = [...useful].filter((n) => isFunc(n) && !ran.has(n)) as Func[];
  for (const node of waiting) {
    if (ran.has(node) || !ts.isSourceFile(node.parent) && !(ts.isVariableDeclaration(node.parent) || ts.isExportAssignment(node.parent))) continue;
    callFunction({ kind: 'function', node, scope: runModule(node.getSourceFile()).scope }, []);
  }

  const routes = new Map<string, Route>();
  /** Guards so far, each with the full path it was added under. */
  type Active = { path: string; guard: Guard }[];
  const covers = (prefix: string, path: string) => {
    const b = parts(path);
    return parts(prefix).every((p, i) => p === b[i] || (b[i] !== undefined && /^[:*{]/.test(p)));
  };
  function collect(router: Router, base: string, before: Active, conditional: boolean, above: Router[]): void {
    if (above.includes(router)) return;
    const active = [...before];
    // These also count for routes that come before them in the code.
    const checks = router.events.filter((e) => e.type === 'param');
    for (const e of router.events) {
      for (const path of e.paths) {
        // A pattern may match anything under its router, so the router's own path stands in for it.
        const under = path.pattern ? base : join(base, path);
        if (e.type === 'param') continue;
        if (e.type === 'route') {
          const own = checks.filter((c) => !path.pattern && new RegExp(`:${c.name}(?![\\w$])`).test(path.text)).map((c) => c.guard);
          const guards = [...active.filter((a) => covers(a.path, under)).map((a) => a.guard), ...own, ...e.guards];
          const route: Route = { method: e.method, path: join(base, path), guards, conditional: conditional || e.conditional, file: e.file, lines: e.lines, ...(e.step !== undefined && { step: e.step }) };
          routes.set(`${route.method} ${route.path} ${e.file} ${e.lines}`, route);
          continue;
        }
        // Guards in the same `use` as a router only protect that router and what comes later.
        for (const item of e.items) {
          if ('events' in item) collect(item, join(base, path), active, conditional || e.conditional, [...above, router]);
          else active.push({ path: under, guard: item });
        }
      }
    }
  }
  for (const r of routers) if (r.app && !r.mounted) collect(r, '', [], false, []);

  const at = (p: Place) => `${p.file}:${p.lines[0]}`;
  const placed = new Set([...routes.values()].map(at));
  for (const r of routers) {
    const lost = r.events.filter((e) => e.type === 'route' && !placed.has(at(e)));
    if (lost.length) problems.push({ kind: 'not-mounted', message: `${lost.length} route${lost.length > 1 ? 's' : ''} on this router, but nothing connects it to an app, so the full paths are unknown.`, ...r.place });
  }
  // A last look: anything that reads like a route but was never followed.
  for (const source of sources) {
    walk(source, (n) => {
      if (ts.isCallExpression(n) && !seenCalls.has(n) && looksLikeRoute(n)) report('not-reached', n, 'This looks like a route, but the code leading to it could not be followed.');
    });
  }
  if (steps > MAX_STEPS) problems.push({ kind: 'too-complex', message: 'The project was too complex to follow completely, so routes may be missing.', file: '', lines: [0, 0] });
  return { routes: [...routes.values()], problems };
}

const parts = (path: string) => path.split('/').filter(Boolean);

function join(base: string, path: Path): string {
  if (path.pattern) return base === '' ? path.text : `${base} + ${path.text}`;
  return `/${base}/${path.text}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
}

/** Functions that create routers, add routes, or call another function that does. */
function findUseful(project: Project, sources: ts.SourceFile[]): Set<ts.Node> {
  const useful = new Set<ts.Node>();
  const callers = new Map<ts.Node, Set<ts.Node>>();
  const mark = (node: ts.Node | undefined) => {
    if (!node || useful.has(node)) return;
    useful.add(node);
    for (const c of callers.get(node) ?? []) mark(c);
  };
  const direct: ts.Node[] = [];
  for (const source of sources) {
    walk(source, (n) => {
      if (!ts.isCallExpression(n) && !ts.isNewExpression(n)) return;
      const around: ts.Node[] = [];
      for (let p: ts.Node = n.parent; p; p = p.parent) if (isFunc(p)) around.push(p);
      if (!around.length) return;
      const callee = bare(n.expression);
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
      const count = n.arguments?.length ?? 0;
      if (name === 'Router' || name === 'express' || ((name === 'use' || name === 'route') && count > 0) || (METHODS.has(name) && count > 1)) direct.push(...around);
      if (!name) return;
      const d = functionBehind(project, project.declaration(ts.isPropertyAccessExpression(callee) ? callee.name : callee));
      const targets = d && ts.isClassLike(d) ? [...d.members].filter(isFunc) : d ? [d] : [];
      for (const t of targets) {
        if (!callers.has(t)) callers.set(t, new Set());
        for (const a of around) callers.get(t)!.add(a);
      }
    });
  }
  direct.forEach(mark);
  return useful;
}
