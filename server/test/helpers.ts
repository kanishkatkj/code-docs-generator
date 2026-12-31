import { mapCode, type CodeMap } from '../src/map/index.ts';

export const map = (files: Record<string, string>): CodeMap => mapCode(new Map(Object.entries(files)));

/** Routes as short text, like "GET /users/:id [auth, limiter]". */
export const routes = (m: CodeMap) => m.routes.map((r) => {
  const guards = r.guards.map((g) => g.name + (g.conditional ? '?' : '')).join(', ');
  return `${r.method} ${r.path}${guards && ` [${guards}]`}${r.conditional ? ' sometimes' : ''}`;
});
export const problems = (m: CodeMap) => m.problems.map((p) => `${p.kind} ${p.file}:${p.lines[0]}`);
