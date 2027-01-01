import assert from 'node:assert/strict';
import { test } from 'node:test';
import { piecesOf } from '../src/pieces.ts';
import { readFile } from '../src/reader.ts';
import { map } from './helpers.ts';
import { madeUpAi } from './made-up-ai.ts';

const body = (name: string, lines: number) => [`// About ${name}`, `function ${name}() {`, ...Array.from({ length: lines }, (_, i) => `  doStep(${i});`), `  finish('${name}');`, '}', ''];
const names = ['one', 'two', 'three', 'four'];
const LONG = names.flatMap((n) => body(n, 40)).join('\n');

test('a long file is cut between its functions, and nothing gets lost', () => {
  const pieces = piecesOf('a.ts', LONG);
  assert.deepEqual(pieces.map((p) => p.text.split('\n')[0]), names.map((n) => `// About ${n}`));
  assert.equal(pieces.map((p) => p.text).join('\n'), LONG);
  for (const p of pieces) assert.equal(LONG.split('\n')[p.line - 1], p.text.split('\n')[0]);
});

test('short files stay whole, and a very long one does not become too many pieces', () => {
  assert.equal(piecesOf('a.ts', body('one', 60).join('\n')).length, 1);
  assert.ok(piecesOf('a.ts', Array.from({ length: 200 }, (_, i) => body(`f${i}`, 10).join('\n')).join('\n')).length <= 16);
});

test('one function that is too long is cut inside, and so is a class', () => {
  for (const code of [`function all() {\n${LONG}\n}`, `class All {\n${LONG.replaceAll('function ', '')}\n}`]) assert.ok(piecesOf('a.ts', code).length > 2);
  assert.ok(piecesOf('a.sql', Array.from({ length: 30 }, (_, i) => `CREATE TABLE t${i} (\n  id int,\n  name text\n);\n`).join('\n')).length > 1);
});

test('facts from a piece get the lines of the whole file, also when other pieces have the same code', async () => {
  const MAP = map({ 'a.ts': LONG });
  const ai = madeUpAi((text, _signal, instructions = '') => {
    if (!instructions.includes('one piece')) return { summary: 'Four functions.', tags: [] };
    const name = /finish\('(\w+)'\)/.exec(text)![1];
    return { facts: [{ statement: `${name} starts with step 0.`, quote: 'doStep(0);' }, { statement: `${name} finishes.`, quote: `finish('${name}');` }, { statement: 'x', quote: 'not there at all' }] };
  });
  const { summary, facts, rejected } = await readFile(ai.ai.ask, 'a.ts', LONG, MAP, new AbortController().signal);
  assert.equal(summary, 'Four functions.');
  assert.equal(facts.length, 8);
  const lines = LONG.split('\n');
  for (const f of facts) assert.ok(lines[f.lines[0] - 1].includes(f.quote), f.statement);
  assert.equal(new Set(facts.map((f) => f.lines[0])).size, 8);
  assert.ok(rejected.length >= 4);
});

test('an empty answer about real code is asked again, and very short code may have no facts', async () => {
  const code = body('one', 20).join('\n');
  const ai = madeUpAi((_text, _signal, instructions = '') => (instructions.includes('one piece')
    ? { facts: [1, 2, 3].map((n) => ({ statement: `It runs step ${n}.`, quote: `doStep(${n});` })) } : { summary: 'x', tags: [], facts: [] }));
  const { facts } = await readFile(ai.ai.ask, 'a.ts', code, map({ 'a.ts': code }), new AbortController().signal);
  assert.equal(facts.length, 3);
  const short = madeUpAi(() => ({ summary: 'x', tags: [], facts: [] }));
  await readFile(short.ai.ask, 'a.ts', 'run();', map({ 'a.ts': 'run();' }), new AbortController().signal);
  assert.equal(short.prompts.length, 1);
});
