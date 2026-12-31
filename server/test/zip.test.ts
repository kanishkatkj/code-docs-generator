import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { LIMITS, readZip } from '../src/read-zip.ts';

const zip = (files: Zippable) => Buffer.from(zipSync(files));
const code = strToU8('export const a = 1;');
const fails = (z: Buffer, status: number, message: RegExp) => assert.rejects(readZip(z), (err: any) => err.status === status && message.test(err.message));

/** Changes the unpacked size a ZIP claims for its first file, in both places it is written. */
function claim(z: Buffer, size: number): Buffer {
  const copy = Buffer.from(z);
  copy.writeUInt32LE(size, 22);
  copy.writeUInt32LE(size, copy.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24);
  return copy;
}

test('keeps the text files and leaves out packages, builds and pictures', async () => {
  const z = await readZip(zip({
    'app/package.json': strToU8('{}'), 'app/src/a.ts': code, 'app/node_modules/x/i.js': code, 'app/dist/a.js': code,
    'app/.git/config': code, 'app/logo.png': code, 'app/package-lock.json': code, '__MACOSX/app/._a.ts': code,
  }));
  assert.equal(z.folder, 'app');
  assert.deepEqual([...z.files.keys()], ['package.json', 'src/a.ts']);
  assert.deepEqual(z.skipped, []);
});

test('a lone src folder is part of the project', async () => {
  const z = await readZip(zip({ 'src/a.ts': code }));
  assert.deepEqual([z.folder, ...z.files.keys()], [undefined, 'src/a.ts']);
});

test('says which files were left out and why', async () => {
  const z = await readZip(zip({
    'a.ts': code, '.env': strToU8('KEY=secret'), '.env.example': code, 'server/.env.local': code, 'certs/site.key': code, 'big.json': new Uint8Array(LIMITS.fileBytes + 1),
    'binary.js': new Uint8Array([1, 0, 2]), 'shortcut.ts': [strToU8('/etc/passwd'), { os: 3, attrs: 0o120777 << 16 }],
  }));
  assert.deepEqual([...z.files.keys()], ['a.ts']);
  assert.deepEqual(Object.fromEntries(z.skipped.map((s) => [s.file, s.reason])), {
    '.env': 'may hold secrets', 'server/.env.local': 'may hold secrets', 'certs/site.key': 'may hold secrets',
    'big.json': 'too big', 'binary.js': 'not text', 'shortcut.ts': 'link',
  });
});

test('reads text saved as UTF-16 and removes the hidden first character', async () => {
  const z = await readZip(zip({ 'a.ts': Buffer.from('\ufeffconst é = 1', 'utf16le'), 'b.ts': Buffer.from('\ufeffconst b = 1') }));
  assert.deepEqual([...z.files.values()], ['const é = 1', 'const b = 1']);
});

test('refuses paths that leave the folder', async () => {
  for (const name of ['../evil.ts', 'a/../../evil.ts', '/etc/evil.ts', 'C:/evil.ts', '..\\evil.ts']) {
    await fails(zip({ 'ok.ts': code, [name]: code }), 400, /unsafe/);
  }
});

test('refuses a small ZIP that unpacks to something huge', async () => {
  const z = zip({ 'a.ts': new Uint8Array(LIMITS.codeBytes * 5) });
  assert.ok(z.length < 20_000);
  // Honest about its size: left out for being too big, so no code remains.
  await fails(z, 422, /No JavaScript/);
  // Lying about its size: stopped while unpacking.
  await fails(claim(z, 100), 400, /unsafe/);
});

test('limits on the number of files and the amount of code', async () => {
  const many = (n: number, content: Uint8Array) => zip(Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}.ts`, content])));
  assert.equal((await readZip(many(LIMITS.codeFiles, code))).files.size, LIMITS.codeFiles);
  await fails(many(LIMITS.codeFiles + 1, code), 413, /501 code files. The limit is 500/);
  await fails(many(5, new Uint8Array(LIMITS.fileBytes).fill(32)), 413, /2.5 MB of code. The limit is 2 MB/);
});

test('damaged, locked, empty and wrong files', async () => {
  const good = zip({ 'a.ts': strToU8('const a = 1;'.repeat(50)) });
  await fails(Buffer.from('not a zip'), 400, /could not be read/);
  await fails(Buffer.alloc(0), 400, /could not be read/);
  await fails(good.subarray(0, good.length - 30), 400, /could not be read/);
  await fails(zip({ 'readme.md': code }), 422, /No JavaScript/);
  const locked = Buffer.from(good);
  locked[6] |= 1;
  locked[locked.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 8] |= 1;
  await fails(locked, 400, /password/);
});
