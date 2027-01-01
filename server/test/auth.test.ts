import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { db, startServer } from './server.ts';

/** The problem the web page is told about, if any. */
const where = (res: { headers: Headers }) => /^http:\/\/localhost:3001\/(?:login\?signin=(\w+))?$/.exec(res.headers.get('location')!)![1];

test('signs in with GitHub and out again', async (t) => {
  const { visitor, exchanges } = await startServer(t);
  const v = visitor();
  assert.equal((await v.raw('/api/auth/me')).status, 401);

  const start = await v.raw('/api/auth/github');
  const to = new URL(start.headers.get('location')!);
  const sent = Object.fromEntries(to.searchParams);
  assert.equal(to.origin + to.pathname, 'https://github.com/login/oauth/authorize');
  assert.deepEqual([sent.client_id, sent.redirect_uri, sent.code_challenge_method], ['app-id', 'http://localhost:3001/api/auth/github/callback', 'S256']);
  assert.match(start.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax/);

  const back = await v.signIn(77, 'maya');
  assert.equal(back.headers.get('location'), 'http://localhost:3001/');
  assert.deepEqual((await v.raw('/api/auth/me')).body, { name: 'maya', guest: false });
  const { body, user } = exchanges[0];
  assert.deepEqual([body.client_secret, body.code, body.redirect_uri], ['app-secret', 'abc', sent.redirect_uri]);
  assert.equal(new Headers(user!.headers).get('authorization'), 'Bearer ghu_token');

  const old = v.cookies.get('docs_session')!;
  assert.equal((await v.raw('/api/auth/logout', { method: 'POST' })).status, 204);
  v.cookies.set('docs_session', old);
  assert.equal((await v.raw('/api/auth/me')).status, 401);
});

test('the proof sent to GitHub matches the one it was promised', async (t) => {
  const { visitor, exchanges } = await startServer(t);
  const v = visitor();
  const to = new URL((await v.raw('/api/auth/github')).headers.get('location')!);
  await v.raw(`/api/auth/github/callback?code=abc&state=${to.searchParams.get('state')}`);
  assert.equal(createHash('sha256').update(exchanges[0].body.code_verifier).digest('base64url'), to.searchParams.get('code_challenge'));
});

test('the same person keeps one account, even after renaming it on GitHub', async (t) => {
  const { visitor } = await startServer(t);
  await visitor().signIn(88, 'before');
  const v = visitor();
  await v.signIn(88, 'after');
  assert.deepEqual((await v.raw('/api/auth/me')).body, { name: 'after', guest: false });
  assert.equal((await db.query('SELECT 1 FROM users WHERE github_id = 88')).rows.length, 1);
});

test('refuses a sign-in this browser did not start, or used twice', async (t) => {
  const { visitor, exchanges } = await startServer(t);
  const [attacker, victim] = [visitor(), visitor()];
  const state = new URL((await attacker.raw('/api/auth/github')).headers.get('location')!).searchParams.get('state');
  const url = `/api/auth/github/callback?code=abc&state=${state}`;
  assert.equal(where(await victim.raw(url)), 'expired');
  await victim.raw('/api/auth/github');
  assert.equal(where(await victim.raw(url)), 'expired');
  assert.equal(where(await victim.raw('/api/auth/github/callback?code=abc')), 'expired');
  assert.equal(exchanges.length, 0);
  assert.equal(where(await attacker.raw(url)), undefined);
  assert.equal(where(await attacker.raw(url)), 'expired');
});

test('cancelled on GitHub, or GitHub says no', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { visitor, github } = await startServer(t);
  const v = visitor();
  const state = new URL((await v.raw('/api/auth/github')).headers.get('location')!).searchParams.get('state');
  const cancelled = await v.raw(`/api/auth/github/callback?error=access_denied&state=${state}`);
  assert.equal(where(cancelled), 'cancelled');
  github.refuse = true;
  assert.equal(where(await v.signIn(5)), 'failed');
  github.refuse = false;
  assert.equal(where(await v.signIn('5; DROP' as any)), 'failed');
  assert.equal((await v.raw('/api/auth/me')).status, 401);
});

test('sessions end, and only their hash is saved', async (t) => {
  const { user } = await startServer(t);
  const v = await user();
  const token = v.cookies.get('docs_session')!;
  const hash = createHash('sha256').update(token).digest('hex');
  assert.equal((await db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [hash])).rows.length, 1);
  assert.equal((await db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [token])).rows.length, 0);
  await db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [hash]);
  assert.equal((await v.raw('/api/auth/me')).status, 401);
});

test('online, cookies need https; without GitHub set up, it says so; tries are limited', async (t) => {
  const online = await startServer(t, undefined, { production: true, appUrl: 'https://docs.example.com' });
  const start = await online.visitor().raw('/api/auth/github');
  assert.match(start.headers.getSetCookie()[0], /Secure/);
  assert.match(start.headers.get('location')!, /docs\.example\.com/);
  const off = await startServer(t, undefined, { github: undefined, authLimit: 2 });
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push(where(await off.visitor().raw('/api/auth/github')));
  assert.deepEqual(statuses, ['off', 'off', 'busy']);
});
