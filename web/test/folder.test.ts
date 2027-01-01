import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { readZip } from '../../server/src/read-zip.ts';
import { fromDrop, fromPicker, packFolder } from '../src/folder.ts';

const SECRET = 'do-not-send-me';
const project: Record<string, string> = {
  'src/a.ts': 'export const a = 1;', 'package.json': '{}', '.env': SECRET, 'keys/server.pem': SECRET, 'big.json': SECRET.padEnd(600_000, 'x'),
  '.env.example': 'A=', 'logo.png': 'x', 'node_modules/p/index.js': 'x', '.git/config.json': 'x', 'app/dist/a.js': 'x',
};
const kept = ['.env', 'big.json', 'keys/server.pem', 'package.json', 'src/a.ts'];
const picked = (files: Record<string, string>) => Object.entries(files).map(([path, text]) => Object.assign(new File([text], path.split('/').pop()!), { webkitRelativePath: `shop/${path}` }));

/** A stand-in for the browser's folder, which gives its list in parts. */
function dropped(name: string, files: Record<string, string>, opened: string[]): any {
  const names = [...new Set(Object.keys(files).map((f) => f.split('/')[0]))];
  const entries = names.map((n) => (files[n] !== undefined
    ? { name: n, isDirectory: false, file: (done: (f: File) => void) => done(new File([files[n]], n)) }
    : dropped(n, Object.fromEntries(Object.entries(files).filter(([f]) => f.startsWith(`${n}/`)).map(([f, t]) => [f.slice(n.length + 1), t])), opened)));
  return { name, isDirectory: true, createReader: () => { opened.push(name); return { readEntries: (done: (e: any[]) => void) => done(entries.splice(0, 2)) }; } };
}

test('choosing and dropping a folder find the same files', async () => {
  const opened: string[] = [];
  for (const { name, found } of [fromPicker(picked(project)), await fromDrop(dropped('shop', project, opened))]) {
    assert.equal(name, 'shop');
    assert.deepEqual(found.map((f) => f.path).sort(), kept);
  }
  assert.deepEqual(opened.sort(), ['app', 'keys', 'shop', 'src']);
});

test('secrets and very big files never leave the computer, but are listed', async () => {
  const zip = await packFolder(fromPicker(picked(project)).found);
  assert.ok(Object.values(unzipSync(zip)).every((f) => !strFromU8(f).includes(SECRET)));
  const { files, skipped } = await readZip(Buffer.from(zip), true);
  assert.deepEqual([...files.keys()].sort(), ['package.json', 'src/a.ts']);
  assert.deepEqual(skipped.map((s) => `${s.file}: ${s.reason}`).sort(), ['.env: may hold secrets', 'big.json: too big', 'keys/server.pem: may hold secrets']);
});

test('explains a folder that is empty or too big', async () => {
  await assert.rejects(packFolder(fromPicker(picked({ 'a.png': 'x' })).found), /No JavaScript/);
  const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`${i}.json`, 'x'.repeat(500_000)]));
  await assert.rejects(packFolder(fromPicker(picked(many)).found), /over 10 MB/);
});
