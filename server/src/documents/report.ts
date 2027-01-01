import { atAGlance, connections, oneRequest, packages, routes, settings, sizes, tables, text, type Block, type Document, type Source, type Text } from './overview.ts';
import { READERS, type Kind, type Reader, type Written } from './readers.ts';
import { folderDiagram } from './diagram.ts';
import { plural } from '../map/lists.ts';
import type { CodeMap } from '../map/types.ts';

type Section = Document['sections'][number];

interface Order {
  kind: Kind;
  reader: Reader;
  about?: string;
}

export const readerName = ({ reader, about }: Pick<Order, 'reader' | 'about'>) => (reader === 'other' && about ? about : READERS[reader].name);

/** Puts what the AI wrote together with tables and diagrams that fit the reader. Those come from the map, so no AI can get them wrong. */
export function report(source: Source, order: Order, written: Written): Document {
  const { name, repo, commit, map } = source;
  const words = written.sections.map((s): Section => ({ title: s.title, blocks: [text(...s.sentences.flatMap((x, i): Text => [
    `${i ? ' ' : ''}${/[.!?]$/.test(x.text) ? x.text : `${x.text}.`}`, ...x.sources.flatMap((n): Text => [' ', { file: written.sources[n - 1].file, lines: written.sources[n - 1].lines, note: n }]),
  ]).flatMap(backticks))] }));
  const pictures = order.kind === 'summary' ? [] : visuals(order.reader, map);
  return {
    title: `${name}: ${order.kind} for ${/^(a|an|someone)\b/i.test(readerName(order)) ? lower(readerName(order)) : readerName(order)}`,
    ...(repo && commit && { source: { repo, commit } }),
    large: order.reader === 'older',
    intro: ['Written by an AI from facts that were checked against the code', ...(commit ? [', version ', { code: commit.slice(0, 7) }] : []), '. Each number leads to the lines behind a sentence. A check can miss a mistake, so look there when it matters.'],
    sections: [...words, ...pictures.filter((s) => s !== undefined), ...(words.length ? [sources(written)] : [])],
  };
}

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

/** Turns names between backticks into code. */
function backticks(piece: Text[number]): Text {
  if (typeof piece !== 'string') return [piece];
  const parts = piece.split('`');
  if (parts.length % 2 === 0) return [piece];
  return parts.flatMap((p, i): Text => (!p ? [] : i % 2 ? [{ code: p }] : [p]));
}

/** Developers get everything that fits. Others get two or three simple ones, and a child gets one. */
function visuals(reader: Reader, map: CodeMap): (Section | undefined)[] {
  if (reader === 'developer') return [atAGlance(map), sizes(map), connections(map), routes(map), oneRequest(map), tables(map), settings(map), packages(map)];
  if (reader === 'recruiter') return [atAGlance(map), packages(map), firstBars(map)];
  if (reader === 'child') return [parts(map)];
  return [numbers(map), parts(map)];
}

/** Only the folders, without the longest files. */
function firstBars(map: CodeMap): Section | undefined {
  const all = sizes(map);
  return all && { title: all.title, blocks: all.blocks.slice(0, 2) };
}

/** The size of a project, without words that only programmers use. */
function numbers(map: CodeMap): Section {
  const lines = map.files.reduce((sum, f) => sum + f.lines, 0);
  const rows = [
    ['Files with code', map.files.length],
    ['Lines of code', lines],
    ...(map.routes.length ? [['Different requests it can answer', map.routes.length] as const] : []),
    ...(map.tables?.length ? [['Lists of information it keeps', map.tables.length] as const] : []),
  ] as const;
  return { title: 'In numbers', blocks: [{ kind: 'table', head: ['What', 'How many'], rows: rows.map(([what, n]) => [[what], [n.toLocaleString('en')]]) }] };
}

/** One simple picture of the parts. */
function parts(map: CodeMap): Section | undefined {
  const diagram = folderDiagram(map);
  return diagram && { title: 'A picture of its parts', blocks: [
    text('Each box is one part of the program. An arrow means that a part asks another one for help.'),
    { kind: 'diagram', diagram, title: 'The parts of the program', head: ['Part', 'Asks for help'] },
  ] };
}

function sources({ sources: list, left, facts, offered }: Written): Section {
  const blocks: Block[] = [
    text('The checked facts that the sentences were made from, and where they are in the code.'),
    { kind: 'table', head: ['Number', 'Fact', 'Code'], rows: list.map((s, i) => [[String(i + 1)], backticks(s.statement), [{ file: s.file, lines: s.lines }]]) },
  ];
  const notes = [left ? `${plural(left, 'sentence was', 'sentences were')} left out, because the facts didn't prove ${left === 1 ? 'it' : 'them'} or the words didn't fit the reader.` : '', offered < facts ? `The AI could choose from ${offered} of ${facts} facts, because more didn't fit.` : ''].filter(Boolean);
  if (notes.length) blocks.push(text(notes.join(' ')));
  return { title: 'Where this comes from', blocks };
}
