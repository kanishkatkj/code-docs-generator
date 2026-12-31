/** Where something is in the code. Lines start at 1. */
export interface Place {
  file: string;
  lines: [number, number];
}

export interface CodeFile {
  file: string;
  lines: number;
  test: boolean;
}

export interface CodeSymbol extends Place {
  name: string;
  kind: 'function' | 'class' | 'method' | 'interface' | 'type' | 'enum' | 'value';
  exported: boolean;
}

/** One file using another. `to` is missing when the other file could not be found. */
export interface Link extends Place {
  to?: string;
  /** What the code asked for, like "./auth.ts". */
  asked: string;
  kind: 'code' | 'type' | 'lazy';
}

/** A function in one file using a function or component from another. */
export interface Call extends Place {
  from: string;
  to: string;
  name: string;
  kind: 'call' | 'render';
}

export interface Setting extends Place {
  name: string;
}

export interface Guard {
  name: string;
  /** Only added in some cases, for example inside an `if`. */
  conditional: boolean;
}

export interface Route extends Place {
  method: string;
  path: string;
  /** Everything a request passes before the handler, in order. */
  guards: Guard[];
  conditional: boolean;
}

/** Something the map could not work out. It is shown to people instead of being left out quietly. */
export interface Problem extends Place {
  kind: 'unknown-router' | 'unclear-path' | 'unclear-mount' | 'not-mounted' | 'not-reached' | 'unclear-settings' | 'framework' | 'syntax' | 'too-complex';
  message: string;
}

export interface CodeMap {
  files: CodeFile[];
  symbols: CodeSymbol[];
  links: Link[];
  /** Packages from npm or Node itself, and the files that use them. */
  packages: Record<string, string[]>;
  calls: Call[];
  settings: Setting[];
  routes: Route[];
  problems: Problem[];
}
