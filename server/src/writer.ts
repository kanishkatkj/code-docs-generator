import { z } from 'zod';
import type { Ai } from './ai.ts';
import type { Db } from './db.ts';
import type { Kind, Reader, Sentence, Written } from './documents/readers.ts';
import { fileRows } from './map/lists.ts';
import type { CodeMap } from './map/types.ts';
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

interface Style {
  how: string;
  /** Titles are fixed, because nothing could check a title made up by the AI. */
  sections: [title: string, about: string][];
  /** Sentences in each section, and in a summary. */
  most: number;
  /** Names from the code would only confuse this reader. */
  plain?: boolean;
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
    most: 5,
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

/** About 6,000 tokens, which leaves room for the instructions and the reply in a small model. */
const MAX_TEXT = 20_000;

const MAX_SENTENCE = 300;

/** Only the numbers in the list. The model can't even write another one. */
const oneOf = (count: number) => z.literal(Array.from({ length: count }, (_, i) => i + 1));
const draftOf = (count: number) => z.object({ sentences: z.array(z.object({ facts: z.array(oneOf(count)).min(1).max(20), sentence: text(5000) })).min(1).max(50) });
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

/**
 * Writes a summary or report from facts that were checked before. Each sentence names its facts and is
 * checked against only those. What doesn't pass is left out, so a text can be short, but not made up.
 */
export async function writeDocument(ai: Ai['ask'], order: Order, facts: KnownFact[], map: CodeMap, signal: AbortSignal): Promise<Written & { rejected: string[] }> {
  const style = STYLES[order.reader];
  const rejected: string[] = [];
  // SQL files tell how the tables changed over time. The map knows how they are now.
  const known = [...mapFacts(map), ...facts.filter((f) => !ORGANIZATION.test(f.statement) && !REASON.test(f.statement) && !BUILDING.test(f.file) && !(style.plain && SHAPE.test(f.statement)) && !(map.tables?.length && f.file.endsWith('.sql')))];
  const offered = choose(known, map);
  if (!offered.length) return { sections: [], sources: [], facts: 0, offered: 0, left: 0, rejected };
  const parts: Style['sections'] = order.kind === 'summary' ? [['In short', 'what the program is for, what people can do with it, and the one or two most important things about how it works']] : style.sections;
  const reader = order.about ? `The reader: ${order.about}\n\n` : '';
  const sections: Written['sections'] = [];
  const packages = new Set(Object.keys(map.packages).map((p) => p.replace(/^node:/, '').toLowerCase()));
  const technical = (s: string) => CODE_NAMES.test(s) || JARGON.test(s) || s.toLowerCase().split(/[^\w@/.-]+/).some((w) => packages.has(w.replace(/\.$/, '')));

  // Choosing and writing are separate steps, because a small model that has to do both just takes the first facts it sees.
  const byFile = Map.groupBy(offered.keys(), (i) => offered[i].file);
  const list = [...byFile].map(([file, own]) => `${file}\n${own.map((i) => `${i + 1}. ${offered[i].statement}`).join('\n')}`).join('\n\n');
  // Without a minimum, a small model likes to choose nothing.
  const Plan = z.object(Object.fromEntries(parts.map((_, i) => [`part${i + 1}`, z.array(oneOf(offered.length)).min(Math.min(order.kind === 'summary' ? 3 : 2, offered.length)).max(40)])));
  const plan: Record<string, number[]> = await ask(ai, { purpose: 'write', instructions: pick(style.how, parts, style.most), text: between(`${reader}Facts:\n${list}`), schema: Plan }, signal);

  // A fact is only told once, so the parts don't repeat each other.
  const taken = new Set<number>();
  for (const [n, [title, topic]] of parts.entries()) {
    const chosen = [...new Set(plan[`part${n + 1}`])].map((x) => x - 1).filter((i) => !taken.has(i)).slice(0, style.most);
    if (!chosen.length) continue;
    chosen.forEach((i) => taken.add(i));
    const own = chosen.map((i, k) => `${k + 1}. ${offered[i].statement}`).join('\n');
    const draft = await ask(ai, { purpose: 'write', instructions: write(style.how, topic), text: between(`${reader}Facts:\n${own}`), schema: draftOf(chosen.length) }, signal);
    const sentences: Sentence[] = [];
    for (const { sentence: first, facts: numbers } of draft.sentences.slice(0, style.most)) {
      const from = [...new Set(numbers)].map((x) => chosen[x - 1]);
      const proof = from.map((i) => `- ${offered[i].statement}`).join('\n');
      let sentence = first;
      // One more try, because the fact behind a sentence with technical words is often a good one.
      if (style.plain && first.length <= MAX_SENTENCE && technical(first)) {
        sentence = (await ask(ai, { purpose: 'write', instructions: simpler(style.how), text: between(`Sentence: ${first}\n\nFacts:\n${proof}`), schema: Simpler }, signal)).sentence;
      }
      const problem = sentence.length > MAX_SENTENCE ? 'too long' : style.plain && technical(sentence) ? 'too technical' : numbersIn(sentence).some((n) => !numbersIn(proof).includes(n)) ? 'another number' : sentences.filter((s) => String(s.sources) === String(from)).length >= (offered[from[0]].statement.startsWith(REQUESTS) ? 3 : 1) ? 'said twice' : undefined;
      if (problem) { rejected.push(`${sentence} (${problem})`); continue; }
      const question = between(`Sentence: ${sentence}\n\nFacts:\n${proof}`);
      const { proven } = await ask(ai, { purpose: 'check', instructions: CHECK, text: question, schema: Verdict }, signal);
      if (proven) sentences.push({ text: sentence, sources: from });
      else rejected.push(`${sentence} (not proven)`);
    }
    if (sentences.length) sections.push({ title, sentences });
  }

  // Sources are numbered in the order they appear in the text.
  const shown = [...new Set(sections.flatMap((s) => s.sentences.flatMap((x) => x.sources)))];
  return {
    sections: sections.map((s) => ({ ...s, sentences: s.sentences.map((x) => ({ ...x, sources: x.sources.map((i) => shown.indexOf(i) + 1).sort((a, b) => a - b) })) })),
    sources: shown.map((i) => offered[i]),
    facts: known.length, offered: offered.length, left: rejected.length, rejected,
  };
}

/** One of these holds several things people can do, so it can be told in several sentences. */
const REQUESTS = 'People can send the program these requests:';

/** What people can ask the program to do, and what it stores. The map knows this exactly, so no AI has to check it. */
function mapFacts(map: CodeMap): KnownFact[] {
  // Together for each subject, or a text would tell every address in a sentence of its own. In /articles/:id/comments, the subject is comments.
  const subject = (path: string) => /\/:[^/]+\/([^/:]+)/.exec(path)?.[1] ?? '';
  const routes = [...Map.groupBy(map.routes.filter((r) => r.method !== 'OPTIONS' && /\w/.test(r.path)), (r) => `${r.file}\n${subject(r.path)}`).values()].flatMap((all) => {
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

/** A reason or a promise. Code shows what happens, and hardly ever why. */
const REASON = /\b(ensur(e|es|ing)|compatibility|maintainab\w*|scalab\w*|performance|best practices?)\b/i;
/** Only matters to people who build or change the code. */
const BUILDING = /(^|\/)(bin|scripts)\/|\.(config|preset|setup)\.\w+$/;
/** Describes the shape of the code. Retold in plain words, it says nothing. */
const SHAPE = /\b(interface|class|constructor|types?|typed|instance|index|property|properties|module|router|object|typescript|javascript|fields?|pattern|endpoint)\b/i;

/** Says how the code is split up, and nothing about what it does. */
const ORGANIZATION = /\b(exports?|exported|imports?|imported|modular|default export|part of a larger)\b/i;

/** As many facts as fit, taken in turns from every file, so one long file can't push out the rest. The most used files come first. */
function choose(facts: KnownFact[], map: CodeMap): KnownFact[] {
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

/** Writes a document that is waiting, and saves it. Doing it twice changes nothing. */
export async function writeSavedDocument(db: Db, ai: Ai, id: string, signal: AbortSignal): Promise<void> {
  const { rows: [row] } = await db.query<Order & { snapshotId: string; projectId: string; map: CodeMap }>(
    `SELECT d.kind, d.reader, d.about, d.snapshot_id AS "snapshotId", s.project_id AS "projectId", s.map FROM documents d JOIN snapshots s ON s.id = d.snapshot_id WHERE d.id = $1 AND d.status = 'waiting'`, [id]);
  if (!row) return; // Already written, or deleted.
  const { rows: facts } = await db.query<KnownFact>(
    `SELECT a.statement, f.path AS file, json_build_array(e.line_start, e.line_end) AS lines FROM facts a JOIN evidence e ON e.fact_id = a.id JOIN files f ON f.id = e.file_id
     WHERE f.snapshot_id = $1 ORDER BY f.path, e.line_start, a.id`, [row.snapshotId]);
  const { rejected: _, ...written } = await writeDocument(counted(db, ai, row.projectId), row, facts, row.map, signal);
  await db.query(`UPDATE documents SET status = 'done', content = $2::text::json, created_at = now() WHERE id = $1 AND status = 'waiting'`, [id, JSON.stringify(written)]);
}
