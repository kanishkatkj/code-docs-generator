import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../src/documents/markdown.ts';
import type { Written } from '../src/documents/readers.ts';
import { report } from '../src/documents/report.ts';
import { exampleRoutes } from '../src/documents/request.ts';
import { mapCode } from '../src/map/index.ts';
import { notesIn } from '../src/notes.ts';
import { writeDocument, type KnownFact, type Order } from '../src/writer.ts';
import { madeUpAi } from './made-up-ai.ts';

const order: Order = { kind: 'paper', reader: 'developer' };
const files = new Map([
  ['src/app.ts', "import express from 'express';\nimport { save } from './data/save.ts';\nconst app = express();\nfunction add(req, res) { save(); }\napp.post('/items', add);\napp.get('/items', (req, res) => res.end());\n"],
  ['src/data/save.ts', "import { check } from './check.ts';\nexport function save() { check(); return process.env.PLACE; }\n"],
  ['src/data/check.ts', 'export function check() {}\n'],
  ['test/save.test.ts', "import { save } from '../src/data/save.ts';\nsave();\n"],
  ['a.sql', 'CREATE TABLE items (id int, name text);'],
]);
const map = mapCode(files);
const fact = (statement: string, file: string): KnownFact => ({ statement, file, lines: [1, 2] });
const FACTS = [
  ...Array.from({ length: 12 }, (_, i) => fact(`Items have rule ${i + 10}.`, 'src/app.ts')),
  ...Array.from({ length: 9 }, (_, i) => fact(`Names have limit ${i + 50}.`, 'src/data/save.ts')),
];
type Writer = (facts: string[]) => { facts: number[]; sentence: string }[];

/** Chooses the first facts, and writes one sentence for each. */
function run(facts = FACTS, write: Writer = (own) => own.map((f, i) => ({ facts: [i + 1], sentence: f.replace(/^In \S+: /, '') }))) {
  const { ai, prompts } = madeUpAi(() => 0, undefined, (text, _signal, instructions = '') => {
    const own = [...text.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1]);
    return instructions.startsWith('You plan') ? { part1: own.map((_, i) => i + 1).slice(0, 4) } : { sentences: write(own) };
  });
  return writeDocument(ai.ask, order, facts, map, new AbortController().signal).then((written) => ({ written, prompts }));
}

test('a paper goes from the whole to the folders, and no fact is told in two sections', async () => {
  const { written } = await run();
  assert.deepEqual(written.sections.map((s) => [s.part, s.title]), [['abstract', 'Abstract'], ['introduction', 'Introduction'], ['data', 'Data'], ['rules', 'Rules, limits and errors'], ['folder', 'src'], ['folder', 'src/data']]);
  const used = written.sections.filter((s) => s.part !== 'abstract').flatMap((s) => s.sentences.flatMap((x) => x.sources));
  assert.equal(new Set(used).size, used.length);
});

test('the abstract only has facts that the paper tells, and starts with what people can do', async () => {
  const { written } = await run();
  const [abstract, ...rest] = written.sections;
  const told = new Set(rest.flatMap((s) => s.sentences.flatMap((x) => x.sources)));
  assert.ok(abstract.sentences.every((s) => s.sources.every((n) => told.has(n))));
  assert.equal(abstract.sentences[0].text, 'People can see and add items.');
});

test('a sentence says where something happens', async () => {
  const text = async (sentence: string, facts = [1]) => (await run(FACTS.slice(0, 2), () => [{ facts, sentence }])).written.sections.flatMap((s) => s.sentences.map((x) => x.text));
  assert.ok((await text('The function saves it.')).includes('In `src/app.ts`, the function saves it.'));
  assert.ok((await text('The `save` function saves it.')).includes('The `save` function saves it.'));
  assert.ok((await text('If it is new, the function saves it.')).includes('In `src/app.ts`, if it is new, the function saves it.'));
  assert.ok((await text('SaveItem runs. The function saves it.')).includes('In `src/app.ts`, SaveItem runs. The function saves it.'));
  assert.ok((await text('It is saved in src/app.ts.')).includes('It is saved in `src/app.ts`.'));
});

test('settings and logging are not what a program is for', async () => {
  const { written } = await run([fact('The logger writes lines.', 'src/app.ts'), fact('The port comes from the configuration.', 'src/app.ts'), ...FACTS]);
  const of = (part: string) => JSON.stringify(written.sections.filter((s) => s.part === part));
  for (const part of ['abstract', 'introduction', 'data', 'rules']) assert.ok(!/logger|port/.test(of(part)), part);
  assert.ok(of('folder').includes('The logger writes lines.'));
});

test('figures and tables are numbered in order, and each is mentioned in the text before it', async () => {
  const { written } = await run();
  const doc = report({ name: 'shop', repo: 'me/shop', commit: 'abcdef1234', map }, order, written);
  const shown = doc.sections.flatMap((s) => s.blocks.flatMap((b, i) => ('label' in b && b.label ? [{ label: b.label, before: s.blocks[i - 1] }] : [])));
  for (const kind of ['Figure', 'Table']) {
    const own = shown.filter((x) => x.label.startsWith(kind));
    assert.ok(own.length > 2);
    assert.deepEqual(own.map((x) => x.label), own.map((_, i) => `${kind} ${i + 1}`));
  }
  for (const { label, before } of shown) assert.ok(before.kind === 'text' && JSON.stringify(before.text).includes(label), label);

  const titles = doc.sections.map((s) => s.title);
  assert.deepEqual(titles.filter((t) => /^\d/.test(t)).map((t) => parseInt(t)), titles.filter((t) => /^\d/.test(t)).map((_, i) => i + 1));
  const md = toMarkdown(doc);
  assert.ok(md.startsWith('# shop: technical paper\n'));
  assert.ok(md.includes('- [1. Introduction](#1-introduction)') && md.includes('\n## 1. Introduction\n'));
  assert.match(md, /\*\*Table 1\. The project in numbers\*\*/);
  assert.match(md, /### 4\.2 src\/data/);
});

test('the paper says what it does not know, and works without any sentence', () => {
  const nothing: Written = { sections: [], sources: [], facts: 0, offered: 0, left: 0 };
  const md = (code: Map<string, string>, written = nothing) => toMarkdown(report({ name: 'shop', map: mapCode(code) }, order, written));
  const empty = md(new Map([['a.ts', 'export const a = 1;']]));
  assert.match(empty, /No test files were found/);
  assert.match(empty, /What only the author knows/);
  assert.ok(!empty.includes('Abstract') && !empty.includes('Notes the author left'));
  assert.match(md(files), /1 of the 3 other files is used directly by a test/);
  assert.match(md(files, { ...nothing, notes: [{ text: 'TODO <b>later</b>', file: 'src/app.ts', lines: [3, 3] }] }), /TODO &lt;b\\>later/);
});

test('the paper names the files that no fact was found for, the longest first', async () => {
  const { written } = await run();
  assert.deepEqual(written.silent, ['src/data/check.ts']);
  assert.match(toMarkdown(report({ name: 'shop', map }, order, written)), /no checked fact[^]+- `src\/data\/check\.ts`/);
});

test('notes are only TODO and FIXME in comments', () => {
  const content = ['// TODO: add limits', 'const todo = "TODO later";', '/* FIXME broken */', ' * @todo small', 'run(); // TODO and this', '// a todo list', "const u = 'https://TODO.example';"].join('\n');
  assert.deepEqual(notesIn([{ path: 'a.ts', content }, { path: 'b.md', content }]).map((n) => [n.text, n.lines[0]]), [['TODO: add limits', 1], ['FIXME broken', 3], ['TODO and this', 5]]);
  assert.equal(notesIn([{ path: 'a.sql', content: '-- TODO index' }]).length, 1);
});

test('example requests come from different files where possible', () => {
  const route = (method: string, path: string) => `r.${method}('${path}', h);`;
  const file = (...routes: string[]) => `import { Router } from 'express';\nimport { one } from './one.ts';\nexport const r = Router();\nfunction h(req, res) { one(); }\n${routes.join('\n')}`;
  const two = mapCode(new Map([
    ['app.ts', "import express from 'express';\nimport { r as a } from './a.ts';\nimport { r as b } from './b.ts';\nconst app = express();\napp.use('/a', a);\napp.use('/b', b);"],
    ['one.ts', 'export function one() {}'], ['a.ts', file(route('get', '/x'), route('get', '/y'), route('post', '/z'))], ['b.ts', file(route('get', '/w'))],
  ]));
  assert.deepEqual(exampleRoutes(two, 3).map((r) => `${r.method} ${r.path}`), ['GET /a/x', 'GET /b/w', 'POST /a/z']);
  assert.equal(exampleRoutes(two, 1).length, 1);
});

test('the text about a folder is written file by file, and other sentences use one fact each', async () => {
  const facts = [...FACTS, fact('Files are checked twice.', 'src/data/check.ts'), fact('Files are checked slowly.', 'src/data/check.ts')];
  const { prompts } = await run(facts);
  const last = prompts.filter((p) => p.instructions.startsWith('You write') && p.instructions.includes('one folder'));
  assert.ok(last.length >= 2);
  for (const p of last) assert.equal(new Set([...p.text.matchAll(/^\d+\. In (\S+):/gm)].map((m) => m[1])).size, 1);
  await assert.rejects(run(FACTS, (own) => [{ facts: own.map((_, i) => i + 1).slice(0, 2), sentence: 'Both.' }]), /wrong shape/);
});
