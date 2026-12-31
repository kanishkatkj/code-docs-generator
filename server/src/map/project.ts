import path from 'node:path';
import ts from 'typescript';
import type { Place } from './types.ts';

const ROOT = '/repo/';
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST = /(^|\/)(tests?|__tests__|__mocks__|e2e|cypress)\/|\.(test|spec|e2e|stories)\.[^/]+$/;

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  allowJs: true,
  allowImportingTsExtensions: true,
  noEmit: true,
  noLib: true,
  types: [],
};

/**
 * A codebase loaded into the TypeScript compiler. It only sees the files it is given, so
 * uploaded code can't make it read anything else on this computer, and nothing is ever run.
 */
export class Project {
  readonly checker: ts.TypeChecker;
  readonly sources: ts.SourceFile[];
  readonly program: ts.Program;
  readonly #files: Map<string, string>;
  readonly #aliases = new Map<string, ts.MapLike<string[]> | undefined>();
  readonly #host: ts.ModuleResolutionHost;

  constructor(files: Map<string, string>) {
    this.#files = new Map([...files].map(([file, text]) => [ROOT + file, text]));
    const folders = new Set<string>();
    for (const file of this.#files.keys()) {
      for (let dir = path.posix.dirname(file); !folders.has(dir); dir = path.posix.dirname(dir)) folders.add(dir);
    }
    this.#host = {
      fileExists: (f) => this.#files.has(f),
      readFile: (f) => this.#files.get(f),
      directoryExists: (d) => folders.has(d.replace(/(.)\/$/, '$1')),
      getCurrentDirectory: () => '/',
      realpath: (f) => f,
    };
    const names = [...this.#files.keys()].filter((f) => CODE.test(f) && !/\.d\.[mc]?ts$/.test(f)).sort();
    this.program = ts.createProgram(names, OPTIONS, {
      ...this.#host,
      getSourceFile: (f, target) => {
        const text = this.#files.get(f);
        return text === undefined ? undefined : ts.createSourceFile(f, text, target, true);
      },
      getDefaultLibFileName: () => 'lib.d.ts',
      writeFile: () => {},
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: this.#host.fileExists,
      readFile: this.#host.readFile,
      getCurrentDirectory: () => '/',
      resolveModuleNameLiterals: (specs, from) => specs.map((s) => ({ resolvedModule: this.#resolve(s.text, from) })),
    });
    this.checker = this.program.getTypeChecker();
    this.sources = names.map((f) => this.program.getSourceFile(f)!);
  }

  #resolve(asked: string, from: string): ts.ResolvedModuleFull | undefined {
    return ts.resolveModuleName(asked, from, { ...OPTIONS, paths: this.#aliasesFor(from) }, this.#host).resolvedModule;
  }

  /** Short names like "@/db", from the nearest tsconfig or jsconfig. */
  #aliasesFor(from: string): ts.MapLike<string[]> | undefined {
    const dir = path.posix.dirname(from);
    if (this.#aliases.has(dir)) return this.#aliases.get(dir);
    const config = ['tsconfig.json', 'tsconfig.app.json', 'jsconfig.json'].map((n) => path.posix.join(dir, n)).filter((f) => this.#files.has(f));
    let found: ts.MapLike<string[]> | undefined;
    for (const file of config) found ??= this.#readAliases(file, new Set());
    if (!config.length && dir.length > 1) found = this.#aliasesFor(dir);
    this.#aliases.set(dir, found);
    return found;
  }

  #readAliases(file: string, seen: Set<string>): ts.MapLike<string[]> | undefined {
    if (seen.has(file) || !this.#files.has(file)) return undefined;
    seen.add(file);
    const { config } = ts.parseConfigFileTextToJson(file, this.#files.get(file)!);
    const dir = path.posix.dirname(file);
    const { paths, baseUrl } = config?.compilerOptions ?? {};
    const base = path.posix.join(dir, typeof baseUrl === 'string' ? baseUrl : '.');
    if (paths && typeof paths === 'object') {
      return Object.fromEntries(Object.entries(paths).filter(([, to]) => Array.isArray(to))
        .map(([from, to]) => [from, (to as unknown[]).map((t) => path.posix.join(base, String(t)))]));
    }
    if (typeof baseUrl === 'string') return { '*': [`${base}/*`] };
    const parents = [config?.extends].flat().filter((e): e is string => typeof e === 'string' && e.startsWith('.'));
    for (const parent of parents) {
      const full = path.posix.join(dir, parent);
      const found = this.#readAliases(full.endsWith('.json') ? full : `${full}.json`, seen);
      if (found) return found;
    }
    return undefined;
  }

  /** The file in this codebase that an import means, or undefined for packages and missing files. */
  target(asked: string, from: ts.SourceFile): string | undefined {
    const found = this.#resolve(asked, from.fileName)?.resolvedFileName;
    if (found?.startsWith(ROOT) && this.#files.has(found)) return found;
    // Styles, pictures and other files that the compiler doesn't follow.
    const plain = path.posix.join(path.posix.dirname(from.fileName), asked.replace(/\?.*$/, ''));
    return asked.startsWith('.') && this.#files.has(plain) ? plain : undefined;
  }

  source(fileName: string): ts.SourceFile | undefined {
    return this.program.getSourceFile(fileName);
  }

  name(file: ts.SourceFile | string): string {
    return (typeof file === 'string' ? file : file.fileName).slice(ROOT.length);
  }

  isTest(file: ts.SourceFile): boolean {
    return TEST.test(this.name(file));
  }

  place(node: ts.Node): Place {
    const file = node.getSourceFile();
    const line = (at: number) => file.getLineAndCharacterOfPosition(at).line + 1;
    return { file: this.name(file), lines: [line(node.getStart(file)), line(node.end)] };
  }

  /** Where a name is really declared, following imports. */
  declaration(node: ts.Node): ts.Declaration | undefined {
    let symbol = ts.isShorthandPropertyAssignment(node.parent) ? this.checker.getShorthandAssignmentValueSymbol(node.parent) : this.checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = this.checker.getAliasedSymbol(symbol);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  }
}

/** The function behind a name: `const f = () => {}` and `export default () => {}` lead to the arrow function. */
export function functionBehind(project: Project, d: ts.Node | undefined): ts.Node | undefined {
  for (let i = 0; d && i < 5; i++) {
    const value: ts.Expression | undefined = ts.isVariableDeclaration(d) ? d.initializer : ts.isExportAssignment(d) ? d.expression : undefined;
    if (!value) return d;
    const inner = bare(value);
    d = ts.isIdentifier(inner) ? project.declaration(inner) : inner;
  }
  return d;
}

export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The file name in `require('x')` or `import('x')`. */
export function askedFor(node: ts.Node): string | undefined {
  if (!ts.isCallExpression(node) || node.arguments.length === 0) return undefined;
  const { expression: callee, arguments: [first] } = node;
  const loads = callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require');
  return loads && ts.isStringLiteralLike(first) ? first.text : undefined;
}

/** Removes wrappers that don't change a value: brackets, `as`, `!` and `await`. */
export function bare(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isAwaitExpression(node) || ts.isTypeAssertionExpression(node)) {
    node = node.expression;
  }
  return node;
}
