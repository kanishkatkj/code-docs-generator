import ts from 'typescript';
import { askedFor, bare, walk, type Project } from './project.ts';
import type { Call, CodeSymbol, Link } from './types.ts';

const isFunction = (node?: ts.Node) => !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

/** `module.exports`, `exports.x` or `module.exports.x`. Returns the name, or "" for the whole module. */
export function exportTarget(node: ts.Expression): string | undefined {
  if (!ts.isPropertyAccessExpression(node)) return undefined;
  const { expression: left, name } = node;
  if (ts.isIdentifier(left) && left.text === 'module' && name.text === 'exports') return '';
  if (ts.isIdentifier(left) && left.text === 'exports') return name.text;
  return exportTarget(left) === '' ? name.text : undefined;
}

/** The functions, classes, types and values at the top of each file, plus methods. */
export function findSymbols(project: Project): CodeSymbol[] {
  const { checker } = project;
  return project.sources.flatMap((source) => {
    const found: CodeSymbol[] = [];
    const exported = new Set<ts.Node | undefined>();
    const module = checker.getSymbolAtLocation(source);
    for (const symbol of module ? checker.getExportsOfModule(module) : []) {
      const real = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      for (const d of real.declarations ?? []) {
        exported.add(d);
        if (ts.isExportAssignment(d) && ts.isIdentifier(d.expression)) exported.add(project.declaration(d.expression));
      }
    }
    // module.exports = thing, and module.exports = { thing }
    for (const s of source.statements) {
      if (!ts.isExpressionStatement(s) || !ts.isBinaryExpression(s.expression) || exportTarget(s.expression.left) === undefined) continue;
      const value = s.expression.right;
      if (ts.isIdentifier(value)) exported.add(project.declaration(value));
      if (ts.isObjectLiteralExpression(value)) {
        for (const p of value.properties) {
          if (ts.isShorthandPropertyAssignment(p)) exported.add(project.declaration(p.name));
          if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.initializer)) exported.add(project.declaration(p.initializer));
        }
      }
    }
    const add = (name: string, kind: CodeSymbol['kind'], node: ts.Node, declared: ts.Node = node) =>
      found.push({ name, kind, ...project.place(node), exported: exported.has(declared) });

    for (const s of source.statements) {
      if (ts.isFunctionDeclaration(s)) add(s.name?.text ?? 'default', 'function', s);
      else if (ts.isInterfaceDeclaration(s)) add(s.name.text, 'interface', s);
      else if (ts.isTypeAliasDeclaration(s)) add(s.name.text, 'type', s);
      else if (ts.isEnumDeclaration(s)) add(s.name.text, 'enum', s);
      else if (ts.isExportAssignment(s) && isFunction(bare(s.expression))) add('default', 'function', s);
      else if (ts.isClassDeclaration(s)) {
        const name = s.name?.text ?? 'default';
        add(name, 'class', s);
        for (const m of s.members) if (ts.isMethodDeclaration(m)) add(`${name}.${m.name.getText()}`, 'method', m, s);
      } else if (ts.isVariableStatement(s)) {
        const list = s.declarationList.declarations;
        for (const d of list) {
          if (d.initializer && askedFor(bare(d.initializer))) continue; // an import, not a value of its own
          const names: (ts.VariableDeclaration | ts.BindingElement)[] = ts.isIdentifier(d.name) ? [d] : [...d.name.elements].filter((e) => ts.isBindingElement(e));
          for (const n of names) add(n.name.getText(), isFunction(d.initializer && bare(d.initializer)) ? 'function' : 'value', list.length === 1 ? s : d, n);
        }
      } else if (ts.isExpressionStatement(s) && ts.isBinaryExpression(s.expression) && isFunction(s.expression.right)) {
        const name = exportTarget(s.expression.left);
        if (name !== undefined) found.push({ name: name || 'default', kind: 'function', ...project.place(s), exported: true });
      }
    }
    return found;
  });
}

function onlyTypes(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  return !clause.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly);
}

/** Which file uses which, and the packages they use. */
export function findLinks(project: Project): { links: Link[]; packages: Record<string, string[]> } {
  const links: Link[] = [];
  const packages = new Map<string, Set<string>>();
  for (const source of project.sources) {
    walk(source, (node) => {
      let asked: string | undefined;
      let kind: Link['kind'] = 'code';
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        asked = node.moduleSpecifier.text;
        if (onlyTypes(node)) kind = 'type';
      } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
        asked = node.moduleReference.expression.text;
      } else {
        asked = askedFor(node);
        if (asked && (node as ts.CallExpression).expression.kind === ts.SyntaxKind.ImportKeyword) kind = 'lazy';
      }
      if (asked === undefined) return;
      const to = project.target(asked, source);
      if (to || asked.startsWith('.')) {
        links.push({ ...project.place(node), asked, kind, ...(to && { to: project.name(to) }) });
      } else {
        // "lodash/get" and "@aws-sdk/client-s3/x" belong to the packages "lodash" and "@aws-sdk/client-s3".
        const name = asked.startsWith('node:') ? asked : asked.split('/').slice(0, asked.startsWith('@') ? 2 : 1).join('/');
        if (!packages.has(name)) packages.set(name, new Set());
        packages.get(name)!.add(project.name(source));
      }
    });
  }
  return { links, packages: Object.fromEntries([...packages].sort(([a], [b]) => a.localeCompare(b)).map(([name, files]) => [name, [...files]])) };
}

/** The name of the function, class or value at the top of the file that `node` is inside. */
function ownerOf(node: ts.Node): string {
  let top = node;
  while (!ts.isSourceFile(top.parent)) top = top.parent;
  if (ts.isVariableStatement(top)) return top.declarationList.declarations[0].name.getText();
  if ((ts.isFunctionDeclaration(top) || ts.isClassDeclaration(top)) && top.name) return top.name.text;
  return '';
}

/** Functions used across files. `from` is empty when the code runs as the file loads. */
export function findCalls(project: Project): Call[] {
  const calls: Call[] = [];
  for (const source of project.sources) {
    walk(source, (node) => {
      let used: ts.Node;
      let kind: Call['kind'] = 'call';
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) used = node.expression;
      else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) { used = node.tagName; kind = 'render'; }
      else return;
      if (!ts.isIdentifier(used) && !ts.isPropertyAccessExpression(used)) return;
      const declared = project.declaration(ts.isPropertyAccessExpression(used) ? used.name : used);
      const file = declared?.getSourceFile();
      if (!file || file === source || file.fileName.endsWith('.d.ts')) return;
      calls.push({ ...project.place(node), from: ownerOf(node), to: project.name(file), name: used.getText(), kind });
    });
  }
  return calls;
}
