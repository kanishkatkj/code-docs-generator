import type { Setup } from './setup.ts';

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
export const KINDS = ['summary', 'report', 'paper', 'readme', 'architecture', 'handover'] as const;
export type Kind = (typeof KINDS)[number];
/** Only these ask who they are for. The others are always written for a developer. */
export const hasReader = (kind: Kind) => kind === 'summary' || kind === 'report';

export const MAX_ABOUT = 200;

/** One sentence, and the numbers of the sources that prove it. Numbers start at 1. */
export interface Sentence {
  text: string;
  sources: number[];
}

export type Part = 'features' | 'abstract' | 'introduction' | 'data' | 'rules' | 'folder';

/** What the AI wrote, after the checks. Everything needed to show it is in here. */
export interface Written {
  sections: { title: string; sentences: Sentence[]; /** Where it belongs in a paper. The title of a folder is its path. */ part?: Part }[];
  sources: { statement: string; file: string; lines: [number, number] }[];
  /** How many facts there were, and how many of them the AI could choose from. */
  facts: number;
  offered: number;
  /** Sentences that didn't pass the checks. */
  left: number;
  /** Only in papers: code files without a single checked fact, the longest first. */
  silent?: string[];
  /** From package.json, for documents that say how to run the project. */
  setup?: Setup;
  /** One checked fact for each file, for the handover guide. */
  told?: Record<string, { statement: string; lines: [number, number] }>;
  /** In papers and handover guides: what the author wrote down to do later. */
  notes?: { text: string; file: string; lines: [number, number] }[];
}

/** The name of a downloaded document, without its ending. */
export const fileName = (project: string, { kind, reader }: { kind: Kind; reader: Reader }) => `${project}-${kind}${hasReader(kind) ? `-${reader}` : ''}`;
