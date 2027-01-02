import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { db, startServer } from './server.ts';

const FILES = { 'src/app.js': "const express = require('express');\nconst app = express();\napp.get('/notes', (req, res) => res.end(process.env.NOTES_KEY));\n" };
const content = {
  sections: [{ title: 'In short', sentences: [{ text: 'It keeps notes.', sources: [1] }, { text: 'It has a hidden flaw.', sources: [2] }] }],
  sources: [{ statement: 'Notes are kept.', file: 'src/app.js', lines: [3, 3] }, { statement: 'A flaw.', file: 'src/app.js', lines: [1, 1] }],
  facts: 2, offered: 2, left: 0,
};

async function document(t: TestContext, { kind = 'summary', options = {}, guest = false } = {}) {
  const server = await startServer(t, undefined, options);
  const v = guest ? server.visitor() : await server.user();
  if (guest) await v.post('/auth/guest');
  const { body } = await v.zip(zipSync({ 'src/app.js': strToU8(FILES['src/app.js']) }) as Uint8Array<ArrayBuffer>);
  const { rows: [d] } = await db.query<{ id: string }>(
    `INSERT INTO documents (snapshot_id, kind, reader, about, status, content) SELECT id, $2, 'developer', '', 'done', $3::text::json FROM snapshots WHERE project_id = $1 RETURNING id`, [body.id, kind, JSON.stringify(content)]);
  const project = `/api/projects/${body.id}`;
  const url = `${project}/documents/${d.id}`;
  const put = (path: string, data: unknown) => v.raw(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
  return { server, v, id: d.id, project, url, put, stranger: server.visitor(), share: async () => (await v.raw(`${url}/share`, { method: 'POST' })).body.share as string };
}

test('someone without an account can read a shared document, and nothing else', async (t) => {
  const d = await document(t);
  assert.equal((await d.v.raw(`${d.project}/documents`)).body[0].share, null);
  const token = await d.share();
  assert.match(token, /^[\w-]{43}$/);
  assert.equal(await d.share(), token);
  assert.equal((await d.v.raw(`${d.project}/documents`)).body[0].share, token);

  const res = await d.stranger.raw(`/api/shared/${token}`);
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body), ['name', 'document']);
  assert.equal(res.body.name, 'my shop-summary-developer');
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.ok(JSON.stringify(res.body).includes('It keeps notes.'));
  assert.ok(!JSON.stringify(res.body).includes('NOTES_KEY'));
  // The link opens one document, not the project.
  for (const path of [d.project, `${d.project}/documents`, `${d.project}/file?path=src/app.js`]) assert.equal((await d.stranger.raw(path)).status, 401);
});

test('a visitor sees changes, but not what was taken out or answered elsewhere', async (t) => {
  const d = await document(t);
  const token = await d.share();
  assert.equal((await d.put(d.url, { edits: [['It keeps notes.', 'My own words.']] })).status, 204);
  assert.equal((await d.put(`${d.project}/answers`, { answers: { help: 'Ask Sam.' } })).status, 200);
  const text = JSON.stringify((await d.stranger.raw(`/api/shared/${token}`)).body);
  assert.ok(text.includes('My own words.') && text.includes('not checked against the code'));
  assert.ok(!text.includes('flaw') && !text.includes('Ask Sam'));
  // A handover guide shows the answers, so its visitors see them.
  const { rows: [guide] } = await db.query<{ id: string }>(`INSERT INTO documents (snapshot_id, kind, reader, about, status, content) SELECT snapshot_id, 'handover', reader, about, status, content FROM documents WHERE id = $1 RETURNING id`, [d.id]);
  const { body: { share } } = await d.v.raw(`${d.project}/documents/${guide.id}/share`, { method: 'POST' });
  assert.ok(JSON.stringify((await d.stranger.raw(`/api/shared/${share}`)).body).includes('Ask Sam.'));
});

test('a link stops working when it is switched off, and a new one is different', async (t) => {
  const d = await document(t);
  const token = await d.share();
  const other = await d.server.user();
  for (const method of ['POST', 'DELETE']) {
    assert.equal((await other.raw(`${d.url}/share`, { method })).status, 404);
    assert.equal((await d.stranger.raw(`${d.url}/share`, { method })).status, 401);
  }
  assert.equal((await d.stranger.raw(`/api/shared/${token}`)).status, 200);
  assert.equal((await d.v.raw(`${d.url}/share`, { method: 'DELETE' })).status, 204);
  assert.equal((await d.stranger.raw(`/api/shared/${token}`)).status, 404);
  const next = await d.share();
  assert.notEqual(next, token);
  assert.equal((await d.stranger.raw(`/api/shared/${token}`)).status, 404);
  assert.equal((await d.v.raw(d.project, { method: 'DELETE' })).status, 204);
  for (const t of [next, 'null', 'x'.repeat(43), '%00', d.id]) assert.equal((await d.stranger.raw(`/api/shared/${t}`)).status, 404);
});

test('a link waits while its document is written again, and ends with a guest', async (t) => {
  const d = await document(t, { guest: true });
  const token = await d.share();
  await db.query(`UPDATE documents SET status = 'waiting', content = NULL WHERE id = $1`, [d.id]);
  assert.equal((await d.stranger.raw(`/api/shared/${token}`)).status, 409);
  await db.query(`UPDATE documents SET status = 'done', content = $2::text::json WHERE id = $1`, [d.id, JSON.stringify(content)]);
  assert.equal((await d.stranger.raw(`/api/shared/${token}`)).status, 200);
  await db.query(`UPDATE users SET guest_until = now() - interval '1 minute' WHERE id = (SELECT p.user_id FROM projects p JOIN snapshots s ON s.project_id = p.id JOIN documents d ON d.snapshot_id = s.id WHERE d.id = $1)`, [d.id]);
  assert.equal((await d.stranger.raw(`/api/shared/${token}`)).status, 404);
});

test('one address can only ask for so many documents', async (t) => {
  const d = await document(t, { options: { sharedLimit: 2 } });
  const token = await d.share();
  const codes = [];
  for (let i = 0; i < 3; i++) codes.push((await d.stranger.raw(`/api/shared/${token}`)).status);
  assert.deepEqual(codes, [200, 200, 429]);
});
