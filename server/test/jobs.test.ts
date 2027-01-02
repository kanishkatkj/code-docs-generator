import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import type { Ai } from '../src/ai.ts';
import { startJobs } from '../src/jobs.ts';
import { readSavedFile } from '../src/reader.ts';
import { madeUpAi, reading, writing } from './made-up-ai.ts';
import { db, running, startServer } from './server.ts';

// One queue for all tests here. Each test sets how the AI behaves.
let current: Ai;
const jobs = await startJobs(db, { maxLength: 100_000, atOnce: 4, ask: (p, s) => current.ask(p, s) }, { retryDelay: 0 });
running.push(jobs);

const FILES = { 'src/save.ts': 'export const save = () => db.insert(user);', 'src/remove.ts': 'export const remove = () => db.delete(user);', 'src/save.test.ts': 'save();', 'tables.sql': 'CREATE TABLE users (id int);', 'readme.md': '# Hi' };
/** Quotes the whole first line of the code. */
const honest = (text: string) => reading(['It does this.', text.split('\n\n')[1].split('\n')[0]]);

async function project(t: TestContext, files: Record<string, string> = FILES) {
  const server = await startServer(t, undefined, { jobs });
  const v = await server.user();
  const { body } = await v.zip(zipSync(Object.fromEntries(Object.entries(files).map(([k, c]) => [k, strToU8(c)]))) as Uint8Array<ArrayBuffer>);
  const url = `/api/projects/${body.id}`;
  const progress = async () => (await v.raw(`${url}/progress`)).body;
  return {
    v, url, server, id: body.id as string, progress,
    read: () => v.raw(`${url}/read`, { method: 'POST' }),
    finished: () => until(async () => (await progress()).waiting === 0),
  };
}
async function until(ready: () => Promise<boolean> | boolean) {
  for (const end = Date.now() + 30_000; !(await ready());) {
    if (Date.now() > end) throw new Error('Waited too long');
    await new Promise((r) => setTimeout(r, 50));
  }
}
const calls = async (id: string) => (await db.query<{ purpose: string; model: string; input_tokens: number }>('SELECT purpose, model, input_tokens FROM ai_calls WHERE project_id = $1', [id])).rows;
const count = async (table: string) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

test('reads the files in the background and saves the facts with their lines', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  assert.deepEqual(await p.progress(), { available: true, new: 5, waiting: 0, done: 0, failed: 0, leftOut: 0 });
  assert.deepEqual((await p.v.raw(`${p.url}/facts`)).body, []);
  const started = await p.read();
  assert.deepEqual([started.status, started.body.leftOut], [202, 2]);
  await p.finished();
  assert.deepEqual(await p.progress(), { available: true, new: 0, waiting: 0, done: 3, failed: 0, leftOut: 2 });
  const { body } = await p.v.raw(`${p.url}/facts`);
  assert.deepEqual(body.map((f: any) => [f.file, f.summary, f.tags, f.facts.length]), [['src/remove.ts', 'A file.', ['code'], 1], ['src/save.ts', 'A file.', ['code'], 1], ['tables.sql', 'A file.', ['code'], 1]]);
  const { id, ...fact } = body[1].facts[0];
  assert.deepEqual(fact, { statement: 'It does this.', lines: [1, 1], quote: FILES['src/save.ts'] });
  const spent = await calls(p.id);
  assert.deepEqual([spent.length, spent.filter((c) => c.purpose === 'check').length], [6, 3]);
  assert.ok(spent.every((c) => c.model === 'made-up' && c.input_tokens > 0));
});

test('pressing the button twice reads nothing twice', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await Promise.all([p.read(), p.read(), p.read()]);
  await p.finished();
  await p.read();
  assert.deepEqual([(await calls(p.id)).length, (await p.progress()).waiting], [6, 0]);
});

test('tries again when the AI fails, and gives up in the end', async (t) => {
  t.mock.method(console, 'error', () => {});
  let tries = 0;
  current = madeUpAi((text) => {
    if (text.includes('remove.ts')) throw new Error('The AI is down');
    if (text.includes('save.ts') && ++tries < 3) return 'not what was asked for';
    return honest(text);
  }).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  const { done, failed } = await p.progress();
  assert.deepEqual([tries, done, failed], [3, 2, 1]);

  current = madeUpAi(honest).ai;
  await p.read();
  await p.finished();
  assert.deepEqual([(await p.progress()).done, (await p.progress()).failed], [3, 0]);
});

test('continues after the server died in the middle of a job', async (t) => {
  let tries = 0;
  let wake = () => {};
  current = madeUpAi((text) => (++tries === 1 ? new Promise((r) => { wake = () => r(honest(text)); }) : honest(text))).ai;
  const p = await project(t, { 'a.ts': FILES['src/save.ts'] });
  await p.read();
  await until(() => tries === 1);
  // What a dead server looks like: the job is still marked as running, but its heartbeat stopped long ago.
  await db.query(`UPDATE pgboss.job SET heartbeat_on = now() - interval '10 minutes' WHERE name = 'read-file' AND state = 'active'`);
  await db.query(`UPDATE pgboss.queue SET monitor_on = NULL`); // It looks for dead jobs every 15 seconds. This makes it look now.
  await jobs.boss.supervise('read-file');
  await p.finished();
  assert.deepEqual([tries, (await p.progress()).done], [2, 1]);
  // The first try wasn't dead after all, and finishes late. Its result is not saved a second time.
  const before = await count('facts');
  wake();
  await until(async () => (await calls(p.id)).length === 4);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await count('facts'), before);
});

test('deleting a project while it is being read', async (t) => {
  let wake = () => {};
  let asked = 0;
  current = madeUpAi((text) => { asked++; return new Promise((r) => { wake = () => r(honest(text)); }); }).ai;
  const p = await project(t, { 'a.ts': FILES['src/save.ts'] });
  await p.read();
  await until(() => asked === 1);
  const before = [await count('facts'), await count('evidence')];
  const spent = await count('ai_calls');
  assert.equal((await p.v.raw(p.url, { method: 'DELETE' })).status, 204);
  wake();
  // The calls still count, because they cost money.
  await until(async () => (await count('ai_calls')) === spent + 2);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual([await count('facts'), await count('evidence')], before);
});

test('a file that was already read is left alone', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t, { 'a.ts': FILES['src/save.ts'] });
  await p.read();
  await p.finished();
  const { rows } = await db.query<{ id: string }>('SELECT f.id FROM files f JOIN snapshots s ON s.id = f.snapshot_id WHERE s.project_id = $1', [p.id]);
  const again = madeUpAi(honest);
  await readSavedFile(db, again.ai, rows[0].id, new AbortController().signal);
  assert.equal(again.prompts.length, 0);
});

test('a problem while adding jobs leaves no file waiting', async (t) => {
  t.mock.method(console, 'error', () => {});
  const p = await project(t);
  t.mock.method(jobs.boss, 'insert', () => Promise.reject(new Error('no')));
  assert.equal((await p.read()).status, 500);
  assert.equal((await p.progress()).new, 5);
});

test("nobody can read or see someone else's facts", async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  const [other, stranger] = [await p.server.user(), p.server.visitor()];
  for (const [who, status] of [[other, 404], [stranger, 401]] as const) {
    assert.equal((await who.raw(`${p.url}/read`, { method: 'POST' })).status, status);
    for (const page of ['progress', 'facts']) assert.equal((await who.raw(`${p.url}/${page}`)).status, status);
  }
  assert.equal((await p.progress()).new, 5);
});

test('says so when no AI is set up', async (t) => {
  const server = await startServer(t);
  const v = await server.user();
  const { body } = await v.zip(zipSync({ 'a.ts': strToU8('export const a = 1;') }) as Uint8Array<ArrayBuffer>);
  assert.equal((await v.raw(`/api/projects/${body.id}/progress`)).body.available, false);
  assert.equal((await v.raw(`/api/projects/${body.id}/read`, { method: 'POST' })).status, 503);
});

const order = { kind: 'summary', reader: 'developer' };
const written = async (p: Awaited<ReturnType<typeof project>>) => {
  const list = async () => (await p.v.raw(`${p.url}/documents`)).body as any[];
  await until(async () => (await list()).every((d) => d.status !== 'waiting'));
  return list();
};

test('writes a summary in the background, and again when asked', async (t) => {
  // Nothing is written before both requests are in. Otherwise the second one could come after the text is done, and start a new one.
  const both = Promise.withResolvers<void>();
  const made = madeUpAi(honest, undefined, async (...of) => { await both.promise; return writing(...of); });
  current = made.ai;
  const p = await project(t);
  const ask = (body: object = order) => p.v.post(`/projects/${p.id}/documents`, body);
  assert.equal((await ask()).status, 409); // The files must be read first.
  await p.read();
  await p.finished();

  const [first, second] = await Promise.all([ask(), ask()]);
  both.resolve();
  assert.deepEqual([first.status, second.body.id], [202, first.body.id]);
  const [d] = await written(p);
  assert.deepEqual([d.kind, d.reader, d.status, d.content.sections[0].title], ['summary', 'developer', 'done', 'In short']);
  assert.ok(d.content.sources.every((s: any) => s.file && s.lines.length === 2));
  assert.equal(made.prompts.filter((x) => x.purpose === 'write').length, 2);

  assert.equal((await ask()).body.id, d.id);
  assert.equal((await written(p)).length, 1);
  assert.equal(made.prompts.filter((x) => x.purpose === 'write').length, 4);

  assert.equal((await p.v.raw(`${p.url}/documents/${d.id}`, { method: 'DELETE' })).status, 204);
  assert.deepEqual(await written(p), []);
});

test('writes a paper, which is always for a developer', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  for (const reader of ['child', 'developer']) assert.equal((await p.v.post(`/projects/${p.id}/documents`, { kind: 'paper', reader })).status, 202);
  const list = await written(p);
  assert.deepEqual(list.map((d) => [d.kind, d.reader, d.status]), [['paper', 'developer', 'done']]);
  assert.equal(list[0].content.sections[0].part, 'abstract');
  assert.ok(Array.isArray(list[0].content.notes));
});

test('a document that keeps failing is marked, and can be tried again', async (t) => {
  t.mock.method(console, 'error', () => {});
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  current = madeUpAi(honest, undefined, () => { throw new Error('The AI is down'); }).ai;
  await p.v.post(`/projects/${p.id}/documents`, order);
  assert.equal((await written(p))[0].status, 'failed');
  current = madeUpAi(honest).ai;
  await p.v.post(`/projects/${p.id}/documents`, order);
  assert.equal((await written(p))[0].status, 'done');
});

test('documents need a known reader, and belong to one person', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  for (const body of [{}, { kind: 'summary' }, { kind: 'poem', reader: 'child' }, { kind: 'summary', reader: 'toString' }, { kind: 'summary', reader: 'other', about: '  ' }, { kind: 'summary', reader: 'other', about: 'x'.repeat(201) }]) {
    assert.equal((await p.v.post(`/projects/${p.id}/documents`, body)).status, 400, JSON.stringify(body));
  }
  await p.v.post(`/projects/${p.id}/documents`, { kind: 'summary', reader: 'other', about: ' my\nteacher\0 ' });
  const [d] = await written(p);
  assert.equal(d.about, 'my teacher');
  const other = await p.server.user();
  assert.equal((await other.raw(`${p.url}/documents`)).status, 404);
  assert.equal((await other.post(`/projects/${p.id}/documents`, order)).status, 404);
  assert.equal((await other.raw(`${p.url}/documents/${d.id}`, { method: 'DELETE' })).status, 404);
  assert.equal((await p.v.raw(`${p.url}/documents/nonsense`, { method: 'DELETE' })).status, 404);
});

const put = (v: Awaited<ReturnType<typeof project>>['v'], path: string, body: unknown) => v.raw(path, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('a person can change a text, take it back, and loses the changes when it is written again', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  await p.v.post(`/projects/${p.id}/documents`, order);
  const [d] = await written(p);
  const before: string[][] = d.content.sections.map((s: any) => s.sentences.map((x: any) => x.text));
  const url = `${p.url}/documents/${d.id}`;
  const mine = before.map((s, i) => (i ? s : [' My\nown \0words. ', '  ', ...s]));
  assert.equal((await put(p.v, url, { edits: mine })).status, 204);
  let [now] = await written(p);
  assert.deepEqual(now.edits[0], ['My own words.', ...before[0]]);
  assert.deepEqual(now.content, d.content);
  // Nothing changed is the same as no changes.
  for (const edits of [before, null]) {
    await put(p.v, url, { edits: mine });
    assert.equal((await put(p.v, url, { edits })).status, 204);
    assert.equal((await written(p))[0].edits, null);
  }
  for (const edits of [undefined, 'x', [['x'.repeat(1001)]], [Array(61).fill('x')]]) assert.equal((await put(p.v, url, { edits })).status, 400);
  assert.equal((await put(p.v, url, { edits: [...before, ['More.']] })).status, 409);
  const key = await put(p.v, url, { edits: before.map(() => [`The key is ghp_${'a1'.repeat(20)}`]) });
  assert.equal(key.status, 400);
  assert.match(key.body.error, /password or key/);
  const other = await p.server.user();
  assert.equal((await put(other, url, { edits: mine })).status, 404);
  assert.equal((await put(p.v, `${p.url}/documents/nonsense`, { edits: null })).status, 404);

  await put(p.v, url, { edits: mine });
  await p.v.post(`/projects/${p.id}/documents`, order);
  [now] = await written(p);
  assert.equal(now.edits, null);
});

test('answers are saved for the project, one by one, and can be deleted', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  const url = `${p.url}/answers`;
  const saved = async () => (await p.v.raw(p.url)).body.answers;
  assert.deepEqual(await saved(), {});
  assert.deepEqual((await put(p.v, url, { answers: { why: 'It\nwas fast.', problem: 'Lost notes.' } })).body, { why: 'It was fast.', problem: 'Lost notes.' });
  await put(p.v, url, { answers: { why: ' ' } });
  assert.deepEqual(await saved(), { problem: 'Lost notes.' });
  // All or nothing, so a wrong one doesn't leave half of them saved.
  for (const answers of [{ why: 'Yes', nonsense: 'x' }, { why: 'x'.repeat(2001) }, { why: 1 }, { why: 'postgres://me:hunter22@db/notes' }, undefined]) assert.equal((await put(p.v, url, { answers })).status, 400);
  assert.deepEqual(await saved(), { problem: 'Lost notes.' });
  assert.equal((await put(await p.server.user(), url, { answers: { why: 'x' } })).status, 404);
  assert.equal((await p.v.raw(p.url, { method: 'DELETE' })).status, 204);
});

test('one section can be written again, kept or taken back, with the changes in it', async (t) => {
  t.mock.method(console, 'error', () => {});
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  await p.v.post(`/projects/${p.id}/documents`, { kind: 'paper', reader: 'developer' });
  const [d] = await written(p);
  const url = `${p.url}/documents/${d.id}`;
  const before: string[][] = d.content.sections.map((s: any) => s.sentences.map((x: any) => x.text));
  assert.ok(before.length > 1);
  const at = 1;
  const others = (all: string[][]) => all.filter((_, i) => i !== at);
  const redo = (about = '', section = at, v = p.v) => v.post(`/projects/${p.id}/documents/${d.id}/redo`, { section, title: d.content.sections[section]?.title ?? '', about });
  const ended = async () => {
    await until(async () => (await p.v.raw(`${p.url}/documents`)).body[0].redo?.status !== 'waiting');
    return (await p.v.raw(`${p.url}/documents`)).body[0];
  };
  const mine = before.map((s) => ['Mine.', ...s]);
  assert.equal((await put(p.v, url, { edits: mine })).status, 204);

  // While it waits, the old text is there, and nothing else can change it.
  const wait = Promise.withResolvers<void>();
  const other = (_text: string, _signal: AbortSignal, instructions = '') => (instructions.startsWith('You plan') ? { part1: [1] } : { sentences: [{ facts: [1], sentence: 'Another sentence.' }] });
  current = madeUpAi(honest, undefined, async (...of) => { await wait.promise; return other(...of); }).ai;
  assert.equal((await redo('files')).status, 202);
  assert.equal((await redo()).status, 409);
  assert.equal((await put(p.v, url, { edits: null })).status, 409);
  for (const keep of [true, false]) assert.equal((await put(p.v, `${url}/redo`, { keep })).status, 409);
  let [now] = (await p.v.raw(`${p.url}/documents`)).body;
  assert.deepEqual([now.status, now.redo.status, now.redo.about, now.edits], ['done', 'waiting', 'files', mine]);
  wait.resolve();
  now = await ended();
  assert.equal(now.redo.status, 'done');
  assert.equal(now.edits[at].at(-1), 'Another sentence.');
  assert.deepEqual(others(now.edits), others(mine));
  assert.ok(!('before' in now));
  assert.deepEqual(now.old, mine[at]);

  // Back to exactly what it was.
  assert.equal((await put(p.v, `${url}/redo`, { keep: false })).status, 204);
  now = await ended();
  assert.deepEqual([now.content, now.edits, now.redo], [d.content, mine, null]);
  assert.equal(now.old, null);
  assert.equal((await put(p.v, `${url}/redo`, { keep: false })).status, 409);

  // Kept, and then there is no way back.
  await put(p.v, url, { edits: null });
  await redo('files');
  assert.equal((await ended()).edits, null);
  assert.equal((await put(p.v, `${url}/redo`, { keep: true })).status, 204);
  now = await ended();
  assert.equal(now.content.sections[at].sentences.at(-1).text, 'Another sentence.');
  assert.equal((await put(p.v, `${url}/redo`, { keep: false })).status, 409);

  // Nothing better, or a broken AI: the text stays.
  const kept = now.content;
  for (const [ai, status] of [[madeUpAi(honest, () => ({ shows: 'No.', proven: false }), other).ai, 'nothing'], [madeUpAi(honest, undefined, () => { throw new Error('The AI is down'); }).ai, 'failed']] as const) {
    current = ai;
    await redo('files');
    now = await ended();
    assert.deepEqual([now.status, now.redo.status, now.content], ['done', status, kept]);
    assert.equal((await put(p.v, `${url}/redo`, { keep: false })).status, 409);
    assert.equal((await put(p.v, `${url}/redo`, { keep: true })).status, 204);
  }

  // Wrong orders, and other people.
  assert.equal((await redo('', 40)).status, 409);
  assert.equal((await redo('x'.repeat(201))).status, 400);
  assert.equal((await p.v.post(`/projects/${p.id}/documents/${d.id}/redo`, { section: at, title: 'Something else' })).status, 409);
  assert.equal((await p.v.post(`/projects/${p.id}/documents/nonsense/redo`, { section: 0, title: '' })).status, 404);
  assert.equal((await put(p.v, `${url}/redo`, {})).status, 400);
  const stranger = await p.server.user();
  assert.equal((await redo('', at, stranger)).status, 404);
  assert.equal((await put(stranger, `${url}/redo`, { keep: true })).status, 409);
});

test('writing the whole document again wins over a section that is still waiting', async (t) => {
  current = madeUpAi(honest).ai;
  const p = await project(t);
  await p.read();
  await p.finished();
  await p.v.post(`/projects/${p.id}/documents`, order);
  const [d] = await written(p);
  const wait = Promise.withResolvers<void>();
  current = madeUpAi(honest, undefined, async (...of) => { await wait.promise; return writing(...of); }).ai;
  assert.equal((await p.v.post(`/projects/${p.id}/documents/${d.id}/redo`, { section: 0, title: 'In short' })).status, 202);
  await p.v.post(`/projects/${p.id}/documents`, order);
  wait.resolve();
  const [now] = await written(p);
  assert.deepEqual([now.redo, now.content], [null, d.content]);
});
