import { atAGlance, connections, oneRequest, packages, routes, settings, sizes, tables, text, type Document, type Source } from './overview.ts';
import { ownSentences, withEdits, type Edits } from './edits.ts';
import { READERS, type Kind, type Reader, type Written } from './readers.ts';
import { folderDiagram } from './diagram.ts';
import { architecture, handover, readme } from './guides.ts';
import { paper } from './paper.ts';
import { prose, sources } from './words.ts';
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
export function report(source: Source, order: Order, original: Written, edits?: Edits | null): Document {
  const written = withEdits(original, edits);
  const doc = build(source, order, written);
  const own = ownSentences(written);
  return own ? { ...doc, intro: [...doc.intro, ` ${plural(own, 'sentence has', 'sentences have')} no number. The author wrote or changed ${own === 1 ? 'it' : 'them'}, and ${own === 1 ? 'it was' : 'they were'} not checked against the code.`] } : doc;
}

function build(source: Source, order: Order, written: Written): Document {
  if (order.kind === 'paper') return paper(source, written);
  if (order.kind === 'readme') return readme(source, written);
  if (order.kind === 'architecture') return architecture(source, written);
  if (order.kind === 'handover') return handover(source, written);
  const { name, repo, commit, map } = source;
  const words = written.sections.map((s): Section => ({ title: s.title, blocks: [prose(s.sentences, written)] }));
  const pictures = order.kind === 'summary' ? [] : visuals(order.reader, map);
  return {
    title: `${name}: ${order.kind} for ${/^(a|an|someone)\b/i.test(readerName(order)) ? lower(readerName(order)) : readerName(order)}`,
    ...(repo && commit && { source: { repo, commit } }),
    large: order.reader === 'older',
    intro: ['Written by an AI from facts that were checked against the code', ...(commit ? [', version ', { code: commit.slice(0, 7) }] : []), '. Each number leads to the lines behind a sentence. A check can miss a mistake, so look there when it matters.'],
    sections: [...words, ...pictures.filter((s) => s !== undefined), ...(written.sections.some((s) => s.sentences.some((x) => x.sources.length)) ? [sources(written)] : [])],
  };
}

const lower = (s: string) => s[0].toLowerCase() + s.slice(1);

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
