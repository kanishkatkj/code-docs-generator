import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CodeMap } from '../src/api.ts';
import { connections, fileRows, matches, plural, settingRows, sharedSteps } from '../src/view.ts';

const link = (file: string, to?: string) => ({ file, to, asked: '', kind: 'code', lines: [1, 1] });
const map = {
  files: ['a.ts', 'b.ts', 'c.ts'].map((file) => ({ file, lines: 5, test: false })),
  links: [link('a.ts', 'c.ts'), link('a.ts', 'c.ts'), link('b.ts', 'c.ts'), link('c.ts', 'style.css'), link('c.ts', 'c.ts'), link('b.ts')],
  settings: [{ name: 'PORT', file: 'b.ts', lines: [1, 1] }, { name: 'KEY', file: 'a.ts', lines: [1, 1] }, { name: 'PORT', file: 'a.ts', lines: [2, 2] }],
} as unknown as CodeMap;

test('counts each connection once, and none from a file to itself', () => {
  assert.deepEqual(connections(map, 'c.ts'), { uses: ['style.css'], usedBy: ['a.ts', 'b.ts'] });
  assert.deepEqual(fileRows(map).map((f) => [f.file, f.usedBy, f.uses]), [['c.ts', 2, 1], ['a.ts', 0, 1], ['b.ts', 0, 1]]);
});

test('settings by name, with every place', () => {
  assert.deepEqual(settingRows(map).map((s) => [s.name, s.places.map((p) => p.file)]), [['KEY', ['a.ts']], ['PORT', ['b.ts', 'a.ts']]]);
});

test('steps that every route shares', () => {
  const routes = (...lists: string[]) => lists.map((l) => ({ guards: l.split(' ').filter(Boolean).map((g) => ({ name: g.replace('?', ''), conditional: g.endsWith('?') })) })) as CodeMap['routes'];
  assert.equal(sharedSteps(routes('json cors auth', 'json cors', 'json cors limit')), 2);
  assert.equal(sharedSteps(routes('json auth', '')), 0);
  assert.equal(sharedSteps(routes('json?', 'json')), 0);
  assert.equal(sharedSteps(routes('json')), 0);
  assert.equal(sharedSteps([]), 0);
});

test('search needs every word, in any order', () => {
  assert.ok(matches(' users GET ', 'GET', '/api/users'));
  assert.ok(!matches('get posts', 'GET', '/api/users'));
  assert.ok(matches('', 'anything'));
});

test('one or many', () => assert.deepEqual([plural(1, 'file'), plural(1200, 'file')], ['1 file', '1,200 files']));
