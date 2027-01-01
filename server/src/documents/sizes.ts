import { plural } from '../map/lists.ts';
import type { CodeMap } from '../map/types.ts';

export interface Bar {
  name: string;
  lines: number;
  /** The file to open, when the bar is one file. */
  file?: string;
  /** Not one folder, but several things together. */
  group?: 'tests' | 'rest';
}

const MAX_BARS = 10;
const bySize = (a: Bar, b: Bar) => b.lines - a.lines || a.name.localeCompare(b.name);
export const sumOf = (list: { lines: number }[]) => list.reduce((sum, x) => sum + x.lines, 0);

/** Lines in each folder, without the folders inside it. Tests get one bar together, so they don't hide where the app is. */
export function folderSizes(map: CodeMap): Bar[] {
  const folders = new Map<string, number>();
  for (const f of map.files) {
    if (f.test) continue;
    const folder = f.file.slice(0, Math.max(0, f.file.lastIndexOf('/')));
    folders.set(folder, (folders.get(folder) ?? 0) + f.lines);
  }
  const all = [...folders].map(([name, lines]): Bar => ({ name: name || 'Main folder', lines })).sort(bySize);
  // One folder that is left over can just as well be shown itself.
  const shown = all.length > MAX_BARS + 1 ? all.slice(0, MAX_BARS) : all;
  const rest = all.slice(shown.length);
  const tests = map.files.filter((f) => f.test);
  return [
    ...shown,
    ...(rest.length ? [{ name: plural(rest.length, 'smaller folder'), lines: sumOf(rest), group: 'rest' } as Bar] : []),
    ...(tests.length ? [{ name: `All tests, ${plural(tests.length, 'file')}`, lines: sumOf(tests), group: 'tests' } as Bar] : []),
  ];
}

/** The longest files, without tests. */
export function fileSizes(map: CodeMap): Bar[] {
  return map.files.filter((f) => !f.test).map((f) => ({ name: f.file, lines: f.lines, file: f.file })).sort(bySize).slice(0, MAX_BARS);
}

export function share(part: number, all: number): string {
  const percent = (part / all) * 100;
  return percent > 0 && percent < 1 ? 'under 1%' : percent > 99 && percent < 100 ? 'over 99%' : `${Math.round(percent)}%`;
}
