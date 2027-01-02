import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { report } from '../src/documents/report.ts';
import { loadExample, type Example } from '../src/example.ts';
import { db, startServer } from './server.ts';

const code = "const express = require('express');\nconst app = express();\napp.get('/notes', (req, res) => res.end('hi'));\n";
const written = { sections: [{ title: 'In short', sentences: [{ text: 'It shows notes.', sources: [1] }] }], sources: [{ statement: 'Notes are shown.', file: 'app.js', lines: [3, 3] as [number, number] }], facts: 1, offered: 1, left: 0 };
const small: Example = {
  name: 'notes', repo: 'someone/notes', commit: 'a'.repeat(40), skipped: [{ file: '.env', reason: 'may hold secrets' }], hidden: [],
  files: [
    { path: 'app.js', content: code, status: 'done', summary: 'Shows "notes", it\'s {small}.', tags: ['notes', 'a, b'], facts: [{ statement: 'Notes are shown.', lines: [3, 3], quote: "app.get('/notes'" }] },
    { path: 'app.test.js', content: '', status: 'left out', summary: null, tags: [], facts: [] },
  ],
  documents: [{ kind: 'summary', reader: 'plain', content: written }, { kind: 'handover', reader: 'developer', content: written }],
};

async function start(t: TestContext, options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'example-'));
  t.after(() => rm(dir, { recursive: true }));
  const file = path.join(dir, 'example.json.gz');
  await writeFile(file, gzipSync(JSON.stringify(small)));
  return startServer(t, undefined, { example: pathToFileURL(file), ...options });
}

test('the example opens with its facts and documents, without an AI', async (t) => {
  const { visitor, asked } = await start(t);
  const v = visitor();
  assert.equal((await v.post('/projects/example')).status, 401);
  await v.post('/auth/guest');
  const { status, body: { id } } = await v.post('/projects/example');
  assert.equal(status, 200);
  const { body: project } = await v.raw(`/api/projects/${id}`);
  assert.deepEqual([project.name, project.repo, project.commit, project.example, project.skipped], ['notes', 'someone/notes', small.commit, true, small.skipped]);
  assert.deepEqual(project.map.routes.map((r: any) => r.path), ['/notes']);
  const { body: [file, ...rest] } = await v.raw(`/api/projects/${id}/facts`);
  assert.deepEqual([file.summary, file.tags, rest], [small.files[0].summary, small.files[0].tags, []]);
  assert.deepEqual(file.facts.map(({ id: _, ...f }: any) => f), small.files[0].facts);
  const { body: documents } = await v.raw(`/api/projects/${id}/documents`);
  assert.deepEqual(documents.map((d: any) => [d.kind, d.reader, d.status, d.share]), [['summary', 'plain', 'done', null], ['handover', 'developer', 'done', null]]);
  assert.deepEqual(documents[0].content, written);
  assert.equal((await v.raw(`/api/projects/${id}/file?path=app.js`)).body.content, code);
  assert.deepEqual(asked, []);
});

test('everyone has one copy of their own, and can change or delete it', async (t) => {
  const { visitor } = await start(t);
  const [v, other] = [visitor(), visitor()];
  for (const who of [v, other]) await who.post('/auth/guest');
  const [a, b] = await Promise.all([v.post('/projects/example'), v.post('/projects/example')]);
  assert.equal(a.body.id, b.body.id);
  const { id } = a.body;
  const theirs = (await other.post('/projects/example')).body.id;
  assert.notEqual(theirs, id);
  assert.equal((await other.raw(`/api/projects/${id}`)).status, 404);

  const [{ id: document }] = (await v.raw(`/api/projects/${id}/documents`)).body;
  const edit = await v.raw(`/api/projects/${id}/documents/${document}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ edits: [['My own words.']] }) });
  assert.equal(edit.status, 204);
  assert.equal((await other.raw(`/api/projects/${theirs}/documents`)).body[0].edits, null);

  assert.equal((await v.raw(`/api/projects/${id}`, { method: 'DELETE' })).status, 204);
  const fresh = (await v.post('/projects/example')).body.id;
  assert.notEqual(fresh, id);
  assert.equal((await v.raw(`/api/projects/${fresh}/documents`)).body[0].edits, null);
  // The same project added by hand is not the example.
  await db.query('UPDATE projects SET example = false WHERE id = $1', [fresh]);
  assert.notEqual((await v.post('/projects/example')).body.id, fresh);
});

test('opening the example counts as adding a project', async (t) => {
  const { visitor } = await start(t, { addLimit: 1 });
  const v = visitor();
  await v.post('/auth/guest');
  assert.deepEqual([(await v.post('/projects/example')).status, (await v.post('/projects/example')).status], [200, 429]);
});

test('every quote and source in the real example is in its code', async () => {
  const example = await loadExample();
  assert.ok(example.files.length > 50 && example.documents.length === 8 && example.map.routes.length > 40);
  const lines = (file: string) => example.code.get(file)?.split('\n') ?? assert.fail(`No file ${file}`);
  const known = new Set<string>();
  for (const f of example.files) {
    for (const { statement, lines: [first, last], quote } of f.facts) {
      assert.ok(lines(f.path).slice(first - 1, last).join('\n').includes(quote.split('\n')[0].trim()), `${f.path}:${first} ${quote}`);
      known.add(`${f.path}:${first}-${last} ${statement}`);
    }
  }
  // Requests and tables come from the map, not from the AI.
  const inMap = ({ statement, file, lines: [first, last] }: { statement: string; file: string; lines: readonly number[] }) => {
    const here = (x: { file: string; lines: readonly number[] }) => x.file === file && x.lines[0] >= first && x.lines[1] <= last;
    const asked = [...statement.matchAll(/([A-Z]+) (\/[^\s,]*?)(?=\.?(,|$))/g)];
    if (asked.length) return asked.every(([, method, path]) => example.map.routes.some((r) => r.method === method && r.path === path && here(r)));
    const table = /^The program stores (\w+) in its database/.exec(statement)?.[1];
    return example.map.tables!.some((t) => t.name === table && here(t));
  };
  for (const d of example.documents) {
    assert.ok(d.content.sections.length > 0, d.kind);
    for (const s of d.content.sources) assert.ok(known.has(`${s.file}:${s.lines.join('-')} ${s.statement}`) || inMap(s), `${d.kind}: ${s.statement}`);
    for (const s of d.content.sections.flatMap((x) => x.sentences)) assert.ok(s.sources.length && s.sources.every((n) => d.content.sources[n - 1]), s.text);
    assert.ok(report({ ...example, answers: {} }, { ...d, about: '' }, d.content).sections.length > 0);
  }
});
