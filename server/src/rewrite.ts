import { z } from 'zod';
import type { Ai } from './ai.ts';
import type { Db } from './db.ts';
import { textsOf, type Edits } from './documents/edits.ts';
import { canRedo, type Redo } from './documents/redo.ts';
import type { Written } from './documents/readers.ts';
import type { CodeMap } from './map/types.ts';
import { ask, between, counted, DATA } from './reader.ts';
import { ABSTRACT, bestFor, choose, FOLDER, folderOf, HELPING, INSIDE, KEPT, layoutOf, LIMITS, MAX_CHOICE, numbered, PLUMBING, REQUESTS, savedFacts, shortParts, toolsFor, TUNING, usable, type Kept, type KnownFact, type Order } from './writer.ts';

/** What one section is made from. */
interface Part {
  title: string;
  about: string;
  /** All facts that could be in it. */
  from: KnownFact[];
  /** If a fact fits well, when the person didn't ask for something else. */
  fits: (f: KnownFact) => boolean;
  best?: RegExp;
  most: number;
}

/** Says what happens for someone, which fits the start of a text better than how something is calculated. */
const PEOPLE = /\b(users?|people|person)\b/i;

const isRequest = (f: KnownFact) => f.statement.startsWith(REQUESTS);

/** Words that say nothing about the subject. */
const FILLER = new Set('about also anything code describe does every everything explain from have into less more mention other others part people please program project section should some tell text than that their them then there these they thing things this what when where which with without work works would write your'.split(' '));

const Fits = z.object({ shows: z.string(), proven: z.boolean() });
const FITS = `Someone wants to read about one subject of a computer program. You see what they wrote after "Wanted", and one fact about the program.
First write in shows, in a few words, what the fact is about. Then set proven to true if the fact tells something about the wanted subject, also if it uses other words for it. Set it to false if it's about something else, or only shares a general word like page, file or user.
${DATA}`;

/**
 * The facts with a word from what the person asked for, and those with all of the words. The others may be about
 * something else: "sharing documents" also finds every fact about documents. Endings don't count, so "passwords" finds "password".
 */
export function matching(facts: KnownFact[], about: string): { found: KnownFact[]; sure: Set<KnownFact> } {
  const words = (about.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => w.length > 3 || !/^(the|and|how|who|why|are|for|its|can|has|was|not|you|all|any|use|out)$/.test(w)).filter((w) => !FILLER.has(w));
  const starts = words.map((w) => (w.length > 5 ? w.replace(/(ing|ed|es|s|e|y|ies)$/, '') : w.replace(/s$/, '')));
  // A short start is in too many other words, like "sign" in "signal".
  const same = (word: string, start: string) => word.startsWith(start) && (start.length > 4 || /^(s|d|es|ed|ing)?$/.test(word.slice(start.length)));
  const scored = facts.map((fact) => {
    const own = `${fact.statement} ${fact.file}`.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u);
    return { fact, hits: starts.filter((s) => own.some((w) => same(w, s))).length };
  }).filter((x) => x.hits);
  return { found: scored.map((x) => x.fact), sure: new Set(scored.filter((x) => x.hits === starts.length).map((x) => x.fact)) };
}

/**
 * Writes one section again, with the same checks as the first time. The AI answers the same question always in the same way,
 * so it gets other facts: those about what the person asked for, or else the ones the document doesn't have yet.
 * Without a sentence that passes, there is no result, because an empty section is worse than the old one.
 */
export async function rewriteSection(ai: Ai['ask'], order: Order, written: Written, index: number, about: string, facts: KnownFact[], map: CodeMap, signal: AbortSignal): Promise<Written | undefined> {
  const { outline, style } = layoutOf(order);
  const known = usable(facts, map, style);
  const key = (f: KnownFact) => JSON.stringify([f.statement, f.file, f.lines]);
  const byKey = new Map(known.map((f) => [key(f), f]));
  const sources = written.sources.map((s) => byKey.get(key(s)) ?? s);
  const sections = written.sections.map((s) => ({ ...s, sentences: s.sentences.map((x) => ({ text: x.text, facts: x.sources.map((n) => sources[n - 1]) })) }));
  const old = sections[index];
  if (!old || !canRedo(old)) return undefined;

  // What people can do comes from the map and stays. In a short text, some of it makes room for the new sentences.
  const first = old.sentences.filter((s) => s.facts.some(isRequest)).slice(0, outline ? undefined : Math.min(3, style.most - 2));
  const others = known.filter((f) => !isRequest(f));
  const part = ((): Part | undefined => {
    if (!outline) {
      const parts = shortParts(style, order.kind);
      const n = parts.findIndex(([title]) => title === old.title);
      if (n < 0) return undefined;
      const simple = !n || style.plain || style.nameless;
      return { title: old.title, about: parts[n][1], from: others, fits: (f) => !PLUMBING.test(f.statement) && !HELPING.test(f.file) && !(simple && TUNING.test(f.statement)), best: n ? bestFor(old.title) : PEOPLE, most: style.most - first.length };
    }
    if (old.part === 'folder') return { title: 'This folder', about: FOLDER, from: others.filter((f) => folderOf(f.file) === old.title), fits: () => true, most: outline.perFolder };
    if (old.part === 'abstract') {
      // Still only from what the document says, so the abstract can't promise anything that isn't in it.
      const told = new Set(sections.flatMap((s) => (s === old ? [] : s.sentences.flatMap((x) => x.facts))));
      return { title: old.title, about: ABSTRACT, from: [...told].filter((f) => !isRequest(f)), fits: (f) => ![PLUMBING, INSIDE, TUNING].some((n) => n.test(f.statement)), most: 4 };
    }
    const topic = outline.topics.find((t) => t.part === old.part);
    return topic && { ...topic, best: topic.best ?? (topic.lead ? PEOPLE : topic.part === 'data' ? KEPT : LIMITS), from: others, fits: (f) => !topic.not.some((n) => n.test(f.statement)) && !(topic.lead && (HELPING.test(f.file) || TUNING.test(f.statement))) };
  })();
  if (!part) return undefined;

  const { plan, retell, rejected } = toolsFor(ai, style, order.about ? `The reader: ${order.about}\n\n` : '', map, signal);
  const pick = (from: KnownFact[], least: number, more = '', wanted?: string) => {
    const offered = choose(from, map);
    return offered.length ? plan([[part.title, part.about + more]], outline ? offered : offered.slice(0, MAX_CHOICE), least, part.most, wanted) : [[]];
  };
  let chosen: KnownFact[];
  if (about) {
    const { found, sure } = matching(part.from, about);
    // When no word fits, the facts may use other words for it, so the AI looks through all of them. Unless one surely fits, it can also say that there is nothing.
    [chosen] = await pick(sure.size >= 3 ? [...sure] : found.length ? found : part.from, sure.size ? 1 : 0, '. This time, the reader wants to know about what comes after "Wanted". Choose only facts about that, and none if there are no such facts', about);
    // A small model seldom chooses none, but it can tell if one fact fits when it sees only that one.
    for (const f of chosen.filter((x) => !sure.has(x))) {
      const { proven } = await ask(ai, { purpose: 'check', instructions: FITS, text: between(`Wanted: ${about}\n\nFact: ${f.statement}`), schema: Fits }, signal);
      if (!proven) chosen = chosen.filter((x) => x !== f);
    }
  } else {
    const own = new Set(old.sentences.flatMap((s) => s.facts));
    const elsewhere = new Set(sections.flatMap((s) => (s === old || old.part === 'abstract' ? [] : s.sentences.flatMap((x) => x.facts))));
    const fits = part.from.filter((f) => part.fits(f) && !elsewhere.has(f));
    const fresh = fits.filter((f) => !own.has(f));
    const good = part.best ? fresh.filter((f) => part.best!.test(f.statement)) : [];
    [chosen] = await pick(good.length >= 3 ? good : fresh.length >= 3 ? fresh : fits, 3);
  }

  const sentences: Kept[] = [];
  // File by file in a folder, like the first time.
  for (const same of old.part === 'folder' ? Map.groupBy(chosen, (f) => f.file).values() : [chosen]) sentences.push(...await retell(part.about, same, old.part === 'folder' ? 3 : undefined));
  const before = new Set(old.sentences.map((s) => s.text));
  if (sentences.every((s) => before.has(s.text))) return undefined;
  return { ...written, ...numbered(sections.map((s) => (s === old ? { ...s, sentences: [...first, ...sentences] } : s))), left: written.left + rejected.length };
}

/** Writes the section that is waiting, and saves it with the text from before. Doing it twice changes nothing. */
export async function rewriteSavedSection(db: Db, ai: Ai, id: string, redoId: string, signal: AbortSignal): Promise<void> {
  const mine = `status = 'done' AND redo->>'id' = $2 AND redo->>'status' = 'waiting'`;
  const { rows: [row] } = await db.query<Order & { snapshotId: string; projectId: string; map: CodeMap; content: Written; edits: Edits | null; redo: Redo }>(
    `SELECT d.kind, d.reader, d.about, d.content, d.edits, d.redo, d.snapshot_id AS "snapshotId", s.project_id AS "projectId", s.map
     FROM (SELECT * FROM documents WHERE id = $1 AND ${mine}) d JOIN snapshots s ON s.id = d.snapshot_id`, [id, redoId]);
  if (!row) return; // Already written, or the whole document is being written again.
  const { redo } = row;
  const content = await rewriteSection(counted(db, ai, row.projectId), row, row.content, redo.section, redo.about, await savedFacts(db, row.snapshotId), row.map, signal);
  if (!content) {
    await endRedo(db, id, redoId, 'nothing');
    return;
  }
  // The person's changes in other sections stay.
  const edits = row.edits && row.edits.map((s, i) => (i === redo.section ? textsOf(content)[i] : s));
  const same = JSON.stringify(edits) === JSON.stringify(textsOf(content));
  await db.query(`UPDATE documents SET before = json_build_object('content', content, 'edits', edits), content = $3::text::json, edits = $4::text::json, redo = $5::text::json WHERE id = $1 AND ${mine}`,
    [id, redoId, JSON.stringify(content), edits && !same ? JSON.stringify(edits) : null, JSON.stringify({ ...redo, status: 'done' } satisfies Redo)]);
}

/** The old text stays. */
export async function endRedo(db: Db, id: string, redoId: string, status: 'nothing' | 'failed'): Promise<void> {
  await db.query(`UPDATE documents SET redo = (redo::jsonb || jsonb_build_object('status', $3::text))::json WHERE id = $1 AND redo->>'id' = $2 AND redo->>'status' = 'waiting'`, [id, redoId, status]);
}
