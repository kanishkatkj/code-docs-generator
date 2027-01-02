import type { Answers } from './questions.ts';
import { fileRows, plural, settingRows, sharedSteps } from '../map/lists.ts';
import type { CodeMap, Guard } from '../map/types.ts';
import { exampleRoute, followRequest } from './request.ts';
import { fileSizes, folderSizes, share, sumOf, type Bar } from './sizes.ts';
import { fileDiagram, folderDiagram, tableDiagram, type Diagram } from './diagram.ts';

/** A piece of a sentence: normal text, a name from the code, or a place in it that can be opened. */
export type Piece = string | { code: string } | { file: string; lines?: [number, number]; /** Shown as this number, like a footnote. */ note?: number };
export type Text = Piece[];

export type Block =
  | { kind: 'text'; text: Text }
  | { kind: 'list'; items: Text[] }
  /** Commands to copy, one on each line. */
  | { kind: 'code'; text: string }
  /** A heading inside a section. */
  | { kind: 'heading'; title: string }
  /** Links to these sections. */
  | { kind: 'contents'; titles: string[] }
  | { kind: 'table'; head: string[]; rows: Text[][]; title?: string; label?: string }
  /** `total` is what the shares are of. Without it, no shares are shown. */
  | { kind: 'bars'; title: string; bars: Bar[]; total?: number; /** What is counted, if it isn't lines. */ unit?: [one: string, many: string]; label?: string }
  | { kind: 'diagram'; label?: string; diagram: Diagram; title: string; /** For the list below it. */ head: [string, string] };

/** What is written at a figure or table in a paper, like "Figure 2. The folders". Other documents have no numbers. */
export const caption = (b: Block) => ('label' in b && b.label ? `${b.label}. ${b.title}` : undefined);

/** A document that can be shown on the page or turned into Markdown, with the same content in both. */
export interface Document {
  title: string;
  /** For links to the code on GitHub. */
  source?: { repo: string; commit: string };
  intro: Text;
  sections: { title: string; blocks: Block[]; /** Only for the page, if the document is `clean`. */ aside?: boolean }[];
  /** Saved files have no introduction, source numbers or `aside` sections, because they go into the project itself. */
  clean?: boolean;
  /** For readers who like bigger letters. */
  large?: boolean;
}

export interface Source {
  name: string;
  repo?: string | null;
  commit?: string | null;
  map: CodeMap;
  skipped?: { file: string; reason: string }[];
  /** What the author said about things the code can't tell. */
  answers?: Answers;
}

/** The document as it is saved in a file. */
export function forFile(doc: Document): Document {
  if (!doc.clean) return doc;
  const isNote = (p?: Piece) => typeof p === 'object' && 'file' in p && !!p.note;
  // The space in front of a number goes too.
  const without = (t: Text): Text => t.filter((p, i) => !isNote(p) && !(p === ' ' && isNote(t[i + 1])));
  const block = (b: Block): Block => (b.kind === 'text' ? { ...b, text: without(b.text) } : b.kind === 'list' ? { ...b, items: b.items.map(without) } : b);
  return { ...doc, intro: [], sections: doc.sections.filter((s) => !s.aside).map((s) => ({ ...s, blocks: s.blocks.map(block) })) };
}

const MOST_USED = 10;
export const text = (...pieces: Text): Block => ({ kind: 'text', text: pieces });

/** An overview of a project, made only from the code map. There is no AI in it, and it says what it doesn't know. */
export function overview({ name, repo, commit, map, skipped = [] }: Source): Document {
  const sections = [atAGlance(map), sizes(map), connections(map), mostUsed(map), routes(map), oneRequest(map), tables(map), settings(map), packages(map), missing(map, skipped)];
  return {
    title: `${name}: overview`,
    ...(repo && commit && { source: { repo, commit } }),
    intro: ['Made from the code itself', ...(commit ? [', version ', { code: commit.slice(0, 7) }] : []), ', without AI.'],
    sections: sections.filter((s) => s !== undefined),
  };
}

export function atAGlance(map: CodeMap) {
  const tests = map.files.filter((f) => f.test).length;
  const lines = map.files.reduce((sum, f) => sum + f.lines, 0);
  const rows: Text[][] = [
    ['Code files', `${map.files.length.toLocaleString('en')}${tests ? `, ${tests} of them tests` : ''}`],
    ['Lines of code', lines.toLocaleString('en')],
    ['Routes', String(map.routes.length)],
    ...(map.tables?.length ? [['Database tables', String(map.tables.length)]] : []),
    ['Settings', String(settingRows(map).length)],
    ['Packages', String(packageNames(map).length)],
  ].map((row) => row.map((cell) => [cell]));
  return { title: 'At a glance', blocks: [{ kind: 'table', head: ['What', 'How many'], rows, title: 'The project in numbers' } as Block] };
}

export function sizes(map: CodeMap) {
  const folders = folderSizes(map);
  const files = fileSizes(map);
  const blocks: Block[] = [];
  if (folders.length > 1) blocks.push(
    text('Only JavaScript and TypeScript are counted, with empty lines and comments. Each folder counts the files directly in it, not the ones in folders inside it.'),
    { kind: 'bars', title: 'Lines of code in each folder', bars: folders, total: sumOf(map.files) });
  if (files.length > 2) {
    const code = map.files.filter((f) => !f.test);
    blocks.push(
      text(files.length < code.length ? `The ${files.length} longest files, out of ${code.length}. Together they hold ${share(sumOf(files), sumOf(code))} of the code without tests.` : 'All files without tests, the longest first.'),
      { kind: 'bars', title: 'Lines of code in the longest files', bars: files });
  }
  return blocks.length ? { title: 'Where most of the code is', blocks } : undefined;
}

/** Says how many arrows a diagram doesn't show. */
const shortcuts = (d: Diagram) => {
  const hidden = d.arrows.filter((a) => a.hidden).length;
  return hidden ? ` To keep it readable, ${plural(hidden, 'arrow is', 'arrows are')} left out where other arrows already lead the same way. The list below has all of them.` : '';
};

export function connections(map: CodeMap) {
  const blocks: Block[] = [];
  const folders = folderDiagram(map);
  if (folders) blocks.push(
    text(`Each arrow goes from a folder to one that it uses, with the number of connections between their files if there is more than one. Tests and connections that only share types are left out.${shortcuts(folders)}`),
    { kind: 'diagram', diagram: folders, title: 'How the folders use each other', head: ['Folder', 'Uses'] });
  const files = fileDiagram(map);
  if (files) blocks.push(
    text(`These are the ${files.boxes.length} files with the most connections. Each arrow goes from a file to one that it uses. Tests and connections that only share types are left out.${shortcuts(files)}`),
    { kind: 'diagram', diagram: files, title: 'How the most connected files use each other', head: ['File', 'Uses'] });
  return blocks.length ? { title: 'How it fits together', blocks } : undefined;
}

function mostUsed(map: CodeMap) {
  const rows = fileRows(map).filter((f) => !f.test && f.usedBy > 0).slice(0, MOST_USED);
  if (!rows.length) return undefined;
  return {
    title: 'Most used files',
    blocks: [
      text('Good places to start reading, because much of the other code depends on them.'),
      { kind: 'table', head: ['File', 'Used by', 'Lines', 'What others can use from it'], rows: rows.map((f) => [
        [{ file: f.file }], [plural(f.usedBy, 'file')], [f.lines.toLocaleString('en')],
        some([...new Set(map.symbols.filter((s) => s.file === f.file && s.exported).map((s) => s.name))].map((code) => ({ code })), 5),
      ]) } as Block,
    ],
  };
}

export function routes(map: CodeMap) {
  if (!map.routes.length) return { title: 'Routes', blocks: [text('No routes were found. Only Express routes can be read.')] };
  const shared = sharedSteps(map.routes);
  const blocks: Block[] = [];
  if (shared) blocks.push(text('Every request first passes through ', ...guards(map.routes[0].guards.slice(0, shared)), '.'));
  blocks.push({ kind: 'table', title: 'All routes', head: ['Method', 'Path', shared ? 'Then passes through' : 'Passes through first', 'Code'], rows: map.routes.map((r) => [
    [r.method], [{ code: r.path }, ...(r.conditional ? [' (only sometimes)'] : [])],
    r.guards.length > shared ? guards(r.guards.slice(shared)) : [shared ? 'Nothing else' : 'Nothing'],
    [{ file: r.file, lines: r.lines }],
  ]) });
  return { title: 'Routes', blocks };
}

/** The diagram of a request, with what someone needs to know to read it. */
export function requestBlocks(map: CodeMap, route: CodeMap['routes'][number]): Block[] {
  const request = followRequest(map, route);
  if (!request) return [];
  const { diagram, left } = request;
  return [
    text(`Solid arrows show the order. Dashed arrows go to what a step can use, which depends on the request. Packages are only shown when the request passes through them.${left ? ` ${plural(left, 'more function or table', 'more functions and tables')} did not fit.` : ''}${shortcuts(diagram)}`),
    { kind: 'diagram', diagram, title: `What can happen during ${route.method} ${route.path}`, head: ['Step', 'Leads to'] },
  ];
}

export function oneRequest(map: CodeMap) {
  const route = exampleRoute(map);
  if (!route) return undefined;
  return { title: 'One request, step by step', blocks: [text('An example of how the parts work together: ', { code: `${route.method} ${route.path}` }, '.'), ...requestBlocks(map, route)] };
}

const guards = (list: Guard[]): Text => list.flatMap((g, i) => [...(i ? [', '] : []), { code: g.name }, ...(g.conditional ? [' (sometimes)'] : [])]);

export function tables({ tables = [] }: CodeMap) {
  if (!tables.length) return undefined;
  const known = new Set(tables.map((t) => t.name.toLowerCase()));
  const diagram = tableDiagram(tables);
  const blocks: Block[] = [text('Read from the SQL files in order, so later changes are included.')];
  if (diagram) blocks.push(
    text(`${diagram.boxes.length < tables.length ? `These are ${diagram.boxes.length} of the ${tables.length} tables, the ones with the most connections. ` : ''}Each arrow goes from a table to one that it points to, like an order to its customer. A number means that it does so more than once.${shortcuts(diagram)}`),
    { kind: 'diagram', diagram, title: 'How the database tables are connected', head: ['Table', 'Points to'] });
  blocks.push({ kind: 'table', title: 'The database tables and their columns', head: ['Table', 'Columns', 'Points to', 'Made in'], rows: tables.map((t) => [
    [{ code: t.name }],
    t.columns.length ? t.columns.flatMap((c, i) => [...(i ? [', '] : []), { code: c.name }, ...(c.type ? [` ${c.type}`] : [])]) : ['Unknown'],
    t.references.length ? t.references.flatMap((r, i) => [...(i ? [', '] : []), { code: r.table }, ' by ', { code: r.columns.join(', ') }, ...(known.has(r.table.toLowerCase()) ? [] : [' (not in the SQL files)'])]) : ['Nothing'],
    [{ file: t.file, lines: t.lines }],
  ]) });
  return { title: 'Database', blocks };
}

export function settings(map: CodeMap) {
  const rows = settingRows(map);
  if (!rows.length) return { title: 'Settings', blocks: [text('No settings were found. They usually come from ', { code: 'process.env' }, '.')] };
  return { title: 'Settings', blocks: [
    text('Names only. Their values are not part of this document.'),
    { kind: 'table', title: 'Settings and where they are read', head: ['Setting', 'Read in'], rows: rows.map((s) => [[{ code: s.name }], some(s.places.map(({ file, lines }) => ({ file, lines })), 3)]) } as Block,
  ] };
}

const packageNames = (map: CodeMap) => Object.keys(map.packages).filter((p) => !p.startsWith('node:')).sort();

export function packages(map: CodeMap) {
  const names = packageNames(map);
  if (!names.length) return undefined;
  return { title: 'Packages', blocks: [
    text('Code from others that this project uses.'),
    { kind: 'table', title: 'Packages and where they are used', head: ['Package', 'Used in'], rows: names.map((p) => [[{ code: p }], some(map.packages[p].map((file) => ({ file })), 3)]) } as Block,
  ] };
}

export function missing(map: CodeMap, skipped: { file: string; reason: string }[]) {
  const blocks: Block[] = [text('This document shows what can be read from the code without running it. It can\'t say why something was built this way.')];
  if (map.problems.length) blocks.push(text('These parts could not be worked out:'), { kind: 'list', items: map.problems.map((p) => [p.message, ...(p.file ? [' ', { file: p.file, lines: p.lines }] : [])]) });
  if (skipped.length) blocks.push(text('These files were not read:'), { kind: 'list', items: skipped.map((s) => [{ code: s.file }, `, ${s.reason}`]) });
  if (!map.problems.length && !skipped.length) blocks.push(text('Every route and setting that was noticed could be followed.'));
  return { title: "What's missing", blocks };
}

/** The first few, and how many more there are. */
function some(pieces: Piece[], max: number): Text {
  const text: Text = pieces.slice(0, max).flatMap((p, i) => (i ? [', ', p] : [p]));
  return pieces.length > max ? [...text, ` and ${pieces.length - max} more`] : text;
}
