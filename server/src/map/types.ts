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
  /** Its function in `steps`. Missing for packages. */
  step?: number;
}

export interface Route extends Place {
  method: string;
  path: string;
  /** Everything a request passes before the handler, in order. */
  guards: Guard[];
  conditional: boolean;
  /** The function that answers, in `steps`. */
  step?: number;
}

export interface TableUse {
  name: string;
  changed: boolean;
}

/** A function that a request can reach. */
export interface Step extends Place {
  /** Empty for functions without a name. */
  name: string;
  /** Other steps it can use, in the order they appear. */
  calls: number[];
  tables: TableUse[];
}

export interface Column extends Place {
  name: string;
  /** As written, like "varchar(20)". Can be empty in SQLite. */
  type: string;
}

/** A rule that says a value must exist in another table. */
export interface Reference extends Place {
  columns: string[];
  table: string;
}

/** A database table, as it is after all changes in the SQL files. The lines are where it was made. */
export interface Table extends Place {
  name: string;
  columns: Column[];
  references: Reference[];
}

/** Something the map could not work out. It is shown to people instead of being left out quietly. */
export interface Problem extends Place {
  kind: 'unknown-router' | 'unclear-path' | 'unclear-mount' | 'not-mounted' | 'not-reached' | 'unclear-settings' | 'framework' | 'database' | 'syntax' | 'too-complex';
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
  /** Missing in maps that were saved before tables could be read. */
  tables?: Table[];
  /** Missing in older maps too. */
  steps?: Step[];
  problems: Problem[];
}
