import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startServer } from './server.ts';

test('serves the web page, with rules for the browser', async (t) => {
  const webDir = await mkdtemp(path.join(tmpdir(), 'code-docs-'));
  t.after(() => rm(webDir, { recursive: true }));
  await mkdir(path.join(webDir, 'assets'));
  await writeFile(path.join(webDir, 'index.html'), '<h1>page</h1>');
  await writeFile(path.join(webDir, 'assets/a.js'), '1');
  const v = (await startServer(t, undefined, { webDir })).visitor();
  for (const page of ['/', '/projects/abc?view=files', '/?signin=expired']) {
    const res = await v.raw(page);
    assert.deepEqual([res.status, res.body], [200, '<h1>page</h1>']);
    assert.match(res.headers.get('content-security-policy')!, /default-src 'self'.*frame-ancestors 'none'/);
  }
  assert.equal((await v.raw('/assets/a.js')).status, 200);
  // A missing file or address must not look like a page.
  for (const missing of ['/assets/old.js', '/api/nothing']) assert.equal((await v.raw(missing)).body.error, 'Not found.');
});
