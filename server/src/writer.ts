import { z } from 'zod';
import { actions } from './actions.ts';
import type { Ai } from './ai.ts';
import type { Db } from './db.ts';
import { hasReader, type Kind, type Part, type Reader, type Written } from './documents/readers.ts';
import { setupOf } from './documents/setup.ts';
import { fileRows } from './map/lists.ts';
import type { CodeMap } from './map/types.ts';
import { notesIn } from './notes.ts';
import { ask, between, counted, DATA, text } from './reader.ts';

/** A checked fact, with the place that proves it. */
export interface KnownFact {
  statement: string;
  file: string;
  lines: [number, number];
}

export interface Order {
  kind: Kind;
  reader: Reader;
  /** The reader in the user's own words, for someone else. */
  about?: string;
}

export interface Style {
  how: string;
  /** Titles are fixed, because nothing could check a title made up by the AI. */
  sections: [title: string, about: string][];
  /** Sentences in each section, and in a summary. */
  most: number;
  /** Names from the code would only confuse this reader. */
  plain?: boolean;
  /** Technologies are fine, but no names or places from the code. */
  nameless?: boolean;
  /** The facts come with their files, so the text can say where something happens. */
  places?: boolean;
}

const PLAIN = 'Use everyday words. Never write names from the code, file names, commands, or words that only programmers know. Don\'t name tools or packages either. Say what happens for the people who use the program, like "people can log in" and not "people can send a request to log in".';

const STYLES: Record<Reader, Style> = {
  developer: {
    how: 'The reader is a developer who will work on this code. Be exact, with the real names, numbers and conditions. Put names from the code between backticks.',
    sections: [['What it does', 'what the program is for and what it can do'], ['How it works', 'how the main parts do their work'], ['Data', 'what is stored or passed on, and in which form'], ['Rules, limits and errors', 'checks, limits, and what happens when something goes wrong']],
    most: 7,
  },
  recruiter: {
    how: 'The reader is a recruiter who is not a programmer but knows the names of common technologies. Say what was built and which technology or method it uses. No praise, and nothing about the person who made it.',
    sections: [['What was built', 'what the program does'], ['Technology and methods', 'the technologies and methods it uses, and for what'], ['Care for safety and errors', 'how it protects data and handles mistakes']],
    most: 5, nameless: true,
  },
  business: {
    how: `The reader is a salesperson who has to explain this to customers. Say what the product does for the people who use it. No praise and no promises. ${PLAIN}`,
    sections: [['What it can do', 'what people can do with it'], ['How it protects people', 'safety and privacy'], ['What to know before promising anything', 'its limits and rules']],
    most: 5, plain: true,
  },
  plain: {
    how: `The reader has no technical background. ${PLAIN} Keep sentences short.`,
    sections: [['What it does', 'what the program does for the people who use it'], ['How it works', 'what happens inside, in simple words'], ['How it stays safe', 'how it protects people and handles mistakes']],
    most: 5, plain: true,
  },
  older: {
    how: `The reader is an older person who doesn't use many apps. Be calm and polite, never talk down. ${PLAIN} Explain one thing at a time, in the order it happens. Keep sentences short.`,
    sections: [['What it is for', 'what the program does for people'], ['What happens, step by step', 'what happens when someone uses it, in order'], ['How it keeps things safe', 'how it protects people']],
    most: 4, plain: true,
  },
  child: {
    how: `The reader is a child of about 9 years. ${PLAIN} Use very short sentences. Compare things with something a child knows, like a key, a box or a list.`,
    sections: [['What does it do?', 'what the program does'], ['How does it do that?', 'two or three things that happen inside']],
    most: 4, plain: true,
  },
  other: {
    how: 'The reader is described between the markers. Choose words that this person understands.',
    sections: [['What it does', 'what the program does'], ['How it works', 'how the main parts do their work'], ['Rules and limits', 'checks, limits and what happens when something goes wrong']],
    most: 5,
  },
};

/** The parts that go through the whole program. The folders come after them. */
const PAPER: Style = {
  how: 'The reader is a technical person who doesn\'t know this program, like a teacher or a reviewer. Write in the formal and neutral style of a technical paper, in full sentences and in the present tense. Be exact, with the real names, numbers and conditions. Put names from the code between backticks. Each fact starts with its file. The reader can\'t see that, so never write "the file", "the function", "the code" or "the method" without saying which one, by its name or its file.',
  sections: [['Introduction', 'what the program is for and what people can do with it'], ['Data', 'which information is stored or passed on, in which form, and for how long'], ['Rules, limits and errors', 'who is allowed to do what, checks, limits, and what happens when something goes wrong']],
  most: 8, places: true,
};

const README: Style = {
  how: 'The reader found this project online and wants to know what it is. Write like a good README: short, friendly and concrete sentences about the program and the people who use it. Names of well-known technologies are fine. Never write names of functions, files or classes, and no addresses of requests. Say what people do, like "log in", and never write "request" or "this file". No praise.',
  sections: [['About', 'what the program is for and what people can do with it']],
  most: 5, nameless: true,
};

interface Topic {
  part: Part;
  title: string;
  about: string;
  least: number;
  most: number;
  /** Facts that don't fit here. */
  not: RegExp[];
  /** Facts that fit best. Others are only used if there are too few of these. */
  best?: RegExp;
  /** Starts with what people can do, and leaves out files that only help others. */
  lead?: boolean;
}

interface Outline {
  style: Style;
  /** In this order, and each fact only once. */
  topics: Topic[];
  /** Sentences about each folder. */
  perFolder: number;
  abstract?: boolean;
  /** What people can do, as a list. */
  features?: boolean;
}

/** About 6,000 tokens, which leaves room for the instructions and the reply in a small model. */
const MAX_TEXT = 20_000;

const MAX_SENTENCE = 300;
/** In a paper, the AI often puts two or three sentences together. */
const MAX_PASSAGE = 500;

/** Only the numbers in the list. The model can't even write another one. */
const oneOf = (count: number) => z.literal(Array.from({ length: count }, (_, i) => i + 1));
const draftOf = (count: number, most: number) => z.object({ sentences: z.array(z.object({ facts: z.array(oneOf(count)).min(1).max(most), sentence: text(5000) })).min(1).max(50) });
const Verdict = z.object({ shows: z.string(), proven: z.boolean() });

const pick = (how: string, parts: Style['sections'], most: number) => `You plan a text about a computer program, for one kind of reader. You get numbered facts about the program, sorted by file.
${how}
The text has these parts:
${parts.map(([title, topic], i) => `part${i + 1}, "${title}": ${topic}.`).join('\n')}
For each part, choose the ${Math.min(3, most)} to ${most} facts that tell this reader the most about it, and give their numbers in a good order to tell them.
- Look through all facts to the end of the list before choosing. The best ones can be anywhere.
- Prefer facts about what people can do with the program and what it does for them. Skip facts about how files are organized, what they export, and tools for developers, unless the reader needs them.
- Use each fact in one part only.
${DATA}`;

const write = (how: string, topic: string) => `You write one part of a text about a computer program, for one kind of reader.
${how}
This part is about: ${topic}.
You get a few numbered facts. Retell them for this reader, in short sentences that can be read one after another.
- Each entry is one sentence of at most 25 words, with the numbers of the facts it retells. Most sentences retell one fact. Only put two together if they are about the same thing.
- Say nothing that isn't in those facts. No guesses, no reasons, no opinions, no advantages.
- Speak about the program, not about files, facts or functions, unless the reader is a developer.
${DATA}`;

const Simpler = z.object({ sentence: text(5000) });
const simpler = (how: string) => `You rewrite one sentence about a computer program, because it has words that its reader doesn't know.
${how}
Write one short sentence that says the same in everyday words. A request like POST /login or DELETE /items/:id becomes what people do with it: log in, or delete an item. Say nothing that isn't in the facts.
${DATA}`;

const CHECK = `You check one sentence from a text about a computer program. You see the sentence and the facts it was made from, and nothing else.
First write in shows, in one short sentence, what the facts say. Then set proven to true if the facts say the same. Set it to false if the sentence claims anything about the program that the facts don't say.
- Simpler or less exact words are fine, if they are still true.
- A comparison with something from daily life is fine, if it fits the facts. So is a short explanation of a general word.
- A request like POST /login or DELETE /items/:id shows what people can do with the program, like logging in or deleting an item.
- A reason, an advantage, or a word like all, always, never or only must be in the facts.
${DATA}`;

/** In a paper about many files, this could be any of them. */
const VAGUE = /^((if|when|in|during)\b[^,]*, )?(the|this|a) (file|function|code|method|endpoint|route|class|module|schema|middleware|job|service|handler)\b(?! `)/i;

/** The AI sometimes writes two sentences as one, so each is looked at. */
const vague = (text: string) => text.split(/(?<=\.) (?=[A-Z])/).some((s) => VAGUE.test(s));

/** Says where something happens if the sentence doesn't, and marks file names as code. */
function placed(sentence: string, file: string): string {
  if (vague(sentence) && !sentence.includes(file)) return `In \`${file}\`, ${sentence.replace(/^(The|This|A|An|If|When) /, (w) => w.toLowerCase())}`;
  return sentence.includes('`') ? sentence : sentence.replaceAll(file, `\`${file}\``);
}

/** Words that say nothing to people who don't program. */
const JARGON = /\b(functions?|variables?|parameters?|objects?|schemas?|middleware|json|https?|apis?|openapi|headers?|repositor(y|ies)|dependenc(y|ies)|endpoints?|status codes?|pars(e|es|ing)|arrays?|strings?|boolean|regex|async|backend|frontend|sql|urls?)\b/i;

const COUNTING = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** The numbers in a text. "One" only counts in front of a time, because it's often just a word. */
function numbersIn(s: string): string[] {
  const words = s.toLowerCase().replace(/\bone(?= (second|minute|hour|day|week|month|year)\b)/g, '1').replace(/\b[a-z]+\b/g, (w) => (COUNTING.includes(w) ? String(COUNTING.indexOf(w) + 2) : w));
  return (words.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replaceAll(',', ''));
}

/** Things that only belong in code: backticks, brackets, paths, file names and joinedWords. */
const CODE_NAMES = /[`{}<>=_]|\(\)|\w\/\w|(^|\s)\/\w|\.(?:[cm]?[jt]sx?|json|sql|env)\b|\b[a-z]+[A-Z]\w*|\b(GET|POST|PUT|PATCH|DELETE)\b/;

/** Points at something the reader of a README can't see. */
const EMPTY = /\b(send|make)s? (the program )?requests?\b|\b(these|those|this|such|specific|following|certain) ((types?|kinds?) of )?(requests?|methods?|endpoints?|features?|actions?)\b/i;

/** Without an ending like "by sending requests to specific endpoints", which says nothing and is in many sentences about requests. */
const shorter = (s: string) => s.replace(/,? (by|through|using|via|with) ((sending|making|using) )?([\w-]+ ){0,4}(requests?|endpoints?|api)\b[^,]*$/i, '').replace(/[^.!?]$/, '$&.');

/** A sentence that passed the checks, with the facts behind it. */
export interface Kept {
  text: string;
  facts: KnownFact[];
}
export type KeptSection = Omit<Written['sections'][number], 'sentences'> & { sentences: Kept[] };

/**
 * Writes a document from facts that were checked before. Each sentence names its facts and is
 * checked against only those. What doesn't pass is left out, so a text can be short, but not made up.
 */
export async function writeDocument(ai: Ai['ask'], order: Order, facts: KnownFact[], map: CodeMap, signal: AbortSignal): Promise<Written & { rejected: string[] }> {
  const { outline, style } = layoutOf(order);
  const known = usable(facts, map, style);
  const tools = toolsFor(ai, style, order.about ? `The reader: ${order.about}\n\n` : '', map, signal);
  const offered = new Set<KnownFact>();
  const offer = (from: KnownFact[]) => choose(from, map).map((f) => { offered.add(f); return f; });
  const sections = !known.length ? [] : outline ? await longSections(tools, outline, known, offer, map) : await shortSections(tools, style, order.kind, known, offer);

  return {
    ...numbered(sections), facts: known.length, offered: offered.size, left: tools.rejected.length, rejected: tools.rejected,
    ...(order.kind === 'paper' && { silent: silentFiles(facts, map) }),
  };
}

/** How a document is built. Summaries and reports depend on their reader instead. */
export function layoutOf({ kind, reader }: Order): { outline?: Outline; style: Style } {
  const outline = kind === 'summary' || kind === 'report' ? undefined : OUTLINES[kind];
  return { outline, style: outline?.style ?? STYLES[reader] };
}

/** What a text can be made from: what the map knows, and the facts that say something to this reader. */
export function usable(facts: KnownFact[], map: CodeMap, style: Style): KnownFact[] {
  // SQL files tell how the tables changed over time. The map knows how they are now.
  return [...mapFacts(map), ...facts.filter((f) => !ORGANIZATION.test(f.statement) && !WIRING.test(f.statement) && !REASON.test(f.statement) && !BUILDING.test(f.file) && !(style.plain && SHAPE.test(f.statement)) && !(map.tables?.length && f.file.endsWith('.sql')))];
}

/** Sources are numbered in the order they appear in the text. */
export function numbered(sections: KeptSection[]): Pick<Written, 'sections' | 'sources'> {
  const shown = [...new Set(sections.flatMap((s) => s.sentences.flatMap((x) => x.facts)))];
  return {
    sections: sections.map((s) => ({ ...s, sentences: s.sentences.map((x) => ({ text: x.text, sources: x.facts.map((f) => shown.indexOf(f) + 1).sort((a, b) => a - b) })) })),
    sources: shown,
  };
}

/** What the AI chooses from for one part of a short text. From a longer list, a small model mostly takes the first ones. */
export const MAX_CHOICE = 60;

export const shortParts = (style: Style, kind: Kind): Style['sections'] => (kind === 'summary' ? [['In short', 'what the program is for, what people can do with it, and the one or two most important things about how it works']] : style.sections);

/** The facts that fit a part of a short text best. */
export const bestFor = (title: string) => (/safe|safety|protects/i.test(title) ? SAFE : /rules|limits|promising/i.test(title) ? LIMITS : title === 'Data' ? KEPT : /technology/i.test(title) ? TECHNOLOGY : undefined);

async function shortSections({ plan, retell }: Tools, style: Style, kind: Kind, known: KnownFact[], offer: (from: KnownFact[]) => KnownFact[]): Promise<KeptSection[]> {
  const parts = shortParts(style, kind);
  const sections: KeptSection[] = [];
  const used = new Set<KnownFact>();
  const requests = known.filter((f) => f.statement.startsWith(REQUESTS));
  const others = known.filter((f) => !requests.includes(f) && !PLUMBING.test(f.statement) && !HELPING.test(f.file));
  for (const [n, [title, topic]] of parts.entries()) {
    const simple = style.plain || style.nameless;
    const sentences: Kept[] = [];
    // The first part says what the program is for, and what people can do with it says that best.
    if (!n) {
      const { said, unclear } = canDo(offer(requests));
      sentences.push(...said.slice(0, style.most));
      for (const f of unclear.slice(0, Math.min(2, style.most - sentences.length))) sentences.push(...await retell('one thing people can do with the program. Write one short sentence that starts with "People can" and says what they do, like "People can log in and out"', [f], 1, 1));
    }
    const fits = others.filter((f) => !used.has(f) && !((!n || simple) && TUNING.test(f.statement)));
    const best = bestFor(title);
    const good = best ? fits.filter((f) => best.test(f.statement)) : [];
    const left = good.length >= 3 ? good : fits;
    const room = style.most - sentences.length;
    // For someone who doesn't program, details about the inside would only get in the way of what people can do.
    const enough = !room || (simple && sentences.length >= 3);
    const [chosen] = left.length && !enough ? await plan([[title, topic]], offer(left).slice(0, MAX_CHOICE), Math.min(room, n ? 2 : 1), room) : [[]];
    chosen.forEach((f) => used.add(f));
    sections.push({ title, sentences: [...sentences, ...await retell(topic, chosen)] });
  }
  return sections.filter((s) => s.sentences.length);
}

export const FOLDER = 'what the code in one folder of the program does, and how';
export const ABSTRACT = 'what the program is for, what people can do with it, and how it works in general';

/** Folders with a text of their own in a paper. */
const MAX_PARTS = 8;

/** First what goes through the whole program, then folder by folder with the facts that are left, and the abstract last. */
async function longSections({ plan, retell }: Tools, { topics, perFolder, abstract, features }: Outline, known: KnownFact[], offer: (from: KnownFact[]) => KnownFact[], map: CodeMap): Promise<KeptSection[]> {
  const sections: KeptSection[] = [];
  const used = new Set<KnownFact>();
  if (features) {
    const requests = offer(known.filter((f) => f.statement.startsWith(REQUESTS)).slice(0, 8));
    requests.forEach((f) => used.add(f));
    const { said, unclear } = canDo(requests);
    const sentences = said.map((s) => ({ ...s, text: s.text.replace(/^People can ./, (w) => w.at(-1)!.toUpperCase()) }));
    // One at a time, so each subject gets its own line.
    for (const f of unclear) sentences.push(...(await retell('one line of a list of features. Start with a verb and name the thing, like "Add, change and delete notes"', [f], 1, 1)));
    sections.push({ part: 'features', title: 'Features', sentences });
  }
  // One at a time. A small model that plans all of them together leaves the later ones nearly empty.
  for (const { part, title, about, least, most, not, best, lead } of topics) {
    // The list already says what the program is for, better than a text made of what is left.
    if (features && sections[0].sentences.length) break;
    // Requests are told by the rule below. Retold by the AI, a list of them gets addresses and methods that don't exist.
    const fits = known.filter((f) => !used.has(f) && !f.statement.startsWith(REQUESTS) && !not.some((n) => n.test(f.statement)) && !(lead && (HELPING.test(f.file) || TUNING.test(f.statement))));
    const { said, unclear } = lead ? canDo(offer(known.filter((f) => f.statement.startsWith(REQUESTS)))) : { said: [], unclear: [] };
    const sentences = said.slice(0, 5);
    const first = unclear.slice(0, sentences.length ? 1 : 3);
    const good = best ? fits.filter((f) => best.test(f.statement)) : [];
    const left = good.length >= 3 ? good : fits;
    if (!sentences.length && !first.length && !left.length) continue;
    const chosen = [...first, ...(left.length ? await plan([[title, about]], offer(left), least, most) : [[]])[0]];
    [...chosen, ...sentences.flatMap((s) => s.facts)].forEach((f) => used.add(f));
    sections.push({ part, title, sentences: [...sentences, ...await retell(about, chosen)] });
  }

  const lines = new Map(map.files.map((f) => [f.file, f.lines]));
  const folders = [...Map.groupBy(known.filter((f) => !used.has(f)), (f) => folderOf(f.file))].filter(([, own]) => perFolder && own.length > 1)
    .map(([folder, own]) => ({ folder, own, size: [...new Set(own.map((f) => f.file))].reduce((sum, f) => sum + (lines.get(f) ?? 0), 0) }))
    .sort((a, b) => b.size - a.size || a.folder.localeCompare(b.folder)).slice(0, MAX_PARTS).sort((a, b) => a.folder.localeCompare(b.folder));
  for (const { folder, own } of folders) {
    const offered = offer(own);
    const [best] = offered.length > perFolder ? await plan([['This folder', FOLDER]], offered, Math.min(3, perFolder), perFolder) : [offered];
    // File by file. With several files at once, the AI says things about one that are true for another.
    const sentences: Kept[] = [];
    for (const same of Map.groupBy(best, (f) => f.file).values()) sentences.push(...await retell(FOLDER, same, 3));
    sections.push({ part: 'folder', title: folder, sentences });
  }

  if (!abstract) return sections.filter((s) => s.sentences.length);
  // Only from what the paper says, so the abstract can't promise anything that isn't in it.
  const told = [...new Set(sections.flatMap((s) => s.sentences.flatMap((x) => x.facts)))].filter((f) => !PLUMBING.test(f.statement) && !INSIDE.test(f.statement));
  const { said } = canDo(told.filter((f) => f.statement.startsWith(REQUESTS)));
  const others = told.filter((f) => !f.statement.startsWith(REQUESTS) && !TUNING.test(f.statement));
  const [more] = others.length ? await plan([['Abstract', ABSTRACT]], offer(others), 3, 4) : [[]];
  sections.unshift({ part: 'abstract', title: 'Abstract', sentences: [...said.slice(0, 3), ...await retell(ABSTRACT, more)] });
  return sections.filter((s) => s.sentences.length);
}

/** Files the text can't say anything about. */
function silentFiles(facts: KnownFact[], map: CodeMap): string[] {
  const told = new Set(facts.map((f) => f.file));
  return map.files.filter((f) => !f.test && !told.has(f.file)).sort((a, b) => b.lines - a.lines).map((f) => f.file);
}

export const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));

type Tools = ReturnType<typeof toolsFor>;

/** Choosing and writing are separate steps, because a small model that has to do both just takes the first facts it sees. */
export function toolsFor(ai: Ai['ask'], style: Style, reader: string, map: CodeMap, signal: AbortSignal) {
  const rejected: string[] = [];
  const packages = new Set(Object.keys(map.packages).map((p) => p.replace(/^node:/, '').toLowerCase()));
  const technical = (s: string) => style.nameless ? CODE_NAMES.test(s.replace(/\b(Node|Vue|Next|Express)\.js\b/g, '')) || EMPTY.test(s) || vague(s) : CODE_NAMES.test(s) || JARGON.test(s) || s.toLowerCase().split(/[^\w@/.-]+/).some((w) => packages.has(w.replace(/\.$/, '')));

  /** The facts for each part. A fact is only told once, so the parts don't repeat each other. */
  async function plan(parts: Style['sections'], offered: KnownFact[], least: number, most = style.most, wanted = ''): Promise<KnownFact[][]> {
    const byFile = Map.groupBy(offered.keys(), (i) => offered[i].file);
    const list = [...byFile].map(([file, own]) => `${file}\n${own.map((i) => `${i + 1}. ${offered[i].statement}`).join('\n')}`).join('\n\n');
    // Without a minimum, a small model likes to choose nothing.
    const Plan = z.object(Object.fromEntries(parts.map((_, i) => [`part${i + 1}`, z.array(oneOf(offered.length)).min(Math.min(least, offered.length)).max(40)])));
    const plan: Record<string, number[]> = await ask(ai, { purpose: 'write', instructions: pick(style.how, parts, most), text: between(`${reader}${wanted && `Wanted: ${wanted}\n\n`}Facts:\n${list}`), schema: Plan }, signal);
    const taken = new Set<number>();
    return parts.map((_, n) => {
      const chosen = [...new Set(plan[`part${n + 1}`])].filter((i) => !taken.has(i)).slice(0, most);
      chosen.forEach((i) => taken.add(i));
      return chosen.map((i) => offered[i - 1]);
    });
  }

  const say = (f: KnownFact) => (style.places ? `In ${f.file}: ${f.statement}` : f.statement);

  /** `together` is how many facts one sentence can use, and `enough` how many sentences are needed. */
  async function retell(topic: string, chosen: KnownFact[], together = style.places || style.nameless ? 1 : 20, enough = Infinity): Promise<Kept[]> {
    if (!chosen.length) return [];
    const own = chosen.map((f, k) => `${k + 1}. ${say(f)}`).join('\n');
    const draft = await ask(ai, { purpose: 'write', instructions: write(style.how, topic), text: between(`${reader}Facts:\n${own}`), schema: draftOf(chosen.length, together) }, signal);
    const sentences: Kept[] = [];
    for (const { sentence: drafted, facts: numbers } of draft.sentences.slice(0, style.most)) {
      if (sentences.length >= enough) break;
      const first = style.nameless ? shorter(drafted) : drafted;
      const from = [...new Set(numbers)].map((x) => chosen[x - 1]);
      const proof = from.map((f) => `- ${say(f)}`).join('\n');
      let sentence = first;
      // One more try, because the fact behind a sentence with technical words is often a good one.
      if ((style.plain || style.nameless) && first.length <= MAX_SENTENCE && technical(first)) {
        sentence = (await ask(ai, { purpose: 'write', instructions: simpler(style.how), text: between(`Sentence: ${first}\n\nFacts:\n${proof}`), schema: Simpler }, signal)).sentence;
        if (style.nameless) sentence = shorter(sentence);
      }
      if (style.places) sentence = placed(sentence, from[0].file);
      // A sentence has to add something: at least one fact that wasn't told yet.
      const same = Math.min(...from.map((f) => sentences.filter((s) => s.facts.includes(f)).length));
      const problem = sentence.length > (style.places ? MAX_PASSAGE : MAX_SENTENCE) ? 'too long' : (style.plain || style.nameless) && technical(sentence) ? 'too technical' : numbersIn(sentence).some((n) => !numbersIn(proof).includes(n)) ? 'another number' : same >= (from[0].statement.startsWith(REQUESTS) ? 3 : 1) ? 'said twice' : undefined;
      if (problem) { rejected.push(`${sentence} (${problem})`); continue; }
      const question = between(`Sentence: ${sentence}\n\nFacts:\n${proof}`);
      const { proven } = await ask(ai, { purpose: 'check', instructions: CHECK, text: question, schema: Verdict }, signal);
      if (proven) sentences.push({ text: sentence, facts: from });
      else rejected.push(`${sentence} (not proven)`);
    }
    return sentences;
  }
  return { plan, retell, rejected };
}

/** One of these holds several things people can do, so it can be told in several sentences. */
export const REQUESTS = 'People can send the program these requests:';

/** What people can do, as far as a rule can tell it. The AI has to say it for the others, like logging in. */
function canDo(requests: KnownFact[]): { said: Kept[]; unclear: KnownFact[] } {
  const said = actions(requests.map((f) => f.statement.slice(REQUESTS.length + 1, -1).split(', '))).map(({ text, from }) => ({ text, facts: from.map((i) => requests[i]) }));
  const clear = new Set(said.flatMap((s) => s.facts));
  return { said, unclear: requests.filter((f) => !clear.has(f)) };
}

/** What people can ask the program to do, and what it stores. The map knows this exactly, so no AI has to check it. */
function mapFacts(map: CodeMap): KnownFact[] {
  // Routes that only exist sometimes, like documentation during development, are left out, because a sentence would promise them.
  // The others are put together for each subject, or a text would tell every address in a sentence of its own. In /articles/:id/comments, the subject is comments.
  const subject = (path: string) => /\/:[^/]+\/([^/:]+)/.exec(path)?.[1] ?? '';
  const accounts = (all: CodeMap['routes']) => all.every((r) => ACCOUNTS.test(r.path));
  // Subjects with the most addresses come first, because they say the most about what the program is for. Nearly every program has accounts, so those come last.
  const routes = [...Map.groupBy(map.routes.filter((r) => r.method !== 'OPTIONS' && !r.conditional && /\w/.test(r.path) && !ALIVE.test(r.path)), (r) => `${r.file}\n${subject(r.path)}`).values()].sort((a, b) => Number(accounts(a)) - Number(accounts(b)) || b.length - a.length).flatMap((all) => {
    const { file } = all[0];
    const names = [...new Set(all.map((r) => `${r.method} ${r.path}`))];
    return Array.from({ length: Math.ceil(names.length / 8) }, (_, i): KnownFact => {
      const own = names.slice(i * 8, i * 8 + 8);
      const places = all.filter((r) => own.includes(`${r.method} ${r.path}`)).flatMap((r) => r.lines);
      return { statement: `${REQUESTS} ${own.join(', ')}.`, file, lines: [Math.min(...places), Math.max(...places)] };
    });
  });
  const tables = (map.tables ?? []).filter((t) => !t.name.startsWith('_')).map((t): KnownFact => ({ statement: `The program stores ${t.name} in its database${t.columns.length ? `, with ${t.columns.slice(0, 8).map((c) => c.name).join(', ')}` : ''}.`, file: t.file, lines: t.lines }));
  return [...routes.slice(0, 20), ...tables.slice(0, 20)];
}

const ACCOUNTS = /\/(auth\w*|users?|accounts?|sessions?|log-?in|log-?out|sign-?(in|up|out)|register|me|profile|passwords?|tokens?)(\/|$)/i;
/** Settings of the inner workings. In plain words they turn into something wrong, like tokens into words. */
export const TUNING = /\b(\d+ tokens|tokens? (limit|count|budget)|number of tokens|batch\w*|constant|prefix|context|components?|hooks?|props?|states?|superclass|parallelism|workers?)\b/i;
/** Only for machines that watch if the program runs. */
const ALIVE = /\/(health\w*|status|ping|ready|live|version)$/i;
/** A reason or a promise. Code shows what happens, and hardly ever why. */
const REASON = /\b(ensur(e|es|ing)|compatibility|maintainab\w*|scalab\w*|performance|best practices?)\b/i;
/** Only matters to people who build or change the code. */
const BUILDING = /(^|\/)(bin|scripts|evals?|benchmarks?)\/|(^|\/)\.\w+rc(\.\w+)?$|\.(config|preset|setup)\.\w+$/;
/** Describes the shape of the code. Retold in plain words, it says nothing. */
const SHAPE = /\b(interface|class|constructor|types?|typed|instance|index|property|properties|module|router|object|typescript|javascript|fields?|pattern|endpoint)\b/i;

/** Needed to run, but no answer to what a program is for. */
export const PLUMBING = /\b(config\w*|environment|logg\w+|container|inject\w*|instances?|debug)\b/i;
/** Files that say little about what a program is for. */
export const HELPING = /(^|\/)(config|utils?|helpers?|plugins?|types?|constants?)(\/|\.)|(^|\/)index\.\w+$/i;
export const LIMITS = /\b(if|only|must|not|unless|without|requires?|reject\w*|den(y|ies)|limit\w*|maximum|minimum|at (least|most)|fails?|invalid|checks?|verifies|permissions?|rights|expires?)\b/i;
const SAFE = /\b(passwords?|sessions?|log(s|ged)? (in|out)|hash\w*|permissions?|rights|origin|secrets?|expir\w+|invalid|errors?|fails?|private|credentials?|confirm\w*)\b/i;
const TECHNOLOGY = /\b(ai|language model|models?|databases?|postgres\w*|sql|cach\w+|hash\w*|encrypt\w*|vectors?|embed\w*|stream\w*|queues?|smtp|emails?|pdfs?|ocr|react|express|websockets?|jwt|api)\b/i;
export const KEPT = /\b(stor(e|es|ed|ing)|sav(e|es|ed|ing)|databases?|models?|tables?|records?|documents?|hash\w*|delet\w+|expir\w+|collections?)\b/i;
export const INSIDE = /\b(default|middleware|decorator|callback|interface)\b/i;

const topic = (part: Part, [title, about]: [string, string], least: number, most: number, ...not: RegExp[]): Topic => ({ part, title, about, least, most, not: [PLUMBING, ...not] });
const [INTRODUCTION, STORED, RULES] = PAPER.sections;

const OUTLINES: Record<Exclude<Kind, 'summary' | 'report'>, Outline> = {
  paper: { style: PAPER, topics: [{ ...topic('introduction', INTRODUCTION, 3, 5, INSIDE, SHAPE), lead: true }, topic('data', STORED, 4, 8), topic('rules', RULES, 4, 8)], perFolder: 8, abstract: true },
  readme: { style: README, topics: [{ ...topic('introduction', README.sections[0], 3, 4, INSIDE, SHAPE), lead: true }], perFolder: 0, features: true },
  architecture: { style: PAPER, topics: [{ ...topic('introduction', ['In short', 'how the program answers a request, from checking it to storing something'], 3, 4, INSIDE, SHAPE), lead: true }, { ...topic('data', STORED, 3, 5), best: KEPT }], perFolder: 4 },
  handover: { style: PAPER, topics: [{ ...topic('introduction', INTRODUCTION, 3, 4, INSIDE, SHAPE), lead: true }, { ...topic('rules', RULES, 5, 8), best: LIMITS }], perFolder: 0 },
};

/** Says how the code is split up, and nothing about what it does. */
const ORGANIZATION = /\b(exports?|exported|imports?|imported|modular|default export|part of a larger)\b/i;

/** Which function uses which, or the shape of a type. Without the code next to it, that says nothing. */
const WIRING = /\bfrom (the )?`?[\w./-]+\.[cm]?[jt]sx?\b|\b(interface|typescript type)\b/i;

/** As many facts as fit, taken in turns from every file, so one long file can't push out the rest. The most used files come first. */
export function choose(facts: KnownFact[], map: CodeMap): KnownFact[] {
  const byFile = Map.groupBy(facts, (f) => f.file);
  const rank = new Map(fileRows(map).map((f, i) => [f.file, i]));
  const files = [...byFile.keys()].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || a.localeCompare(b));
  const chosen: KnownFact[] = [];
  let size = 0;
  for (let turn = 0; ; turn++) {
    const round = files.flatMap((f) => byFile.get(f)![turn] ?? []);
    if (!round.length) return chosen;
    for (const fact of round) {
      size += fact.statement.length + 6;
      if (size > MAX_TEXT) return chosen;
      chosen.push(fact);
    }
  }
}

/** The first fact of each file that says what it does. */
export function oneEach(facts: KnownFact[]): Written['told'] {
  const good = facts.filter((f) => !ORGANIZATION.test(f.statement) && !REASON.test(f.statement));
  return Object.fromEntries([...Map.groupBy(good, (f) => f.file)].map(([file, [{ statement, lines }]]) => [file, { statement, lines }]));
}

export const savedFacts = async (db: Db, snapshotId: string): Promise<KnownFact[]> => (await db.query<KnownFact>(
  `SELECT a.statement, f.path AS file, json_build_array(e.line_start, e.line_end) AS lines FROM facts a JOIN evidence e ON e.fact_id = a.id JOIN files f ON f.id = e.file_id
   WHERE f.snapshot_id = $1 ORDER BY f.path, e.line_start, a.id`, [snapshotId])).rows;

/** Writes a document that is waiting, and saves it. Doing it twice changes nothing. */
export async function writeSavedDocument(db: Db, ai: Ai, id: string, signal: AbortSignal): Promise<void> {
  const { rows: [row] } = await db.query<Order & { snapshotId: string; projectId: string; map: CodeMap }>(
    `SELECT d.kind, d.reader, d.about, d.snapshot_id AS "snapshotId", s.project_id AS "projectId", s.map FROM documents d JOIN snapshots s ON s.id = d.snapshot_id WHERE d.id = $1 AND d.status = 'waiting'`, [id]);
  if (!row) return; // Already written, or deleted.
  const facts = await savedFacts(db, row.snapshotId);
  const files = hasReader(row.kind) ? [] : (await db.query<{ path: string; content: string }>('SELECT path, content FROM files WHERE snapshot_id = $1 ORDER BY path', [row.snapshotId])).rows;
  const { rejected: _, ...rest } = await writeDocument(counted(db, ai, row.projectId), row, facts, row.map, signal);
  const written: Written = { ...rest, ...(files.length && { notes: notesIn(files), setup: setupOf(files) }), ...(row.kind === 'handover' && { told: oneEach(facts) }) };
  await db.query(`UPDATE documents SET status = 'done', content = $2::text::json, created_at = now() WHERE id = $1 AND status = 'waiting'`, [id, JSON.stringify(written)]);
}
