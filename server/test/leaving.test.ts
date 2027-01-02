import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { strToU8, zipSync } from 'fflate';
import { db, startServer } from './server.ts';

const small = zipSync({ 'a.ts': strToU8('export const a = 1;') }) as Uint8Array<ArrayBuffer>;
const password = 'correct horse';
const other = 'new horse battery';

async function start(t: TestContext) {
  const mails: { to: string; subject: string; text: string }[] = [];
  const server = await startServer(t, undefined, { appUrl: 'https://docs.example', mailer: { send: async (mail: typeof mails[0]) => { mails.push(mail); } } });
  /** The answer doesn't wait for the email, so the test does. */
  const arrived = async (n: number) => {
    for (let i = 0; i < 100 && mails.length < n; i++) await wait(20);
    assert.equal(mails.length, n);
    return /^https:\/\/docs\.example\/reset#([\w-]{43})$/m.exec(mails[n - 1].text)![1];
  };
  const member = async (email: string) => {
    const v = server.visitor();
    assert.equal((await v.post('/auth/signup', { email, password })).status, 201);
    return v;
  };
  return { ...server, mails, arrived, member };
}

test('a forgotten password can be replaced once, and logs out everyone else', async (t) => {
  const { visitor, member, mails, arrived } = await start(t);
  const old = await member('forgetful@example.com');
  const bystander = await member('bystander@example.com');
  const v = visitor();
  const unknown = await v.post('/auth/forgot', { email: 'nobody@example.com' });
  // The address in the link comes from the settings, whatever the request says.
  const known = await v.raw('/api/auth/forgot', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-host': 'evil.com' }, body: '{"email":" Forgetful@example.com "}' });
  assert.deepEqual([known.status, known.body], [202, {}]);
  assert.deepEqual([unknown.status, unknown.body], [known.status, known.body]);
  const token = await arrived(1);
  assert.equal(mails[0].to, 'forgetful@example.com');
  assert.ok(!JSON.stringify((await db.query('SELECT * FROM password_resets')).rows).includes(token));

  // Asking again and again sends three emails at most.
  for (let i = 0; i < 4; i++) await v.post('/auth/forgot', { email: 'forgetful@example.com' });
  await arrived(3);
  await wait(100);
  assert.equal(mails.length, 3);

  assert.equal((await v.post('/auth/reset', { token, password: 'short' })).status, 400);
  assert.equal((await v.post('/auth/reset', { token: 'made up', password: other })).status, 400);
  assert.equal((await v.post('/auth/reset', { password: other })).status, 400);
  // A guest who remembers their account keeps what they just added.
  await v.post('/auth/guest');
  const { id } = (await v.zip(small)).body;
  const done = await v.post('/auth/reset', { token, password: other });
  assert.deepEqual([done.status, done.body], [200, { name: 'forgetful@example.com', guest: false }]);
  assert.equal((await v.raw(`/api/projects/${id}`)).status, 200);
  assert.equal((await old.raw('/api/auth/me')).status, 401);
  assert.equal((await bystander.raw('/api/auth/me')).status, 200);
  const logIn = async (email: string, word: string) => (await visitor().post('/auth/login', { email, password: word })).status;
  assert.deepEqual([await logIn('forgetful@example.com', password), await logIn('forgetful@example.com', other), await logIn('bystander@example.com', password)], [401, 200, 200]);
  for (const mail of mails) {
    assert.equal((await v.post('/auth/reset', { token: mail.text.match(/#(\S+)/)![1], password: 'another password' })).status, 400);
  }
});

test('a link for a new password stops working after an hour, and GitHub accounts get none', async (t) => {
  const { visitor, member, arrived, user, mails } = await start(t);
  await member('slow@example.com');
  await user();
  const v = visitor();
  await v.post('/auth/forgot', { email: 'slow@example.com' });
  const token = await arrived(1);
  const { rows: [{ minutes }] } = await db.query<{ minutes: number }>('SELECT round(extract(epoch FROM expires_at - now()) / 60)::int AS minutes FROM password_resets');
  assert.equal(minutes, 60);
  await db.query("UPDATE password_resets SET expires_at = now() - interval '1 second'");
  const late = await v.post('/auth/reset', { token, password: other });
  assert.equal(late.status, 400);
  assert.match(late.body.error, /expired/);
  assert.equal(mails.length, 1);
});

test('deleting an account removes everything of that person, and nothing of others', async (t) => {
  const { visitor, member, arrived } = await start(t);
  const [v, keep] = [await member('leaving@example.com'), await member('staying@example.com')];
  const phone = visitor();
  await phone.post('/auth/login', { email: 'leaving@example.com', password });
  for (const who of [v, keep]) {
    const { id } = (await who.zip(small)).body;
    await db.query(`INSERT INTO facts (id, project_id, statement) VALUES (gen_random_uuid(), $1, 'x')`, [id]);
    await db.query(`INSERT INTO evidence SELECT fa.id, f.id, 1, 1, 'q' FROM facts fa JOIN snapshots s ON s.project_id = fa.project_id JOIN files f ON f.snapshot_id = s.id WHERE fa.project_id = $1`, [id]);
    await db.query(`INSERT INTO answers VALUES ($1, 'help', 'Ask Sam.')`, [id]);
    await db.query(`INSERT INTO documents (snapshot_id, kind, reader, status, content, share_token) SELECT id, 'summary', 'developer', 'done', '{"sections":[],"sources":[],"facts":0,"offered":0,"left":0}', $2 FROM snapshots WHERE project_id = $1`, [id, (who === v ? 'L' : 'S').repeat(43)]);
  }
  await v.post('/auth/forgot', { email: 'leaving@example.com' });
  const token = await arrived(1);
  assert.deepEqual((await v.raw('/api/auth/account')).body, { password: true, projects: 1 });
  const { rows: [{ id }] } = await db.query<{ id: string }>("SELECT id FROM users WHERE email = 'leaving@example.com'");

  for (const [body, status] of [[{}, 400], [{ proof: 'wrong password' }, 403], [{ proof: 'leaving@example.com' }, 403]] as const) {
    assert.equal((await v.post('/auth/delete-account', body)).status, status);
  }
  assert.equal((await visitor().post('/auth/delete-account', { proof: password })).status, 401);
  assert.equal((await v.raw('/api/projects')).body.length, 1);
  // Every table, found in the database itself so that a new one can't be forgotten.
  const { rows: tables } = await db.query<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_name NOT IN ('migrations', 'ai_calls')");
  const sizes = async () => Object.fromEntries(await Promise.all(tables.map(async ({ name }) => [name, (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${name}`)).rows[0].n])));
  const before = await sizes();
  const gone = await v.post('/auth/delete-account', { proof: password });
  assert.equal(gone.status, 204);
  assert.equal(v.cookies.size, 0);
  const after = await sizes();
  assert.deepEqual(Object.fromEntries(Object.keys(before).map((k) => [k, before[k] - after[k]])), {
    users: 1, sessions: 2, password_resets: 1, projects: 1, snapshots: 1, files: 1, facts: 1, evidence: 1, answers: 1, documents: 1,
  });
  assert.equal((await db.query('SELECT 1 FROM users WHERE id = $1', [id])).rows.length, 0);
  assert.equal((await phone.raw('/api/auth/me')).status, 401);
  assert.equal((await phone.post('/auth/reset', { token, password: other })).status, 400);
  assert.equal((await visitor().raw(`/api/shared/${'L'.repeat(43)}`)).status, 404);
  assert.equal((await visitor().raw(`/api/shared/${'S'.repeat(43)}`)).status, 200);
  assert.equal((await visitor().post('/auth/login', { email: 'leaving@example.com', password })).status, 401);
  assert.equal((await keep.raw('/api/projects')).body.length, 1);
  // The address is free again, and the new account starts empty.
  assert.deepEqual((await (await member('leaving@example.com')).raw('/api/projects')).body, []);
});

test('someone who uses GitHub types their name to delete their account', async (t) => {
  const { visitor } = await start(t);
  const v = visitor();
  await v.signIn(7171, 'Octo-Cat');
  assert.deepEqual((await v.raw('/api/auth/account')).body, { password: false, projects: 0 });
  assert.equal((await v.post('/auth/delete-account', { proof: 'someone' })).status, 403);
  assert.equal((await v.post('/auth/delete-account', { proof: ' octo-cat ' })).status, 204);
  assert.equal((await db.query('SELECT 1 FROM users WHERE github_id = 7171')).rows.length, 0);
});
