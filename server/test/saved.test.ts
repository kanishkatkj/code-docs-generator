import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { db, startServer } from './server.ts';

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))) as Uint8Array<ArrayBuffer>;
const small = zip({ 'a.ts': 'export const a = 1;' });
const count = async (table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

test('keeps projects, lists the newest first, and deletes everything', async (t) => {
  const v = await (await startServer(t)).user();
  assert.deepEqual((await v.raw('/api/projects')).body, []);
  const before = [await count('snapshots'), await count('files')];
  const first = (await v.zip(small, 'first.zip')).body;
  await v.zip(small, 'second.zip');
  const list = (await v.raw('/api/projects')).body;
  assert.deepEqual(list.map((p: any) => p.name), ['second', 'first']);
  assert.equal(list[0].map, undefined);
  assert.deepEqual((await v.raw(`/api/projects/${first.id}`)).body, first);
  for (const p of list) assert.equal((await v.raw(`/api/projects/${p.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await v.raw(`/api/projects/${first.id}`)).status, 404);
  assert.deepEqual([await count('snapshots'), await count('files')], before);
});

test("nobody can see or delete someone else's project", async (t) => {
  const { user, visitor } = await startServer(t);
  const [owner, other] = [await user(), await user()];
  const { id } = (await owner.zip(small)).body;
  for (const [who, status] of [[other, 404], [visitor(), 401]] as const) {
    assert.equal((await who.raw(`/api/projects/${id}`)).status, status);
    assert.equal((await who.raw(`/api/projects/${id}/file?path=a.ts`)).status, status);
    assert.equal((await who.raw(`/api/projects/${id}`, { method: 'DELETE' })).status, status);
  }
  assert.deepEqual((await other.raw('/api/projects')).body, []);
  assert.equal((await owner.raw(`/api/projects/${id}`)).status, 200);
  assert.equal((await owner.raw('/api/projects/not-an-id')).status, 404);
});

test('needs a sign-in to add projects, and blocks other websites', async (t) => {
  const { user, visitor, asked } = await startServer(t);
  assert.equal((await visitor().zip(small)).status, 401);
  assert.equal((await visitor().link('github.com/me/shop')).status, 401);
  assert.deepEqual(asked, []);
  const v = await user();
  const { id } = (await v.zip(small)).body;
  for (const origin of ['https://evil.com', 'null']) assert.equal((await v.raw(`/api/projects/${id}`, { method: 'DELETE', headers: { origin } })).status, 403);
  assert.equal((await v.raw(`/api/projects/${id}`)).status, 200);
});

test("shows a file's code", async (t) => {
  const v = await (await startServer(t)).user();
  const { id } = (await v.zip(small)).body;
  assert.deepEqual((await v.raw(`/api/projects/${id}/file?path=a.ts`)).body, { content: 'export const a = 1;' });
  for (const query of ['', '?path=b.ts', '?path=../a.ts', '?path=%00', '?path=a.ts&path=b.ts']) assert.equal((await v.raw(`/api/projects/${id}/file${query}`)).status, 404);
});

test('never saves keys', async (t) => {
  const v = await (await startServer(t)).user();
  const key = `ghp_${'aB3dE6gH'.repeat(5).slice(0, 36)}`;
  const { status, body } = await v.zip(zip({ '.env': `KEY=${key}`, 'src/a.ts': `// hi\nexport const token = '${key}';`, 'api.js': `const app = require('express')(); app.get('/${key}', f);` }));
  assert.equal(status, 201);
  assert.deepEqual(body.hidden, [{ file: 'src/a.ts', line: 2 }, { file: 'api.js', line: 1 }]);
  assert.deepEqual(body.skipped, [{ file: '.env', reason: 'may hold secrets' }]);
  const { rows } = await db.query(`SELECT f.path, f.content, s.map::text FROM files f JOIN snapshots s ON s.id = f.snapshot_id WHERE s.project_id = $1`, [body.id]);
  assert.equal(rows.length, 2);
  assert.ok(!JSON.stringify([rows, body]).includes(key));
});

test('saves unusual characters as they are', async (t) => {
  const v = await (await startServer(t)).user();
  const text = `const app = require('express')(); app.get('/é\\0\\ud800', f); // "quotes" {a,b} \\ 日本語 🎉 NULL`;
  const { status, body } = await v.zip(zip({ "it's {a}.js": text }), 'naïve "app".zip');
  assert.equal(status, 201);
  assert.equal(body.map.routes[0].path.slice(0, 3), '/é\0');
  const { rows } = await db.query('SELECT f.path, f.content FROM files f JOIN snapshots s ON s.id = f.snapshot_id WHERE s.project_id = $1', [body.id]);
  assert.deepEqual(rows, [{ path: "it's {a}.js", content: text }]);
});

test('a limit on projects, even when several arrive together', async (t) => {
  const v = await (await startServer(t, undefined, { atOnce: 10, addLimit: 100 })).user();
  const { id } = (await v.zip(small)).body;
  await db.query(`INSERT INTO projects (user_id, name, origin) SELECT user_id, 'more', 'zip' FROM projects, generate_series(1, 18) WHERE id = $1`, [id]);
  const statuses = (await Promise.all([1, 2, 3, 4].map(() => v.zip(small)))).map((r) => r.status);
  assert.deepEqual(statuses.sort(), [201, 409, 409, 409]);
});

test('a limit on adding projects per hour, for each person', async (t) => {
  const { user } = await startServer(t, undefined, { addLimit: 1 });
  const [a, b] = [await user(), await user()];
  assert.deepEqual([(await a.zip(small)).status, (await a.zip(small)).status, (await b.zip(small)).status], [201, 429, 201]);
});
