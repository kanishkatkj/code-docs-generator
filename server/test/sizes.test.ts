import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../src/documents/markdown.ts';
import { overview } from '../src/documents/overview.ts';
import { fileSizes, folderSizes, share, sumOf } from '../src/documents/sizes.ts';
import { map } from './helpers.ts';

const lines = (n: number) => 'x;\n'.repeat(n);

test('folders count their own files, and tests have one bar', () => {
  const m = map({ 'main.ts': lines(5), 'src/a.ts': lines(40), 'src/b.ts': lines(10), 'src/deep/c.ts': lines(30), 'src/a.test.ts': lines(90), 'test/b.test.ts': lines(10) });
  assert.deepEqual(folderSizes(m), [
    { name: 'src', lines: 50 }, { name: 'src/deep', lines: 30 }, { name: 'Main folder', lines: 5 }, { name: 'All tests, 2 files', lines: 100, group: 'tests' },
  ]);
  const md = toMarkdown(overview({ name: 'x', map: m }));
  for (const part of [
    '## Where most of the code is', `| \`src\` | 50 | 27% | ${'█'.repeat(10)} |`, `| Main folder | 5 | 3% | █ |`, `| All tests, 2 files | 100 | 54% | ${'█'.repeat(20)} |`,
    'All files without tests, the longest first.', `| \`src/a.ts\` | 40 | ${'█'.repeat(20)} |`,
  ]) assert.ok(md.includes(part), `${part}\n${md}`);
});

test('with many folders and files, nothing gets lost', () => {
  const m = map(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`f${i}/a.ts`, lines(i + 1)])));
  const folders = folderSizes(m);
  assert.equal(folders.length, 11);
  assert.deepEqual(folders.at(-1), { name: '5 smaller folders', lines: 15, group: 'rest' });
  assert.equal(sumOf(folders), sumOf(m.files));
  assert.equal(fileSizes(m).length, 10);
  assert.ok(toMarkdown(overview({ name: 'x', map: m })).includes('The 10 longest files, out of 15. Together they hold 88% of the code without tests.'));
  // A single one that is left over is shown itself.
  assert.equal(folderSizes(map(Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}/a.ts`, lines(1)])))).at(-1)!.group, undefined);
});

test('a tiny project has no chart, and small shares are not zero', () => {
  assert.ok(!toMarkdown(overview({ name: 'x', map: map({ 'a.ts': 'x;' }) })).includes('Where most'));
  assert.ok(!toMarkdown(overview({ name: 'x', map: map({}) })).includes('Where most'));
  assert.equal(share(1, 1000), 'under 1%');
});
