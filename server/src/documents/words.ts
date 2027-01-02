import { plural } from '../map/lists.ts';
import { text, type Block, type Document, type Text } from './overview.ts';
import type { Sentence, Written } from './readers.ts';

/** Sentences by the AI as one piece of text, with the numbers of their sources. */
export const prose = (sentences: Sentence[], written: Written): Block => text(...sentences.flatMap((x, i): Text => [
  `${i ? ' ' : ''}${/[.!?]$/.test(x.text) ? x.text : `${x.text}.`}`, ...x.sources.flatMap((n): Text => [' ', { file: written.sources[n - 1].file, lines: written.sources[n - 1].lines, note: n }]),
]).flatMap(backticks));

/** Turns names between backticks into code. */
export function backticks(piece: Text[number]): Text {
  if (typeof piece !== 'string') return [piece];
  const parts = piece.split('`');
  if (parts.length % 2 === 0) return [piece];
  return parts.flatMap((p, i): Text => (!p ? [] : i % 2 ? [{ code: p }] : [p]));
}

export function sources({ sections, sources: list, left, facts, offered }: Written): Document['sections'][number] {
  // Without the ones behind sentences that a person changed or removed. The others keep their numbers.
  const used = new Set(sections.flatMap((s) => s.sentences.flatMap((x) => x.sources)));
  const blocks: Block[] = [
    text('The checked facts that the sentences were made from, and where they are in the code.'),
    { kind: 'table', head: ['Number', 'Fact', 'Code'], rows: list.flatMap((s, i) => (used.has(i + 1) ? [[[String(i + 1)], backticks(s.statement), [{ file: s.file, lines: s.lines }]]] : [])) },
  ];
  const notes = [left ? `${plural(left, 'sentence was', 'sentences were')} left out, because the facts didn't prove ${left === 1 ? 'it' : 'them'} or the words didn't fit the reader.` : '', offered < facts ? `The AI could choose from ${offered} of ${facts} facts, because more didn't fit.` : ''].filter(Boolean);
  if (notes.length) blocks.push(text(notes.join(' ')));
  return { title: 'Where this comes from', blocks };
}
