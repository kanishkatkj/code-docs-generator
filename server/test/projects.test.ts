import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { createApp } from '../src/app.ts';
import { parseLink } from '../src/github.ts';

const APP = `import express from 'express'; const app = express(); app.get('/hello', (req, res) => res.send(process.env.NAME)); app.listen(3000);`;
const project = Buffer.concat([zipSync({ 'shop-abc/package.json': strToU8('{}'), 'shop-abc/app.js': strToU8(APP) }), Buffer.from('abc123')]);
project.writeUInt16LE(6, project.length - 8); // GitHub writes the commit at the end, as the ZIP's comment.
const slow = `const f = ${'('.repeat(400)}1${')'.repeat(400)};`;

type Answer = (url: string, signal: AbortSignal) => Response | Promise<Response>;

async function start(t: TestContext, answer: Answer = () => new Response(null, { status: 404 }), options = {}) {
  const asked: string[] = [];
  const get = (async (url: string, init: RequestInit) => {
    asked.push(url);
    return answer(url, init.signal!);
  }) as typeof fetch;
  const server = createApp({ fetch: get, ...options }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const read = async (res: Response) => ({ status: res.status, body: await res.json() as any });
  return {
    asked,
    link: async (link: unknown, signal?: AbortSignal) => read(await fetch(`${base}/projects/github`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link }) })),
    zip: async (file: Uint8Array<ArrayBuffer>, name = 'my shop.zip', field = 'file') => {
      const form = new FormData();
      form.append(field, new Blob([file]), name);
      return read(await fetch(`${base}/projects/zip`, { method: 'POST', body: form }));
    },
    raw: async (path: string, init: RequestInit) => read(await fetch(base + path, init)),
  };
}
const moved = (to: string) => new Response(null, { status: 302, headers: { location: to } });
const hush = (t: TestContext) => t.mock.method(console, 'error', () => {});

test('links people might paste', () => {
  const repo = { owner: 'me', name: 'my.app' };
  for (const link of ['https://github.com/me/my.app', ' github.com/me/my.app/ ', 'http://www.github.com/me/my.app.git', 'https://github.com/me/my.app?tab=readme#top']) assert.deepEqual(parseLink(link), repo);
  assert.deepEqual(parseLink('https://github.com/me/my.app/tree/fix/one%231'), { ...repo, ref: 'fix/one#1' });
  assert.deepEqual(parseLink('https://github.com/me/my.app/commit/abc'), { ...repo, ref: 'abc' });
  for (const link of ['', 'hello', 'https://gitlab.com/me/app', 'https://github.com.evil.com/me/app', 'https://github.com@evil.com/me/app', 'https://github.com:81/me/app', 'http://localhost/me/app',
    'https://github.com/me', 'https://github.com/me/app/issues/4', 'https://github.com/me/app/tree', 'https://github.com/me/..git', 'https://github.com/me/app/tree/%2e%2e%2fx/%2e%2e', 'https://github.com/me/app/tree/%zz', 'file:///etc/passwd']) {
    assert.throws(() => parseLink(link), { status: 400 }, link);
  }
});

test('adds a project from a link', async (t) => {
  const app = await start(t, (url) => url.startsWith('https://github.com/') ? moved('https://codeload.github.com/me/shop/zip/abc123') : new Response(project));
  const { status, body } = await app.link('github.com/me/shop');
  assert.equal(status, 200);
  assert.deepEqual(app.asked, ['https://github.com/me/shop/archive/HEAD.zip', 'https://codeload.github.com/me/shop/zip/abc123']);
  assert.deepEqual([body.name, body.origin, body.repo, body.commit], ['shop', 'github', 'me/shop', 'abc123']);
  assert.deepEqual(body.map.routes.map((r: any) => `${r.method} ${r.path} ${r.file}`), ['GET /hello app.js']);
  assert.deepEqual(body.map.settings.map((s: any) => s.name), ['NAME']);
});

test('never follows a redirect away from GitHub', async (t) => {
  hush(t);
  for (const to of ['http://169.254.169.254/latest', 'https://evil.com/x.zip', 'http://github.com/me/shop']) {
    const app = await start(t, () => moved(to));
    assert.equal((await app.link('github.com/me/shop')).status, 502);
    assert.equal(app.asked.length, 1);
  }
  const loop = await start(t, (url) => moved(url));
  assert.equal((await loop.link('github.com/me/shop')).status, 502);
});

test('explains what went wrong with a link', async (t) => {
  hush(t);
  const mb = new Uint8Array(1024 * 1024);
  const cases: [Answer, number, RegExp][] = [
    [() => new Response('', { status: 404 }), 404, /private or misspelled/],
    [() => new Response('', { status: 429 }), 503, /limiting/],
    [() => new Response('', { status: 500 }), 502, /could not be downloaded/],
    [() => { throw new TypeError('no internet'); }, 502, /could not be downloaded/],
    [() => new Response(new ReadableStream({ pull: (c) => c.enqueue(mb) })), 413, /over 50 MB/],
  ];
  for (const [answer, status, message] of cases) {
    const res = await (await start(t, answer)).link('github.com/me/shop');
    assert.equal(res.status, status);
    assert.match(res.body.error, message);
  }
  const app = await start(t);
  for (const link of [undefined, 5, ['github.com/me/shop'], 'https://gitlab.com/me/shop']) assert.equal((await app.link(link)).status, 400);
  assert.deepEqual(app.asked, []);
});

test('adds a project from a ZIP', async (t) => {
  const app = await start(t);
  const { status, body } = await app.zip(project);
  assert.equal(status, 200);
  assert.deepEqual([body.name, body.origin, body.map.routes.length], ['shop-abc', 'zip', 1]);
  assert.equal((await app.zip(zipSync({ 'app.js': strToU8(APP) }))).body.name, 'my shop');
});

test('refuses uploads that make no sense', async (t) => {
  const app = await start(t);
  assert.equal((await app.zip(new Uint8Array([1, 2, 3]))).status, 400);
  assert.equal((await app.zip(project, 'a.zip', 'other')).status, 400);
  assert.equal((await app.zip(new Uint8Array(51 * 1024 * 1024))).status, 413);
  assert.equal((await app.raw('/projects/zip', { method: 'POST' })).status, 400);
  const cut = { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: '--x\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\nabc' };
  assert.equal((await app.raw('/projects/zip', cut)).status, 400);
  assert.equal((await app.raw('/projects/github', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await app.raw('/nothing', {})).status, 404);
});

test('code that takes too long or breaks the reader only fails its own request', async (t) => {
  hush(t);
  const app = await start(t, undefined, { mapSeconds: 0.05 });
  const res = await app.zip(zipSync({ 'a.js': strToU8(slow) }));
  assert.deepEqual([res.status, res.body.error], [422, 'This project took too long to read.']);

  const other = await start(t);
  const deep = await other.zip(zipSync({ 'a.js': strToU8(`x = ${'('.repeat(100_000)}1${')'.repeat(100_000)}`) }));
  assert.deepEqual([deep.status, deep.body.error], [422, 'This project could not be read.']);
  assert.equal((await other.zip(project)).status, 200);
});

test('reads a few projects at once, and stops when the person leaves', async (t) => {
  let stopped = 0;
  let waiting = 0;
  const app = await start(t, (_url, signal) => new Promise((_, reject) => {
    waiting++;
    signal.addEventListener('abort', () => { stopped++; reject(signal.reason); });
  }), { atOnce: 2 });
  const until = async (ready: () => boolean) => { while (!ready()) await new Promise((r) => setTimeout(r, 5)); };
  const people = [new AbortController(), new AbortController()];
  const waits = people.map((p) => assert.rejects(app.link('github.com/me/shop', p.signal)));
  await until(() => waiting === 2);
  assert.equal((await app.zip(project)).status, 503);
  for (const p of people) p.abort();
  await Promise.all(waits);
  await until(() => stopped === 2);
  assert.equal((await app.zip(project)).status, 200);
});
