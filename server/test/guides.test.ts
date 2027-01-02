import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../src/documents/markdown.ts';
import type { Kind, Written } from '../src/documents/readers.ts';
import { report } from '../src/documents/report.ts';
import { services, setupOf } from '../src/documents/setup.ts';
import { mapCode } from '../src/map/index.ts';
import { oneEach, writeDocument, type KnownFact } from '../src/writer.ts';
import { madeUpAi } from './made-up-ai.ts';

const PACKAGE = `{
  "name": "notes",
  "description": "Keeps notes",
  "license": "MIT",
  "engines": { "node": ">=20" },
  "dev": "not a script",
  "scripts": {
    "start": "node dist/app.js",
    "build": "tsc",
    "test": "node --test",
    "bad; rm -rf /": "echo"
  },
  "dependencies": { "express": "5", "pg": "8", "@types/pg": "8" }
}
`;
const files = new Map([
  ['package.json', PACKAGE],
  ['src/app.ts', "import express from 'express';\nimport pg from 'pg';\nimport { save } from './data/save.ts';\nimport { check } from './data/check.ts';\nconst app = express();\nfunction add(req, res) { save(check()); }\napp.post('/notes', check, add);\napp.get('/notes', (req, res) => res.end());\n"],
  ['src/data/save.ts', `import { check } from './check.ts';\nexport function save() { check(); return process.env.DATABASE_PASSWORD + process.env.TOKEN_DAYS; }\n${'// more\n'.repeat(20)}`],
  ['src/data/check.ts', `export function check() {}\n${'// more\n'.repeat(160)}`],
  ['test/save.test.ts', "import { save } from '../src/data/save.ts';\nsave();\n"],
  ['sql/001.sql', 'CREATE TABLE notes (id int, name text);'],
  ['sql/002.sql', 'CREATE TABLE tags (id int);'],
]);
const map = mapCode(files);
const list = [...files].map(([path, content]) => ({ path, content }));
const fact = (statement: string, file: string): KnownFact => ({ statement, file, lines: [1, 2] });
const FACTS = [
  fact('Notes are short.', 'src/app.ts'), fact('Notes are rejected if they are empty.', 'src/app.ts'),
  fact('Notes must have a name.', 'src/data/save.ts'), fact('Notes are saved in the database.', 'src/data/save.ts'),
  fact('Names are checked.', 'src/data/check.ts'), fact('Names have no more than 50 letters.', 'src/data/check.ts'),
  ...['app', 'data/save', 'data/check'].flatMap((f) => [1, 2, 3].map((n) => fact(`Part ${n} of ${f} keeps the order of names.`, `src/${f}.ts`))),
];

async function make(kind: Kind, { own = map, all = list, repo = 'me/notes' as string | null } = {}) {
  const { ai } = madeUpAi(() => 0, undefined, (text, _signal, instructions = '') => {
    const facts = [...text.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1]);
    if (instructions.startsWith('You rewrite')) return { sentence: 'People can use the program to add notes.' };
    if (instructions.startsWith('You plan')) return { part1: facts.map((_, i) => i + 1).slice(0, 5) };
    return { sentences: facts.map((f, i) => ({ facts: [i + 1], sentence: f.replace(/^In \S+: /, '') })) };
  });
  const written: Written = { ...await writeDocument(ai.ask, { kind, reader: 'developer' }, FACTS, own, new AbortController().signal), setup: setupOf(all), notes: [], told: oneEach(FACTS) };
  const doc = report({ name: 'notes', repo, commit: 'a'.repeat(40), map: own }, { kind, reader: 'developer' }, written);
  return { written, doc, text: toMarkdown(doc), titles: doc.sections.map((s) => s.title) };
}

test('the setup only has what package.json says, with the right lines', () => {
  const setup = setupOf(list)!;
  assert.deepEqual(setup.scripts.map((s) => [s.name, s.lines[0]]), [['start', 8], ['build', 9], ['test', 10]]);
  assert.equal(setup.node, '>=20');
  assert.deepEqual(setup.dependencies, ['@types/pg', 'express', 'pg']);
  assert.equal(setupOf([{ path: 'web/package.json', content: '{"name":"web"}' }, { path: 'package.json', content: '{"license":"MIT"}' }])!.file, 'package.json');
  for (const content of ['', 'nonsense', '[]', 'null']) assert.equal(setupOf([{ path: 'package.json', content }]), undefined);
  assert.deepEqual(setupOf([{ path: 'package.json', content: '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"},"engines":[],"dependencies":"x"}' }]), { file: 'package.json', scripts: [], dependencies: [] });
});

test('services come from packages that the program itself uses', () => {
  assert.deepEqual(services(map), [{ name: 'PostgreSQL', package: 'pg', files: ['src/app.ts'] }]);
  assert.deepEqual(services(mapCode(new Map([['test/a.test.ts', "import pg from 'pg';\n"]]))), []);
});

test('a README has the real commands in order, and builds first when it starts built files', async () => {
  const { text } = await make('readme');
  assert.ok(text.includes('```\ngit clone https://github.com/me/notes.git\ncd notes\nnpm install\nnpm run build\nnpm start\n```'), text);
  assert.match(text, /Node\.js 20 or newer/);
  assert.match(text, /- See and add notes\./);
  assert.match(text, /## About\n\nKeeps notes\.\n/);
  assert.ok(!text.includes('rm -rf'));
  assert.ok(!(await make('readme', { repo: null })).text.includes('git clone'));
});

test('the saved README has no source numbers, and links to the files next to it', async () => {
  const { text, titles } = await make('readme');
  assert.ok(titles.includes('Where this comes from'));
  assert.ok(!text.includes('Where this comes from') && !text.includes('\\[1\\]') && !text.includes('/blob/'));
  assert.ok(text.includes('[`src/app.ts:7`](src/app.ts#L7)'));
  assert.match((await make('architecture')).text, /\/blob\/a{40}\/src\/app\.ts/);
});

test('a feature loses an ending that only speaks about requests, and points at nothing', async () => {
  const login = mapCode(new Map([['src/app.ts', "import express from 'express';\nconst app = express();\napp.post('/login', (req, res) => res.end());\n"]]));
  const features = async (sentence: string) => {
    const { ai } = madeUpAi(() => 0, undefined, (_text, _signal, instructions = '') => (instructions.startsWith('You rewrite') ? { sentence } : instructions.startsWith('You plan') ? { part1: [1, 2] } : { sentences: [{ facts: [1], sentence }, { facts: [1], sentence }] }));
    const { sections } = await writeDocument(ai.ask, { kind: 'readme', reader: 'developer' }, [], login, new AbortController().signal);
    return sections.flatMap((s) => s.sentences.map((x) => x.text));
  };
  assert.deepEqual(await features('People can add notes by sending POST requests to specific endpoints.'), ['People can add notes.']);
  assert.deepEqual(await features('People can add notes with a name.'), ['People can add notes with a name.']);
  assert.deepEqual(await features('The program accepts these types of requests.'), []);
});

test('a sentence has to add a fact, and routes that only exist sometimes are not promised', async () => {
  const { ai } = madeUpAi(() => 0, undefined, (_text, _signal, instructions = '') => (instructions.startsWith('You plan') ? { part1: [1, 2], part2: [1, 2], part3: [1, 2] } : { sentences: [{ facts: [1], sentence: 'Names stay.' }, { facts: [2], sentence: 'Lists stay.' }, { facts: [1, 2], sentence: 'Both again.' }] }));
  const own = mapCode(new Map([['src/app.ts', "import express from 'express';\nconst app = express();\nif (process.env.DEV) app.get('/docs', (req, res) => res.end());\n"]]));
  assert.equal(own.routes[0].conditional, true);
  const { sections } = await writeDocument(ai.ask, { kind: 'report', reader: 'other', about: 'Me' }, [fact('A name is kept.', 'src/app.ts'), fact('A list is kept.', 'src/app.ts')], own, new AbortController().signal);
  assert.deepEqual(sections[0].sentences.map((s) => s.text), ['Names stay.', 'Lists stay.']);
  assert.ok(!JSON.stringify(sections).includes('/docs') && !JSON.stringify(sections).includes('Both again'));
});

test('a README without a package.json says that the steps are not known', async () => {
  const { text } = await make('readme', { all: list.filter((f) => f.path !== 'package.json') });
  assert.match(text, /steps to run this project aren't known/);
  assert.ok(!text.includes('npm install'));
});

test('a program without requests gets a text instead of a list of features', async () => {
  const { written } = await make('readme', { own: mapCode(new Map([['src/data/save.ts', 'export function save() {}\n']])) });
  assert.deepEqual(written.sections.map((s) => s.part), ['introduction']);
});

test('an architecture overview says what each folder uses', async () => {
  const { text, titles } = await make('architecture');
  assert.ok(titles.includes('What each part does') && titles.includes('Services outside of the program') && titles.includes('Data'));
  assert.match(text, /### src\n[\s\S]+?It uses `src\/data`\./);
  assert.match(text, /answers 2 kinds of requests/);
});

test('a handover guide asks what the code can not answer, and never guesses it', async () => {
  const { doc, text } = await make('handover');
  const questions = doc.sections.find((s) => s.title === 'Questions for the author')!.blocks[1];
  assert.ok(questions.kind === 'table' && questions.rows.every((r) => r[1][0] === 'Not answered yet'));
  assert.match(text, /PostgreSQL, and how can someone get access\?/);
  assert.match(text, /real values of `DATABASE_PASSWORD` kept/);
});

test('a handover guide says what to read first and how to add things, with examples from the code', async () => {
  const { text } = await make('handover');
  const section = (title: string) => text.split(`## ${title}\n`)[1].split('\n## ')[0];
  assert.match(section('What to read first'), /src\/app\.ts[\s\S]+src\/data\/check\.ts/);
  assert.match(section('What to read first'), /Notes are short\./);
  // The one that passes through a check is the better example.
  assert.match(section('Common tasks'), /`POST \/notes` as an example/);
  assert.match(section('Common tasks'), /The last one in order is \[`sql\/002\.sql`\]/);
  assert.match(section('Where to be careful'), /check\.ts.+\| No \|/);
  assert.match(section('Rules to know before changing something'), /rejected if they are empty/);
  assert.ok(!section('Rules to know before changing something').includes('Notes are saved'));
});
