import type { CodeMap, Table } from '../map/types.ts';

export interface Box {
  name: string;
  detail: string;
  /** The file to open, when the box is one file. */
  file?: string;
  /** The lines to open, when the box is something inside a file. */
  lines?: [number, number];
}

/** An arrow goes from what uses something to what is used. */
export interface Arrow {
  from: number;
  to: number;
  /** How many connections between files it stands for. */
  count: number;
  /** Left out of the picture, because other arrows already lead from its start to its end. */
  hidden?: boolean;
  /** The next step, instead of something that is used. */
  next?: boolean;
}

export interface Diagram {
  boxes: Box[];
  arrows: Arrow[];
}

const MAX_FOLDERS = 12;
const MAX_FILES = 14;
const MAX_TABLES = 20;

const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));
const filesText = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

/**
 * The code without its tests, and each connection between two files once. Files that only share types
 * don't run each other, and showing those would draw loops that aren't there when the code runs.
 */
function connected(map: CodeMap) {
  const files = map.files.filter((f) => !f.test).map((f) => f.file);
  const known = new Set(files);
  const pairs = new Map<string, [string, string]>();
  for (const { file, to, kind } of map.links) if (kind !== 'type' && to && to !== file && known.has(file) && known.has(to)) pairs.set(`${file}\n${to}`, [file, to]);
  return { files, pairs: [...pairs.values()] };
}

/** How the folders use each other. Small folders move into the one above until the diagram is readable. */
export function folderDiagram(map: CodeMap): Diagram | undefined {
  const { files, pairs } = connected(map);
  const folders = new Map<string, string[]>();
  for (const f of files) folders.set(folderOf(f), [...(folders.get(folderOf(f)) ?? []), f]);
  const depth = (folder: string) => (folder ? folder.split('/').length : 0);
  while (folders.size > MAX_FOLDERS) {
    const [folder, inside] = [...folders].sort(([a, x], [b, y]) => depth(b) - depth(a) || x.length - y.length || a.localeCompare(b))[0];
    folders.delete(folder);
    folders.set(folderOf(folder), [...(folders.get(folderOf(folder)) ?? []), ...inside]);
  }
  const names = [...folders.keys()].sort();
  const boxOf = new Map(names.flatMap((name, i) => folders.get(name)!.map((f) => [f, i] as const)));
  const boxes = names.map((name) => {
    const inside = folders.get(name)!;
    return { name: name || 'Main folder', detail: filesText(inside.length) + (inside.some((f) => folderOf(f) !== name) ? ', with folders inside' : '') };
  });
  return draw(boxes, pairs, boxOf);
}

/** The files with the most connections, and how they use each other. */
export function fileDiagram(map: CodeMap): Diagram | undefined {
  const { pairs } = connected(map);
  const count = new Map<string, number>();
  for (const f of pairs.flat()) count.set(f, (count.get(f) ?? 0) + 1);
  const chosen = [...count].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)).slice(0, MAX_FILES).map(([f]) => f).sort();
  const boxes = chosen.map((file) => ({ name: file.slice(file.lastIndexOf('/') + 1), detail: folderOf(file) || 'Main folder', file }));
  return draw(boxes, pairs, new Map(chosen.map((f, i) => [f, i])));
}

/** The database tables, and which ones they point to. Tables without connections are left out, and with many tables only the most connected ones stay. */
export function tableDiagram(tables: Table[]): Diagram | undefined {
  const names = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const pairs = tables.flatMap((t) => t.references.flatMap((r): [string, string][] => {
    const to = names.get(r.table.toLowerCase());
    return to && to !== t ? [[t.name, to.name]] : [];
  }));
  const count = (t: Table) => pairs.filter((p) => p.includes(t.name)).length;
  const chosen = tables.filter(count).sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name)).slice(0, MAX_TABLES).sort((a, b) => a.name.localeCompare(b.name));
  const boxes = chosen.map((t) => ({ name: t.name, detail: `${t.columns.length} ${t.columns.length === 1 ? 'column' : 'columns'}`, file: t.file, lines: t.lines }));
  return draw(boxes, pairs, new Map(chosen.map((t, i) => [t.name, i])));
}

function draw(boxes: Box[], pairs: [string, string][], boxOf: Map<string, number>): Diagram | undefined {
  const arrows = new Map<string, Arrow>();
  for (const [a, b] of pairs) {
    const [from, to] = [boxOf.get(a), boxOf.get(b)];
    if (from === undefined || to === undefined || from === to) continue;
    const arrow = arrows.get(`${from} ${to}`) ?? { from, to, count: 0 };
    arrow.count++;
    arrows.set(`${from} ${to}`, arrow);
  }
  // Nothing to see without a connection.
  if (!arrows.size) return undefined;
  const all = [...arrows.values()].sort((a, b) => a.from - b.from || a.to - b.to);
  if (all.length > boxes.length * 1.2) hideShortcuts(all);
  return { boxes, arrows: all };
}

/** Hides an arrow when the others still lead from its start to its end, the weakest first. */
export function hideShortcuts(arrows: Arrow[]): void {
  const left = new Set(arrows);
  for (const arrow of [...arrows].sort((a, b) => a.count - b.count)) {
    left.delete(arrow);
    if (leads(left, arrow.from, arrow.to)) arrow.hidden = true;
    else left.add(arrow);
  }
}

function leads(arrows: Set<Arrow>, from: number, to: number): boolean {
  const seen = new Set([from]);
  for (const box of seen) for (const a of arrows) if (a.from === box) seen.add(a.to);
  return seen.has(to);
}
