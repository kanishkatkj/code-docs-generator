import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kind, Reader, Written } from '../src/documents/readers.ts';
import { mapCode } from '../src/map/index.ts';
import { matching, rewriteSection } from '../src/rewrite.ts';
import { writeDocument, type KnownFact } from '../src/writer.ts';
import { madeUpAi } from './made-up-ai.ts';

const end = '(req, res) => res.end());\n';
const map = mapCode(new Map([
  ['src/app.ts', `import express from 'express';\nconst app = express();\napp.get('/notes', ${end}app.post('/notes', ${end}`],
  ['src/data/save.ts', 'export const save = () => 1;'],
]));
const fact = (statement: string, file = 'src/data/save.ts'): KnownFact => ({ statement, file, lines: [1, 1] });
const letters = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'last', 'extra', 'spare', 'other'];
const FACTS = [...['list', 'page', 'row', 'menu'].flatMap((x) => letters.map((l) => fact(`The ${l} ${x} keeps its order.`))), fact('Passwords are stored as a hash.'), fact('A passwordless login is refused.', 'src/app.ts')];
const signal = new AbortController().signal;
const texts = (w: Written) => w.sections.map((s) => s.sentences.map((x) => x.text));

async function start(kind: Kind, reader: Reader = 'developer') {
  const order = { kind, reader };
  const { rejected: _, ...written } = await writeDocument(madeUpAi(() => 0).ai.ask, order, FACTS, map, signal);
  const again = (section: number, about = '', from: Written = written, made = madeUpAi(() => 0)) => rewriteSection(made.ai.ask, order, from, section, about, FACTS, map, signal);
  return { written, again };
}
/** Every sentence still leads to the fact it repeats. */
const proven = (w: Written) => w.sections.every((s) => s.sentences.every((x) => x.sources.length && x.sources.every((n) => w.sources[n - 1] && (x.text.startsWith('People can') || x.text.includes(w.sources[n - 1].statement)))));

test('one section gets other facts, and everything else stays', async () => {
  const { written, again } = await start('report');
  const n = written.sections.findIndex((s) => s.title === 'How it works');
  const now = (await again(n))!;
  assert.ok(now);
  assert.deepEqual(texts(now).filter((_, i) => i !== n), texts(written).filter((_, i) => i !== n));
  assert.ok(now.sections[n].sentences.length);
  const before = texts(written).flat();
  assert.ok(texts(now)[n].every((s) => !before.includes(s)), texts(now)[n].join('\n'));
  assert.ok(proven(written) && proven(now));
  assert.deepEqual(now.sections.map((s) => s.title), written.sections.map((s) => s.title));
});

test('a section can be about something the person names, and what people can do stays', async () => {
  const { written, again } = await start('summary', 'plain');
  assert.match(texts(written)[0][0], /^People can/);
  const made = madeUpAi(() => 0);
  const now = (await again(0, 'How are passwords kept?', written, made))!;
  assert.deepEqual([texts(now)[0][0], texts(now)[0].at(-1)], [texts(written)[0][0], 'Passwords are stored as a hash.']);
  assert.match(made.prompts[0].text, /Wanted: How are passwords kept\?/);
  assert.ok(!made.prompts[0].text.includes('keeps its order'));
  // The request is only for choosing facts, so it can't end up in a sentence as if it were one.
  assert.ok(made.prompts.slice(1).filter((p) => p.purpose === 'write').every((p) => !p.text.includes('How are passwords kept')));
});

test('without a fact about it, or a sentence that passes, the old text stays', async () => {
  const { written, again } = await start('report');
  const none = madeUpAi(() => 0, undefined, () => ({ part1: [] }));
  assert.equal(await again(1, 'Quantum physics', written, none), undefined);
  // The AI sees all facts here, because they could use other words for it.
  assert.ok(none.prompts.length === 1 && none.prompts[0].text.includes('keeps its order'));
  assert.equal(await again(1, '', written, madeUpAi(() => 0, () => ({ shows: 'Nothing.', proven: false }))), undefined);
  assert.equal(await again(99), undefined);
  // A fact that only shares one of the words has to fit as well.
  const picky = madeUpAi(() => 0, (text) => ({ shows: 'Order.', proven: !text.startsWith('===') || !text.includes('Wanted: ') }));
  assert.equal(await again(1, 'the order of payments', written, picky), undefined);
  assert.match(picky.prompts.at(-1)!.text, /Wanted: the order of payments\n\nFact: /);
});

test('every part of every document can be written again, except the list of features', async () => {
  for (const kind of ['summary', 'report', 'paper', 'readme', 'architecture', 'handover'] as const) {
    const { written, again } = await start(kind);
    for (const [n, s] of written.sections.entries()) {
      // A name that is in the facts of this part, so there is something to find.
      const now = await again(n, 'passwords');
      if (s.part === 'features') assert.equal(now, undefined);
      else if (now) assert.ok(proven(now) && texts(now)[n].some((x) => /password/i.test(x)), `${kind}: ${s.title}`);
      else assert.ok(s.part === 'abstract' || s.sentences.some((x) => /password/i.test(x.text)), `${kind}: ${s.title}`);
    }
  }
});

test('an abstract only tells what the rest of the paper says', async () => {
  const { written, again } = await start('paper');
  assert.equal(written.sections[0].part, 'abstract');
  const told = new Set(written.sections.slice(1).flatMap((s) => s.sentences.flatMap((x) => x.sources.map((n) => written.sources[n - 1].statement))));
  for (const about of ['', 'lists']) {
    const now = await again(0, about);
    if (now) assert.ok(now.sections[0].sentences.every((x) => x.sources.every((n) => told.has(now.sources[n - 1].statement))));
  }
});

test('a folder is only told from its own files', async () => {
  const { written, again } = await start('paper');
  const n = written.sections.findIndex((s) => s.part === 'folder');
  assert.ok(n > 0);
  const now = await again(n, 'passwords');
  assert.ok(now?.sections[n].sentences.every((x) => x.sources.every((i) => now.sources[i - 1].file === 'src/data/save.ts')));
});

test('finds facts by the words of a request', () => {
  const list = [fact('A password is hashed.'), fact('Notes expire.'), fact('Saves the row.', 'src/stickyNotes.ts')];
  const found = (about: string) => matching(list, about).found.map((f) => list.indexOf(f));
  assert.deepEqual(found('Tell me more about the passwords'), [0]);
  assert.deepEqual(found('hashing'), [0]);
  assert.deepEqual(matching([fact('It waits for a signal.'), fact('People sign in.')], 'sign in').found.length, 1);
  assert.deepEqual(found('sticky note'), [1, 2]);
  assert.deepEqual(found('how does the program work?'), []);
  assert.deepEqual(found(''), []);
  assert.deepEqual(['password', 'password colors', 'sharing with others'].map((a) => matching(list, a).sure.size > 0), [true, false, false]);
});
