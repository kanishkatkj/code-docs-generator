import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '../src/documents/markdown.ts';
import { overview } from '../src/documents/overview.ts';
import { exampleRoute, followRequest } from '../src/documents/request.ts';
import type { CodeMap } from '../src/map/types.ts';
import { map } from './helpers.ts';

const START = `import express from 'express';\nconst app = express();\n`;

/** Every arrow of the first route, or of the one with this path. */
function follow(m: CodeMap, path?: string) {
  const request = followRequest(m, m.routes.find((r) => !path || r.path === path)!);
  return request && request.diagram.arrows.map((a) => `${request.diagram.boxes[a.from].name} ${a.next ? 'then' : 'uses'} ${request.diagram.boxes[a.to].name}`);
}

test('a request goes through its checks, then the function, then what that uses', () => {
  const m = map({
    'app.ts': `${START}import { auth } from './auth.ts';\nimport { find } from './store.ts';\napp.use(express.json());\napp.get('/users', auth, async (req, res) => { res.json(await find(req.query.q)); });\n`,
    'auth.ts': `const read = (req) => req.cookies.id;\nexport function auth(req, res, next) { if (read(req)) next(); }\nexport function never() {}\n`,
    'store.ts': `import { db } from './db.ts';\nconst toUser = (row) => row;\nexport async function find(q) { const { rows } = await db.query('SELECT * FROM users JOIN public.teams t ON t.id = team WHERE name = $1', [q]); await db.query(LOG); return rows.map(toUser); }\nconst LOG = \`INSERT INTO searches (q) VALUES (1)\`;\n`,
    'db.ts': 'export interface Db { query(sql: string, values?: unknown[]): Promise<{ rows: any[] }> }\nexport declare const db: Db;\n',
    '001.sql': 'CREATE TABLE users (id int);\nCREATE TABLE teams (id int);\nCREATE TABLE searches (q text);',
  });
  assert.deepEqual(follow(m), [
    'GET /users then express.json', 'express.json then auth', "auth then The route's function",
    'auth uses read', "The route's function uses find", 'find uses toUser', 'find uses users', 'find uses teams', 'find uses searches',
  ]);
  const { boxes } = followRequest(m, m.routes[0])!.diagram;
  assert.deepEqual(boxes.find((b) => b.name === 'find'), { name: 'find', detail: 'store.ts', file: 'store.ts', lines: [3, 3] });
  assert.equal(boxes.find((b) => b.name === 'users')!.detail, 'Table, only read');
  assert.equal(boxes.find((b) => b.name === 'searches')!.detail, 'Table, can be changed');
  const md = toMarkdown(overview({ name: 'x', map: m }));
  for (const part of ['## One request, step by step', 'An example of how the parts work together: `GET /users`.', 'b0 --> b1', 'b3 -.-> b4', "| `express.json` | then `auth` |"]) assert.ok(md.includes(part), `${part}\n${md}`);
});

test('controllers, classes, wrappers and functions that return the check', () => {
  const m = map({
    'app.js': `const express = require('express');\nconst app = express();\nconst users = require('./users');\nconst { allow } = require('./allow');\nconst wrap = require('./wrap');\napp.post('/users', allow('admin'), wrap(users.create));\napp.get('/users', users.list);\napp.put('/users', users.change);\n`,
    'users.js': `const Store = require('./store');\nconst store = new Store();\nexports.create = async (req, res) => { res.json(await store.save(req.body)); };\nexports.list = (req, res) => { res.json(new Store()); };\nconst wrap = require('./wrap');\nexports.change = wrap(async (req, res) => { res.json(store.check(req.body)); });\n`,
    'store.js': 'class Store {\n  constructor() { start(); }\n  save(user) { return this.check(user); }\n  check(user) { return user; }\n}\nfunction start() {}\nmodule.exports = Store;\n',
    'allow.js': 'const has = (u, role) => u.role === role;\nexports.allow = (role) => (req, res, next) => (has(req.user, role) ? next() : res.end());\n',
    'wrap.js': 'module.exports = (fn) => (req, res, next) => fn(req, res, next).catch(next);\n',
  });
  assert.deepEqual(follow(m), ['POST /users then allow', 'allow then create', 'allow uses has', 'create uses Store.save', 'Store.save uses Store.check']);
  const list = m.routes[1];
  assert.deepEqual(follow({ ...m, routes: [list] }), ['GET /users then list', 'list uses new Store', 'new Store uses start']);
  assert.deepEqual(follow({ ...m, routes: [m.routes[2]] }), ['PUT /users then change', 'change uses Store.check']);
});

test('a check of a part of the path', () => {
  const m = map({ 'app.ts': `${START}const r = express.Router();\nr.get('/:id', (req, res) => res.end());\nr.param('id', (req, res, next, id) => (valid(id) ? next() : res.end()));\nfunction valid(id) { return id; }\nr.get('/:idea', (req, res) => res.end());\nr.get('/', (req, res) => res.end());\napp.use('/x', r);\n` });
  assert.deepEqual(m.routes.map((r) => [r.path, r.guards.map((g) => g.name)]), [['/x/:id', ['check of :id']], ['/x/:idea', []], ['/x', []]]);
  assert.deepEqual(follow(m), ['GET /x/:id then check of :id', "check of :id then The route's function", 'check of :id uses valid']);
});

test('functions that call each other, and ones inside the function', () => {
  const m = map({ 'app.ts': `${START}function a(n) { return b(n); }\nfunction b(n) { return n ? a(n - 1) : 0; }\napp.get('/', (req, res) => { const inner = () => a(3); res.json(inner()); });\n` });
  assert.deepEqual(follow(m), ["GET / then The route's function", "The route's function uses a", 'a uses b', 'b uses a']);
});

test('sentences are not SQL, and unknown tables are not shown', () => {
  const m = map({
    'app.ts': `${START}app.get('/', (req, res) => { send('Select a plan, then update users from the menu'); send('You can delete from users'); send('SELECT 1 FROM other'); res.end('Message from users'); });\nfunction send(text) {}\n`,
    '1.sql': 'CREATE TABLE users (id int);\nCREATE TABLE plan (id int);',
  });
  assert.ok(!follow(m)!.some((a) => a.endsWith(' plan')));
  assert.ok(!follow(m)!.some((a) => a.endsWith(' other')));
});

test('a route without a known function is not guessed', () => {
  const m = map({ 'app.ts': `${START}import { handler } from 'some-package';\napp.get('/', handler);\n` });
  assert.equal(m.routes[0].step, undefined);
  assert.equal(followRequest(m, m.routes[0]), undefined);
  assert.equal(exampleRoute(m), undefined);
  // Maps that were saved before steps existed.
  assert.equal(followRequest({ ...m, steps: undefined }, { ...m.routes[0], step: 0 }), undefined);
});

test('a long request says how much did not fit', () => {
  const names = Array.from({ length: 40 }, (_, i) => `f${i}`);
  const m = map({ 'app.ts': `${START}${names.map((n) => `function ${n}() {}`).join('\n')}\napp.get('/', (req, res) => { ${names.map((n) => `${n}();`).join(' ')} });\n` });
  const { diagram, left } = followRequest(m, m.routes[0])!;
  assert.equal(diagram.boxes.length, 22);
  assert.equal(left, 20);
});
