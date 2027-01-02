import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../src/documents/markdown.ts';
import { report } from '../src/documents/report.ts';
import { mapCode } from '../src/map/index.ts';
import { writeDocument, type KnownFact, type Order } from '../src/writer.ts';
import { madeUpAi } from './made-up-ai.ts';

const CODE = `import express from 'express';
const app = express();
app.post('/login', (req, res) => res.end());
app.get('/items', (req, res) => res.end());
`;
const map = mapCode(new Map([['src/app.ts', CODE], ['src/save.ts', "import './app.ts';\nexport const save = () => 1;"]]));
/** Without requests, so the AI chooses from the first fact on. */
const quiet = mapCode(new Map([['src/app.ts', "import express from 'express';\nexport const app = express();"], ['src/save.ts', "import './app.ts';\nexport const save = () => 1;"]]));
const FACTS: KnownFact[] = [
  { statement: 'People can log in.', file: 'src/app.ts', lines: [3, 4] },
  { statement: 'Items are kept for 30 days.', file: 'src/save.ts', lines: [2, 2] },
  { statement: 'The file exports a save function.', file: 'src/save.ts', lines: [2, 2] },
  { statement: 'A name can have 80 letters.', file: 'src/save.ts', lines: [1, 2] },
];
type Draft = [facts: number[], sentence: string];

/** Chooses these facts for the first part, and writes these sentences. */
function run(order: Order, plan: object, sentences: Draft[], check?: (text: string) => unknown, facts = FACTS, simpler = 'It calls saveItem.') {
  let first = true;
  const { ai, prompts } = madeUpAi(() => 0, check, (_text, _signal, instructions = '') => {
    if (first) { first = false; return plan; }
    if (/^You rewrite/.test(instructions)) return { sentence: simpler };
    return { sentences: sentences.map(([f, sentence]) => ({ facts: f, sentence })) };
  });
  return writeDocument(ai.ask, order, facts, quiet, new AbortController().signal).then((result) => ({ ...result, prompts }));
}
const summary: Order = { kind: 'summary', reader: 'developer' };

test('a sentence leads to the facts it was made from, numbered in the order of the text', async () => {
  const d = await run(summary, { part1: [3, 1, 2] }, [[[1], 'Names have up to 80 letters.'], [[2, 3], 'People can log in, and items stay for 30 days.']]);
  assert.deepEqual(d.sections, [{ title: 'In short', sentences: [{ text: 'Names have up to 80 letters.', sources: [1] }, { text: 'People can log in, and items stay for 30 days.', sources: [2, 3] }] }]);
  assert.deepEqual(d.sources.map((s) => [s.file, s.lines]), [['src/save.ts', [1, 2]], ['src/app.ts', [3, 4]], ['src/save.ts', [2, 2]]]);
});

test('facts about how files are organized are not offered', async () => {
  const { prompts, facts } = await run(summary, { part1: [1, 2, 3] }, [[[1], 'Ok.']]);
  assert.match(prompts[0].text, /1\. People can log in\./);
  assert.ok(!prompts[0].text.includes('exports a save function'));
  assert.equal(facts, 3);
});

test('a text starts with what people can do, which needs no AI when it is clear from the requests', async () => {
  const own = (code: string) => mapCode(new Map([['src/app.ts', `import express from 'express';\nconst app = express();\n${code}`]]));
  const end = '(req, res) => res.end());\n';
  const clear = own(['notes', 'tags', 'lists'].map((x, i) => `app.get('/${x}', ${end}${i ? '' : `app.post('/notes', ${end}app.get('/health', ${end}`}`).join('') + `app.get('/notes/:id/files', ${end}app.delete('/notes/:id/files/:file', ${end}`);
  const silent = madeUpAi(() => 0);
  const d = await writeDocument(silent.ai.ask, { kind: 'summary', reader: 'plain' }, FACTS, clear, new AbortController().signal);
  assert.deepEqual(d.sections[0].sentences.map((s) => s.text), ['People can see and add notes.', 'People can see and delete files for notes.', 'People can see tags and lists.']);
  assert.equal(silent.prompts.length, 0);
  assert.ok(d.sources.every((s) => s.file === 'src/app.ts') && !JSON.stringify(d).includes('/health'));

  // Logging in follows no rule, so the AI says it, and it is checked like every sentence.
  const { ai, prompts } = madeUpAi(() => 0, undefined, (_t, _s, instructions = '') => (instructions.startsWith('You plan') ? { part1: [2] } : { sentences: [{ facts: [1], sentence: instructions.includes('one thing people can do') ? 'People can log in.' : 'Names are short.' }] }));
  const login = await writeDocument(ai.ask, summary, FACTS, own(`app.post('/login', ${end}`), new AbortController().signal);
  assert.deepEqual(login.sections[0].sentences.map((s) => s.text), ['People can log in.', 'Names are short.']);
  assert.equal(prompts.filter((p) => p.purpose === 'check').length, 2);
});

test('each sentence is checked with its own facts only, and left out when they do not prove it', async () => {
  const d = await run(summary, { part1: [2, 3, 1] }, [[[1], 'Items are kept forever.'], [[2], 'Names can have 80 letters.']], (text) => ({ shows: '', proven: !text.includes('forever') }));
  assert.deepEqual(d.sections[0].sentences.map((s) => s.text), ['Names can have 80 letters.']);
  assert.equal(d.left, 1);
  const checks = d.prompts.filter((p) => p.purpose === 'check');
  assert.ok(checks[0].text.includes('30 days') && !checks[0].text.includes('80 letters'));
});

test('sentences with technical words are left out for readers who do not know them', async () => {
  const bad = ['It calls saveItem.', 'It uses `save`.', 'Open /login first.', 'A function keeps items.', 'It runs on Express.', 'See app.ts for more.'];
  for (const sentence of bad) {
    assert.equal((await run({ kind: 'summary', reader: 'child' }, { part1: [1, 2, 3] }, [[[1], sentence]])).sections.length, 0, sentence);
    assert.equal((await run(summary, { part1: [1, 2, 3] }, [[[1], sentence]])).sections.length, 1, sentence);
  }
  assert.equal((await run({ kind: 'summary', reader: 'child' }, { part1: [1, 2, 3] }, [[[1], 'You can log in, like opening a door with a key.']])).sections.length, 1);
});

test('no fact is told twice, and a runaway sentence is dropped', async () => {
  const d = await run({ kind: 'report', reader: 'child' }, { part1: [1, 2, 3], part2: [3, 2, 1] }, [[[2], 'Items stay for 30 days.'], [[2], 'After 30 days, items go.'], [[1], 'x'.repeat(301)]]);
  assert.deepEqual(d.sections.map((s) => s.sentences.length), [1]);
  assert.equal(d.left, 2);
});

test('only real numbers of facts are accepted', async () => {
  await assert.rejects(run(summary, { part1: [1, 2, 9] }, []), /wrong shape/);
  await assert.rejects(run(summary, { part1: [1, 2, 3] }, [[[4], 'x']]), /wrong shape/);
});

test('writes nothing when nothing is known', async () => {
  const { ai, prompts } = madeUpAi(() => 0);
  const d = await writeDocument(ai.ask, summary, [], mapCode(new Map()), new AbortController().signal);
  assert.deepEqual([d.sections, prompts.length], [[], 0]);
});

test('a long list of facts is shortened, with some from every file, and the report says so', async () => {
  const many = ['a.ts', 'b.ts'].flatMap((file) => Array.from({ length: 300 }, (_, i): KnownFact => ({ statement: `${file} has rule number ${i}, which is a fairly long one to say.`, file, lines: [1, 1] })));
  const d = await run(summary, { part1: [1, 2, 3] }, [[[1], 'Ok.']], undefined, many);
  assert.ok(d.offered < d.facts && d.prompts[0].text.length < 25_000);
  assert.ok(d.prompts[0].text.includes('a.ts has rule') && d.prompts[0].text.includes('b.ts has rule'));
  assert.match(toMarkdown(report({ name: 'shop', map }, summary, d)), /could choose from \d+ of 600 facts/);
});

test('the words of the user about the reader are data, not instructions', async () => {
  const { prompts } = await run({ kind: 'summary', reader: 'other', about: 'my teacher' }, { part1: [1, 2, 3] }, [[[1], 'Ok.']]);
  assert.ok(prompts[0].text.includes('The reader: my teacher') && !prompts[0].instructions.includes('my teacher'));
});

test('a report has the tables and pictures that fit its reader', async () => {
  const two = mapCode(new Map([['server/app.ts', CODE], ['web/page.ts', "import '../server/app.ts';"]]));
  const written = { sections: [{ title: 'What it does', sentences: [{ text: 'You can use `save`', sources: [1] }, { text: 'It ends.', sources: [1] }] }], sources: [FACTS[1]], facts: 1, offered: 1, left: 2 };
  const titles = (reader: Order['reader'], kind: Order['kind'] = 'report') => report({ name: 'shop', map: two }, { kind, reader }, written).sections.map((s) => s.title);
  assert.deepEqual(titles('child'), ['What it does', 'A picture of its parts', 'Where this comes from']);
  assert.deepEqual(titles('older'), ['What it does', 'In numbers', 'A picture of its parts', 'Where this comes from']);
  assert.ok(titles('developer').includes('Routes') && !titles('recruiter').includes('Routes'));
  assert.deepEqual(titles('developer', 'summary'), ['What it does', 'Where this comes from']);

  const md = toMarkdown(report({ name: 'shop', repo: 'me/shop', commit: 'abcdef1234', map: two }, { kind: 'summary', reader: 'child' }, written));
  assert.ok(md.startsWith('# shop: summary for a child\n'));
  assert.ok(md.includes('You can use `save`. [\\[1\\]](https://github.com/me/shop/blob/abcdef1234/src/save.ts#L2) It ends.'));
  assert.ok(md.includes('2 sentences were left out'));
  assert.ok(toMarkdown(report({ name: 'shop', map: two }, { kind: 'summary', reader: 'other', about: '<img src=x>' }, written)).startsWith('# shop: summary for &lt;img src=x\\>'));
});

test('a sentence with technical words gets one more try, which is checked too', async () => {
  const child: Order = { kind: 'summary', reader: 'child' };
  const again = (proven: boolean) => run(child, { part1: [1, 2, 3] }, [[[1], 'People use POST /login.']], () => ({ shows: '', proven }), FACTS, 'People can log in.');
  assert.deepEqual((await again(true)).sections[0].sentences, [{ text: 'People can log in.', sources: [1] }]);
  assert.deepEqual((await again(false)).sections, []);
});

test('SQL files, build settings, reasons and, for some readers, the shape of the code are not offered', async () => {
  const withTable = mapCode(new Map([['a.sql', 'CREATE TABLE items (id int, name text); CREATE TABLE _ab (a int);']]));
  const facts = [{ statement: 'The items table is dropped.', file: 'a.sql' }, { statement: 'Tests run in node.', file: 'jest.config.ts' }, { statement: 'Options are set to ensure compatibility.', file: 'b.ts' }, { statement: 'The Item interface has a name.', file: 'b.ts' }, { statement: 'It uses save from b.ts.', file: 'c.ts' }, { statement: 'Run it to measure the speed.', file: 'server/eval/run.ts' }, { statement: 'The Item class has a name.', file: 'b.ts' }, { statement: 'Items stay.', file: 'b.ts' }].map((f): KnownFact => ({ ...f, lines: [1, 1] }));
  for (const [reader, known] of [['developer', 3], ['child', 2]] as const) {
    const { ai } = madeUpAi(() => 0, undefined, (text) => (/^Facts:\n[^\d]/m.test(text) ? { part1: [1, 2, 3].slice(0, known) } : { sentences: [{ facts: [1], sentence: 'Ok.' }] }));
    assert.equal((await writeDocument(ai.ask, { kind: 'summary', reader }, facts, withTable, new AbortController().signal)).facts, known);
  }
});

test('a number that is not in the facts is refused, whatever the AI says', async () => {
  const kept = async (sentence: string) => (await run(summary, { part1: [2, 3, 1] }, [[[1], sentence]])).sections.length === 1;
  for (const wrong of ['Items are kept for one month.', 'Items are kept for 31 days.', 'Items are kept for two weeks.']) assert.equal(await kept(wrong), false, wrong);
  for (const right of ['Items are kept for 30 days.', 'Each one is kept for 30 days.', 'Items are kept for some time.']) assert.equal(await kept(right), true, right);
});
