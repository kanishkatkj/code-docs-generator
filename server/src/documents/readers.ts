/** Who a summary or report is for. The facts stay the same, and the words, length and pictures change. */
export const READERS = {
  developer: { name: 'A developer', detail: 'How it works, with all tables and diagrams' },
  recruiter: { name: 'A recruiter', detail: 'What was built, and the skills it shows' },
  business: { name: 'A salesperson', detail: 'What it can do, without promises the code can\'t keep' },
  plain: { name: 'Someone without a technical background', detail: 'What it does, in plain words' },
  older: { name: 'An older person', detail: 'Calm and step by step, in larger text' },
  child: { name: 'A child', detail: 'Very short, with one simple picture' },
  other: { name: 'Someone else', detail: 'You describe them' },
} as const;

export type Reader = keyof typeof READERS;
export type Kind = 'summary' | 'report';

export const MAX_ABOUT = 200;

/** One sentence, and the numbers of the sources that prove it. Numbers start at 1. */
export interface Sentence {
  text: string;
  sources: number[];
}

/** What the AI wrote, after the checks. Everything needed to show it is in here. */
export interface Written {
  sections: { title: string; sentences: Sentence[] }[];
  sources: { statement: string; file: string; lines: [number, number] }[];
  /** How many facts there were, and how many of them the AI could choose from. */
  facts: number;
  offered: number;
  /** Sentences that didn't pass the checks. */
  left: number;
}
