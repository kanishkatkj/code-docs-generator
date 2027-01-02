import type { Sentence, Written } from './readers.ts';

/** The text of every sentence, for each section in the order the AI wrote them. An empty section was removed. */
export type Edits = string[][];

export const MAX_SENTENCES = 60;
export const MAX_LENGTH = 1000;

export const textsOf = (written: Written): Edits => written.sections.map((s) => s.sentences.map((x) => x.text));

/**
 * Puts a person's changes into what the AI wrote. A sentence only keeps its sources if it's still
 * word for word the one that was checked. Any other sentence is the person's own, and has none.
 */
export function withEdits(written: Written, edits?: Edits | null): Written {
  if (!edits) return written;
  const sections = written.sections.map((s, i) => {
    const checked = new Map(s.sentences.map((x) => [x.text, x]));
    return { ...s, sentences: (edits[i] ?? []).map((text): Sentence => checked.get(text) ?? { text, sources: [] }) };
  });
  return { ...written, sections: sections.filter((s) => s.sentences.length) };
}

/** Sentences that come from a person. Everything the AI wrote has at least one source. */
export const ownSentences = (written: Written) => written.sections.reduce((n, s) => n + s.sentences.filter((x) => !x.sources.length).length, 0);
