import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { removeOldGuests } from '../src/auth.ts';
import { terminalMailer } from '../src/mail.ts';
import { db, startServer } from './server.ts';

const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))) as Uint8Array<ArrayBuffer>;
const small = zip({ 'a.ts': 'export const a = 1;' });
const password = 'correct horse';
const count = async (table: string, where = 'true', ...params: unknown[]) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, params)).rows[0].n;

test('creates an account, logs out and in again', async (t) => {
  const { visitor } = await startServer(t);
  const v = visitor();
  const made = await v.post('/auth/signup', { email: ' Maya@Example.com ', password });
  assert.deepEqual([made.status, made.body], [201, { name: 'maya@example.com', guest: false }]);
  assert.match(made.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax/);
  const { id } = (await v.zip(small)).body;
  await v.raw('/api/auth/logout', { method: 'POST' });
  assert.equal((await v.raw('/api/projects')).status, 401);

  const again = visitor();
  assert.deepEqual((await again.post('/auth/login', { email: 'MAYA@example.com', password })).body, { name: 'maya@example.com', guest: false });
  assert.deepEqual((await again.raw('/api/projects')).body.map((p: any) => p.id), [id]);
  const { rows: [saved] } = await db.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE email = 'maya@example.com'");
  assert.ok(!saved.password_hash.includes(password));
});

test('refuses wrong passwords, unknown and used emails, and bad input', async (t) => {
  const { visitor } = await startServer(t);
  await visitor().post('/auth/signup', { email: 'sam@example.com', password });
  const v = visitor();
  for (const email of ['sam@example.com', 'nobody@example.com']) {
    const { status, body } = await v.post('/auth/login', { email, password: 'wrong password' });
    assert.deepEqual([status, body], [401, { error: 'Wrong email or password.' }]);
  }
  assert.equal((await v.post('/auth/signup', { email: 'SAM@example.com', password: 'another one' })).status, 409);
  const bad: [unknown, RegExp][] = [
    [{}, /Enter your email/], [{ email: 'sam', password }, /valid email/], [{ email: 'a@b.co' }, /Enter a password/],
    [{ email: 'a@b.co', password: 'short' }, /at least 8/], [{ email: ['a@b.co'], password }, /email/], [[], /email/],
  ];
  for (const [body, message] of bad) {
    for (const path of ['/auth/signup', '/auth/login']) {
      const res = await v.post(path, body);
      assert.equal(res.status, 400);
      assert.match(res.body.error, message);
    }
  }
  assert.equal(v.cookies.size, 0);
});

test("a GitHub name that looks like an email doesn't open that email's account", async (t) => {
  const { visitor } = await startServer(t);
  const owner = visitor();
  await owner.post('/auth/signup', { email: 'kim@example.com', password });
  await owner.zip(small);
  const other = visitor();
  await other.signIn(4242, 'kim@example.com');
  assert.deepEqual((await other.raw('/api/projects')).body, []);
});

test('a guest can add projects, and only sees their own', async (t) => {
  const { visitor } = await startServer(t);
  const [v, other] = [visitor(), visitor()];
  assert.deepEqual((await v.post('/auth/guest')).body, { name: 'Guest', guest: true });
  const cookie = v.cookies.get('docs_session');
  await v.post('/auth/guest');
  assert.equal(v.cookies.get('docs_session'), cookie);
  const { id } = (await v.zip(small)).body;
  await other.post('/auth/guest');
  assert.equal((await other.raw(`/api/projects/${id}`)).status, 404);
  assert.equal((await v.raw(`/api/projects/${id}`)).status, 200);
});

test("a guest's projects move to the account they make or log in to, and to no other", async (t) => {
  const { visitor } = await startServer(t);
  const ways = [
    (v: ReturnType<typeof visitor>) => v.post('/auth/signup', { email: 'lee@example.com', password }),
    (v: ReturnType<typeof visitor>) => v.post('/auth/login', { email: 'lee@example.com', password }),
    (v: ReturnType<typeof visitor>) => v.signIn(5151),
  ];
  for (const signIn of ways) {
    const v = visitor();
    await v.post('/auth/guest');
    const old = v.cookies.get('docs_session')!;
    const { id } = (await v.zip(small)).body;
    await signIn(v);
    assert.equal((await v.raw('/api/auth/me')).body.guest, false);
    assert.equal((await v.raw(`/api/projects/${id}`)).status, 200);
    v.cookies.set('docs_session', old);
    assert.equal((await v.raw('/api/auth/me')).status, 401);
  }
  // Someone with an account who logs in to another one keeps them apart.
  const v = visitor();
  await v.signIn(6161);
  const { id } = (await v.zip(small)).body;
  await v.post('/auth/login', { email: 'lee@example.com', password });
  assert.equal((await v.raw(`/api/projects/${id}`)).status, 404);
  await v.signIn(6161);
  assert.equal((await v.raw(`/api/projects/${id}`)).status, 200);
});

test('guests are deleted after a day or when they leave, and nobody else is', async (t) => {
  const { visitor, user } = await startServer(t);
  const keep = await user();
  const { id } = (await keep.zip(small)).body;
  const [late, today, leaving] = [visitor(), visitor(), visitor()];
  for (const v of [late, today, leaving]) {
    await v.post('/auth/guest');
    (v as any).id = (await v.zip(small)).body.id;
  }
  await db.query("UPDATE users SET guest_until = now() - interval '1 second' WHERE id = (SELECT user_id FROM projects WHERE id = $1)", [(late as any).id]);
  await removeOldGuests(db);
  await leaving.raw('/api/auth/logout', { method: 'POST' });
  for (const v of [late, leaving]) assert.equal(await count('projects', 'id = $1', (v as any).id), 0);
  assert.equal((await late.raw('/api/auth/me')).status, 401);
  assert.equal((await today.raw(`/api/projects/${(today as any).id}`)).status, 200);
  await keep.raw('/api/auth/logout', { method: 'POST' });
  assert.equal(await count('projects', 'id = $1', id), 1);
});

test('tries are limited, and new guests share the limit for adding projects', async (t) => {
  const { visitor } = await startServer(t, undefined, { authLimit: 2, addLimit: 1 });
  const tries = [];
  for (let i = 0; i < 3; i++) tries.push((await visitor().post('/auth/login', { email: 'x@example.com', password })).status);
  assert.deepEqual(tries, [401, 401, 429]);
  const added = [];
  for (let i = 0; i < 2; i++) {
    const v = visitor();
    await v.post('/auth/guest');
    added.push((await v.zip(small)).status);
  }
  assert.deepEqual(added, [201, 429]);
  assert.equal((await visitor().post('/auth/guest')).status, 429);
});

test('says if GitHub can be used, and blocks sign-ins from other websites', async (t) => {
  const on = await startServer(t);
  const off = await startServer(t, undefined, { github: undefined, mailer: terminalMailer });
  assert.deepEqual((await on.visitor().raw('/api/auth/options')).body, { github: true, reset: 'off' });
  assert.deepEqual((await off.visitor().raw('/api/auth/options')).body, { github: false, reset: 'terminal' });
  assert.equal((await on.visitor().post('/auth/forgot', { email: 'a@example.com' })).status, 503);
  assert.equal((await on.visitor().raw('/api/auth/guest', { method: 'POST', headers: { origin: 'https://evil.com' } })).status, 403);
});

test('a folder keeps its name and its paths', async (t) => {
  const v = (await startServer(t)).visitor();
  await v.post('/auth/guest');
  // In a ZIP, an only folder with a package.json would be taken off.
  const { status, body } = await v.zip(zip({ 'app/package.json': '{}', 'app/a.ts': 'export const a = 1;', 'app/.env': '' }), 'Größe 店.zip', 'file', 'folder');
  assert.equal(status, 201);
  assert.deepEqual([body.name, body.origin], ['Größe 店', 'folder']);
  assert.equal((await v.raw(`/api/projects/${body.id}/file?path=app/a.ts`)).status, 200);
  assert.deepEqual(body.skipped, [{ file: 'app/.env', reason: 'may hold secrets' }]);
});
