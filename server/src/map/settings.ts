import ts from 'typescript';
import { bare, functionBehind, walk, type Project } from './project.ts';
import type { Problem, Setting } from './types.ts';

// Vite fills these in by itself.
const BUILT_IN = new Set(['MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL']);

/** Environment variables the code reads. Only their names: values are never looked at. */
export function findSettings(project: Project): { settings: Setting[]; problems: Problem[] } {
  const problems: Problem[] = [];
  const found: Setting[] = [];
  /** Functions like `required(name)` that look up a setting, and which argument is its name. */
  const lookups = new Map<ts.Node, number>();

  /** Parameters that receive all the settings, as in `load(process.env)`. */
  const passedOn = new Set<ts.Node>();

  const isEnv = (node: ts.Expression, depth = 0): 'process' | 'vite' | undefined => {
    node = bare(node);
    if (depth > 5) return undefined;
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'env') {
      if (ts.isIdentifier(node.expression) && node.expression.text === 'process') return 'process';
      if (ts.isMetaProperty(node.expression)) return 'vite';
    }
    if (!ts.isIdentifier(node)) return undefined;
    const d = project.declaration(node);
    if (d && passedOn.has(d)) return 'process';
    if (d && ts.isVariableDeclaration(d) && d.initializer) return isEnv(d.initializer, depth + 1);
    // import { env } from 'node:process', or const { env } = process
    if (d && ts.isBindingElement(d) && (d.propertyName ?? d.name).getText() === 'env') return d.parent.parent.getText().endsWith('= process') ? 'process' : undefined;
    const imported = project.checker.getSymbolAtLocation(node)?.declarations?.[0];
    return imported && ts.isImportSpecifier(imported) && (imported.propertyName ?? imported.name).text === 'env'
      && /^['"](node:)?process['"]$/.test(imported.parent.parent.parent.moduleSpecifier.getText()) ? 'process' : undefined;
  };
  const add = (node: ts.Node, name: string, from: 'process' | 'vite') => {
    if (from === 'vite' && BUILT_IN.has(name)) return;
    found.push({ name, ...project.place(node) });
  };

  const fromPattern = (pattern: ts.ObjectBindingPattern, env: 'process' | 'vite') => {
    for (const e of pattern.elements) if (!e.dotDotDotToken) add(e, (e.propertyName ?? e.name).getText(), env);
  };

  /** Setting names in a list of rules, like `z.object({ PORT: ... })`. Follows names to where the rules are written. */
  function fromRules(node: ts.Node, seen = new Set<ts.Node>()): number {
    let count = 0;
    walk(node, (n) => {
      if ((ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && /^['"]?[A-Z][A-Z0-9_]*['"]?$/.test(n.name.getText())) {
        add(n, n.name.getText().replace(/['"]/g, ''), 'process');
        count++;
      } else if (ts.isIdentifier(n) && seen.size < 20) {
        const d = project.declaration(n);
        if (d && ts.isVariableDeclaration(d) && d.initializer && !seen.has(d)) {
          seen.add(d);
          count += fromRules(d.initializer, seen);
        }
      }
    });
    return count;
  }

  // All the settings at once: `load(process.env)` or `rules.parse(process.env)`.
  for (const source of project.sources) {
    walk(source, (node) => {
      if (!ts.isCallExpression(node) || !node.arguments.some((a) => isEnv(a))) return;
      const callee = bare(node.expression);
      if (/^(Object|Reflect|console|JSON)\./.test(callee.getText())) return;
      const f = functionBehind(project, project.declaration(ts.isPropertyAccessExpression(callee) ? callee.name : callee));
      if (f && ts.isFunctionLike(f)) {
        node.arguments.forEach((a, i) => {
          const p = f.parameters[i];
          const env = isEnv(a);
          if (!p || !env) return;
          if (ts.isObjectBindingPattern(p.name)) fromPattern(p.name, env);
          else passedOn.add(p);
        });
        return;
      }
      const rules = [...(ts.isPropertyAccessExpression(callee) ? [callee.expression] : []), ...node.arguments.filter((a) => !isEnv(a))];
      if (rules.reduce((n, r) => n + fromRules(r), 0) === 0) {
        problems.push({ kind: 'unclear-settings', message: `All settings are given to "${callee.getText().replace(/\s+/g, ' ').slice(0, 60)}", so some names may be missing.`, ...project.place(node) });
      }
    });
  }
  for (const source of project.sources) {
    walk(source, (node) => {
      if (ts.isPropertyAccessExpression(node)) {
        const env = isEnv(node.expression);
        if (env) add(node, node.name.text, env);
      } else if (ts.isElementAccessExpression(node)) {
        const env = isEnv(node.expression);
        if (!env) return;
        if (ts.isStringLiteralLike(node.argumentExpression)) return add(node, node.argumentExpression.text, env);
        const d = ts.isIdentifier(node.argumentExpression) && project.declaration(node.argumentExpression);
        if (d && ts.isParameter(d)) lookups.set(d.parent, d.parent.parameters.indexOf(d));
      } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
        const env = isEnv(node.initializer);
        if (env) fromPattern(node.name, env);
      }
    });
  }
  for (const source of project.sources) {
    walk(source, (node) => {
      if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
      const d = project.declaration(node.expression);
      const at = lookups.get((d && ts.isVariableDeclaration(d) && d.initializer ? bare(d.initializer) : d) as ts.Node);
      const name = at === undefined ? undefined : node.arguments[at];
      if (name && ts.isStringLiteralLike(name)) add(node, name.text, 'process');
    });
  }
  const unique = new Map(found.map((s) => [`${s.name} ${s.file} ${s.lines}`, s]));
  return { settings: [...unique.values()], problems };
}
