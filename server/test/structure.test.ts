import assert from 'node:assert/strict';
import { test } from 'node:test';
import { map } from './helpers.ts';

test('links between files, with their kind', () => {
  const m = map({
    'src/a.ts': `import { b } from './b.ts'; import type { T } from './t'; import { type T as U } from './t'; import './a.css'; import './gone'; const c = () => import('./c'); export * from './b';`,
    'src/b.ts': '', 'src/t.ts': '', 'src/c/index.ts': '', 'src/a.css': '',
  });
  assert.deepEqual(m.links.map((l) => [l.asked, l.to, l.kind]), [
    ['./b.ts', 'src/b.ts', 'code'], ['./t', 'src/t.ts', 'type'], ['./t', 'src/t.ts', 'type'], ['./a.css', 'src/a.css', 'code'],
    ['./gone', undefined, 'code'], ['./c', 'src/c/index.ts', 'lazy'], ['./b', 'src/b.ts', 'code'],
  ]);
});

test('short names from tsconfig, each from the nearest one', () => {
  const m = map({
    'web/tsconfig.json': `{ "extends": "../base.json" /* a comment */ }`, 'base.json': `{ "compilerOptions": { "paths": { "@/*": ["./web/src/*"], } } }`,
    'web/src/a.ts': `import '@/b'; import '@scope/pkg/deep'; import 'lodash/get';`, 'web/src/b.ts': '',
    'server/tsconfig.json': `{ "compilerOptions": { "baseUrl": "src" } }`, 'server/src/x.ts': `import 'lib/y'; import 'node:fs';`, 'server/src/lib/y.ts': '',
  });
  assert.deepEqual(m.links.map((l) => [l.asked, l.to]), [['lib/y', 'server/src/lib/y.ts'], ['@/b', 'web/src/b.ts']]);
  assert.deepEqual(Object.keys(m.packages), ['@scope/pkg', 'lodash', 'node:fs']);
});

test('the code can only see its own files', () => {
  const m = map({ 'a.ts': `import '../../../../../../Windows/win.ini'; import '/etc/passwd'; import './../../b';` });
  assert.ok(m.links.every((l) => l.to === undefined));
});

test('symbols, whether they are exported, and their lines', () => {
  const m = map({ 'a.ts': `export function f() {\n}\nconst g = () => 1;\nconst one = 1;\nexport { g };\nexport class C { m() {} }\ninterface I {}\ntype T = 1;\nenum E { A }\nexport default one;` });
  assert.deepEqual(m.symbols.map((s) => `${s.kind} ${s.name} ${s.lines}${s.exported ? ' exported' : ''}`), [
    'function f 1,2 exported', 'function g 3,3 exported', 'value one 4,4 exported', 'class C 6,6 exported', 'method C.m 6,6 exported', 'interface I 7,7', 'type T 8,8', 'enum E 9,9',
  ]);
});

test('symbols in require style files', () => {
  const m = map({ 'a.js': `const x = require('./b'); function f() {} function hidden() {} module.exports = { f }; exports.g = () => 1;` });
  assert.deepEqual(m.symbols.map((s) => [s.name, s.exported]), [['f', true], ['hidden', false], ['g', true]]);
});

test('calls across files', () => {
  const m = map({
    'a.tsx': `import { f, Button } from './b'; import * as all from './b'; import { S } from './b';\nfunction one() { f(); all.f(); new S().go(); }\nconst Page = () => <Button />;\nf();`,
    'b.tsx': `export function f() { g(); } function g() {} export const Button = () => null; export class S { go() {} }`,
  });
  assert.deepEqual(m.calls.map((c) => `${c.from || '(file)'} ${c.kind} ${c.name} ${c.to}`), [
    'one call f b.tsx', 'one call all.f b.tsx', 'one call new S().go b.tsx', 'one call S b.tsx', 'Page render Button b.tsx', '(file) call f b.tsx',
  ]);
});

test('settings read in different ways', () => {
  const m = map({ 'a.ts': `import { env as e } from 'node:process'; const env = process.env; const { D, E: renamed } = process.env; const { env: v } = process;
    process.env.A; env.B; env['C']; e.F; import.meta.env.VITE_G; import.meta.env.DEV; v.J;
    function need(name: string) { const x = env[name]; return x; } const want = (a, name) => process.env[name]; need('H'); want(1, 'I');
    const other = { env: { NOPE: 1 } }; other.env.NOPE;` });
  assert.deepEqual(m.settings.map((s) => s.name).sort(), ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'VITE_G']);
});

test('settings checked against a list of rules', () => {
  const m = map({
    'joi.js': `const Joi = require('joi'); const rules = Joi.object().keys({ PORT: Joi.number(), nested: 1 }).unknown(); const { value } = rules.prefs({}).validate(process.env);`,
    'zod.ts': `import { rules } from './rules'; export const env = rules.parse(process.env);`,
    'rules.ts': `import { z } from 'zod'; const shared = { SECRET: z.string() }; export const rules = z.object({ ...shared, 'DB_URL': z.string() });`,
    'envalid.ts': `import { cleanEnv, str } from 'envalid'; cleanEnv(process.env, { HOST: str() });`,
    'own.ts': `function load(env) { return env.OWN; } load(process.env); const pick = ({ PICKED }) => PICKED; pick(process.env); Object.keys(process.env);`,
  });
  assert.deepEqual([...new Set(m.settings.map((s) => s.name))].sort(), ['DB_URL', 'HOST', 'OWN', 'PICKED', 'PORT', 'SECRET']);
  assert.deepEqual(m.problems, []);
});

test('says when settings disappear into something unknown', () => {
  const m = map({ 'a.ts': `import { check } from 'some-package';\ncheck(process.env);` });
  assert.deepEqual(m.problems.map((p) => [p.kind, p.lines[0]]), [['unclear-settings', 2]]);
});

test('an empty project', () => {
  assert.deepEqual(map({}), { files: [], symbols: [], links: [], packages: {}, calls: [], settings: [], routes: [], tables: [], steps: [], problems: [] });
});
