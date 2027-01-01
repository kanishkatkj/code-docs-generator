import type { CodeMap, Route } from '../map/types.ts';
import { hideShortcuts, type Arrow, type Box, type Diagram } from './diagram.ts';

const MAX_BOXES = 22;

export interface Request {
  diagram: Diagram;
  /** Functions and tables that didn't fit. */
  left: number;
}

/**
 * What can happen during one request: what it passes, the function that answers it, and what that uses.
 * Nothing is returned when the function behind the route is unknown.
 */
export function followRequest({ steps = [], tables: all = [] }: CodeMap, route: Route): Request | undefined {
  if (route.step === undefined || !steps[route.step]) return undefined;
  const boxes: Box[] = [{ name: `${route.method} ${route.path}`, detail: 'The request', file: route.file, lines: route.lines }];
  const arrows: Arrow[] = [];
  const boxOf = new Map<number, number>();

  const own = (step: number, name: string, before = ''): Box => ({ name, detail: before + steps[step].file, file: steps[step].file, lines: steps[step].lines });
  for (const g of route.guards) {
    const before = g.conditional ? 'Only sometimes, ' : '';
    boxes.push(g.step === undefined ? { name: g.name, detail: g.conditional ? 'Passes through, only sometimes' : 'Passes through' } : own(g.step, g.name, before));
    if (g.step !== undefined && !boxOf.has(g.step)) boxOf.set(g.step, boxes.length - 1);
  }
  boxes.push(own(route.step, steps[route.step].name || "The route's function"));
  boxOf.set(route.step, boxes.length - 1);
  for (let i = 1; i < boxes.length; i++) arrows.push({ from: i - 1, to: i, count: 1, next: true });

  // The route's own function matters most, then what it uses, and so on. The checks come after that.
  const first = [route.step, ...route.guards.map((g) => g.step).filter((s) => s !== undefined)];
  const reached = new Set(first);
  for (const s of reached) for (const c of steps[s].calls) reached.add(c);
  const tables = new Map<string, { changed: boolean; users: Set<number> }>();
  for (const s of reached) {
    for (const t of steps[s].tables) {
      const table = tables.get(t.name) ?? { changed: false, users: new Set() };
      table.changed ||= t.changed;
      table.users.add(s);
      tables.set(t.name, table);
    }
    if (boxOf.has(s)) continue;
    // Room is kept for the tables that the functions shown so far use.
    const waiting = [...tables.values()].filter((t) => [...t.users].some((u) => boxOf.has(u) || u === s)).length;
    if (boxes.length + waiting >= MAX_BOXES) continue;
    boxOf.set(s, boxes.length);
    boxes.push(own(s, steps[s].name || 'unnamed function'));
  }
  const uses: Arrow[] = [];
  for (const [s, from] of boxOf) for (const c of steps[s].calls) if (boxOf.has(c) && boxOf.get(c) !== from) uses.push({ from, to: boxOf.get(c)!, count: 1 });
  let left = [...reached].filter((s) => !boxOf.has(s)).length;
  for (const [name, { changed, users }] of tables) {
    const from = [...users].filter((u) => boxOf.has(u));
    if (!from.length || boxes.length >= MAX_BOXES + 4) { left++; continue; }
    const { file, lines } = all.find((t) => t.name === name) ?? {};
    boxes.push({ name, detail: changed ? 'Table, can be changed' : 'Table, only read', file, lines });
    for (const u of from) uses.push({ from: boxOf.get(u)!, to: boxes.length - 1, count: 1 });
  }
  if (uses.length > boxes.length) hideShortcuts(uses);
  return { diagram: { boxes, arrows: [...arrows, ...uses] }, left };
}

/** A route that shows a lot of the project, but still fits. */
export const exampleRoute = (map: CodeMap): Route | undefined => exampleRoutes(map, 1)[0];

/** Several of them, from different files where possible, so they don't all show the same. */
export function exampleRoutes(map: CodeMap, most: number): Route[] {
  const fitting: { route: Route; size: number }[] = [];
  for (const route of map.routes) {
    const request = followRequest(map, route);
    if (!request || request.left || request.diagram.boxes.length > 16) continue;
    const size = request.diagram.boxes.length;
    if (size > route.guards.length + 2) fitting.push({ route, size });
  }
  const routes = fitting.sort((a, b) => b.size - a.size).map((f) => f.route);
  const chosen: Route[] = [];
  for (const same of ['file', 'method'] as const) for (const r of routes) if (chosen.length < most && !chosen.some((c) => c[same] === r[same])) chosen.push(r);
  return chosen;
}
