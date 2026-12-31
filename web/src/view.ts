import type { CodeMap } from './api.ts';

export interface FileRow {
  file: string;
  lines: number;
  test: boolean;
  /** How many other files use it. */
  usedBy: number;
  uses: number;
}

/** The files a file uses and is used by, each once. */
export function connections(map: CodeMap, file: string): { uses: string[]; usedBy: string[] } {
  const uses = map.links.filter((l) => l.file === file && l.to && l.to !== file).map((l) => l.to!);
  const usedBy = map.links.filter((l) => l.to === file && l.file !== file).map((l) => l.file);
  return { uses: [...new Set(uses)].sort(), usedBy: [...new Set(usedBy)].sort() };
}

/** All code files, the most used first, because those matter most to someone new. */
export function fileRows(map: CodeMap): FileRow[] {
  const pairs = new Set(map.links.filter((l) => l.to && l.to !== l.file).map((l) => `${l.file}\n${l.to}`));
  const uses = new Map<string, number>();
  const usedBy = new Map<string, number>();
  for (const pair of pairs) {
    const [from, to] = pair.split('\n');
    uses.set(from, (uses.get(from) ?? 0) + 1);
    usedBy.set(to, (usedBy.get(to) ?? 0) + 1);
  }
  return map.files
    .map((f) => ({ ...f, uses: uses.get(f.file) ?? 0, usedBy: usedBy.get(f.file) ?? 0 }))
    .sort((a, b) => b.usedBy - a.usedBy || a.file.localeCompare(b.file));
}

/** Settings by name, with every place that reads them. */
export function settingRows(map: CodeMap): { name: string; places: CodeMap['settings'] }[] {
  const names = new Map<string, CodeMap['settings']>();
  for (const s of map.settings) names.set(s.name, [...(names.get(s.name) ?? []), s]);
  return [...names].map(([name, places]) => ({ name, places })).sort((a, b) => a.name.localeCompare(b.name));
}

/** How many steps at the start are the same for every route, so they can be shown once. */
export function sharedSteps(routes: CodeMap['routes']): number {
  if (routes.length < 2) return 0;
  const same = (n: number) => routes.every((r) => r.guards[n]?.name === routes[0].guards[n].name && r.guards[n].conditional === routes[0].guards[n].conditional);
  let count = 0;
  while (count < routes[0].guards.length && same(count)) count++;
  return count;
}

export const matches = (search: string, ...texts: string[]) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const all = texts.join(' ').toLowerCase();
  return words.every((w) => all.includes(w));
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
