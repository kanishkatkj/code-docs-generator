import assert from 'node:assert/strict';
import { test } from 'node:test';
import { map, problems, routes } from './helpers.ts';

/** Checks the routes, and that nothing was reported as unclear. */
function finds(files: Record<string, string>, expected: string[]) {
  const m = map(files);
  assert.deepEqual(routes(m), expected);
  assert.deepEqual(problems(m), []);
}
const app = (body: string) => `import express, { Router } from 'express';\nconst h = (req, res) => {};\nconst app = express();\n${body}`;

test('routes directly on the app, with their lines', () => {
  const m = map({ 'app.ts': app(`app.get('/a', h);\napp.post(\n  '/b', h);\napp.all('/c', h);`) });
  assert.deepEqual(routes(m), ['GET /a', 'POST /b', 'ALL /c']);
  assert.deepEqual(m.routes[1].lines, [5, 6]);
});

test('reading an app setting is not a route', () => finds({ 'app.ts': app(`app.set('port', 1); app.get('port'); app.get('/a', h);`) }, ['GET /a']));

test('router.route() with several methods', () => finds({
  'app.ts': app(`const r = Router(); r.route('/one').get(h).post(auth, h); app.use('/v', r); function auth(q, s, n) {}`),
}, ['GET /v/one', 'POST /v/one [auth]']));

test('long chains keep their own line', () => {
  const m = map({ 'app.ts': app(`app\n  .get('/a', h)\n  .post('/b', h);`) });
  assert.deepEqual(m.routes.map((r) => [r.path, r.lines[0]]), [['/a', 5], ['/b', 6]]);
});

test('routers from other files, by default, by name and passed on', () => finds({
  'app.ts': `import express from 'express'; import a from './a'; import { b as bee, c } from './all'; import * as d from './d.js';
    const app = express(); app.use('/a', a); app.use('/b', bee); app.use('/c', c); app.use('/d', d.router);`,
  'a.ts': `import { Router } from 'express'; const r = Router(); r.get('/', () => {}); export default r;`,
  'all.ts': `export * from './b'; export { default as c } from './c';`,
  'b.ts': `import express from 'express'; export const b = express.Router(); b.get('/x', () => {});`,
  'c.ts': `import * as express from 'express'; export default express.Router().get('/y', () => {});`,
  'd.ts': `import { Router as Make } from 'express'; export const router = Make(); router.put('/z', () => {});`,
}, ['GET /a', 'GET /b/x', 'GET /c/y', 'PUT /d/z']));

test('require and module.exports', () => finds({
  'app.js': `const express = require('express'); const { users } = require('./routes'); const app = express();
    app.use('/users', users); app.use('/two', require('./two')); require('./three')(app); module.exports = app;`,
  'routes/index.js': `module.exports = { users: require('./users') };`,
  'routes/users.js': `const { Router } = require('express'); const router = Router(); router.get('/:id', (q, s) => {}); module.exports = router;`,
  'two.js': `const router = require('express').Router(); router.get('/', (q, s) => {}); exports = module.exports = router;`,
  'three.js': `module.exports = function (app) { app.get('/three', (q, s) => {}); };`,
}, ['GET /users/:id', 'GET /two', 'GET /three']));

test('default imports of a require style file', () => finds({
  'app.ts': `import express from 'express'; import r from './r.js'; import { s } from './s.js'; const app = express(); app.use('/r', r); app.use('/s', s);`,
  'r.js': `const r = require('express').Router(); r.get('/a', (q, s) => {}); module.exports = r;`,
  's.js': `const s = require('express').Router(); s.get('/b', (q, s) => {}); exports.s = s;`,
}, ['GET /r/a', 'GET /s/b']));

test('paths put together from constants', () => finds({
  'app.ts': app(`import { API, PATHS, Area } from './config'; const at = (p: string) => \`\${API}/\${p}\`;
    app.get(\`\${API}/a\`, h); app.get(API + '/b', h); app.get(PATHS.users.list, h); app.get(at('c'), h); app.get(Area.Admin, h);`),
  'config.ts': `export const API = '/v1'; export const PATHS = { users: { list: '/users' } } as const; export enum Area { Admin = '/admin' }`,
}, ['GET /v1/a', 'GET /v1/b', 'GET /users', 'GET /v1/c', 'GET /admin']));

test('several paths and patterns', () => finds({ 'app.ts': app(`app.get(['/a', '/b'], h); app.get(/^\\/c$/, h);`) }, ['GET /a', 'GET /b', 'GET /^\\/c$/']));

test('guards under a pattern or a parameter', () => finds({
  'app.ts': app(`const a = (q, s, n) => {}, b = (q, s, n) => {}; app.use('/:team/x', a); app.use(/^\\/in/, b); app.get('/red/x/1', h); app.get('/red', h);`),
}, ['GET /red/x/1 [a, b]', 'GET /red [b]']));

test('routers mounted in a loop', () => finds({
  'app.ts': app(`const a = Router(); a.get('/x', h); const b = Router(); b.get('/y', h); const root = Router();
    [{ path: '/a', router: a }, { path: '/b', router: b }].forEach((r) => root.use(r.path, r.router));
    for (const [path, r] of [['/c', a]]) app.use(path, r);
    app.use('/v1', root);`),
}, ['GET /c/x', 'GET /v1/a/x', 'GET /v1/b/y']));

test('a function that adds routes, used more than once', () => finds({
  'app.ts': app(`function crud(r: Router, path: string) { r.get(path, h); r.delete(path + '/:id', h); } crud(app, '/cats'); crud(app, '/dogs');`),
}, ['GET /cats', 'DELETE /cats/:id', 'GET /dogs', 'DELETE /dogs/:id']));

test('a function that makes a router, used with different guards', () => finds({
  'app.ts': app(`import { make } from './make'; const auth = (q, s, n) => {}; app.use('/open', make()); app.use('/closed', auth, make());`),
  'make.ts': `import { Router } from 'express'; export function make() { const r = Router(); r.get('/', () => {}); return r; }`,
}, ['GET /open', 'GET /closed [auth]']));

test('classes, also with a parent class', () => finds({
  'app.ts': `import express from 'express'; import { Users } from './users';
    class Server { app = express(); constructor(private readonly prefix: string) { this.setUp(); } setUp() { this.app.use(this.prefix, new Users().router); } }
    new Server('/api');`,
  'users.ts': `import { Router } from 'express';
    abstract class Base { public router: Router; constructor() { this.router = Router(); this.add(); } abstract add(): void; }
    export class Users extends Base { constructor() { super(); } add() { this.router.get('/users', this.list); } list = () => {}; }`,
}, ['GET /api/users']));

test('an app started after connecting to a database', () => finds({
  'app.ts': app(`connect().then(() => { app.get('/a', h); }); async function main() { await connect(); app.get('/b', h); } main();`),
}, ['GET /a', 'GET /b']));

// The next two come from real open-source apps that the map got wrong at first.
test('an app handed through files with unnamed default functions', () => finds({
  'app.ts': `import express from 'express'; async function start() { const app = express(); await require('./loaders').default({ expressApp: app }); } start();`,
  'loaders/index.ts': `import web from './web'; export default async ({ expressApp }) => { await web({ app: expressApp }); };`,
  'loaders/web.ts': `import routes from '../api'; import config from '../config'; export default ({ app }) => { app.head('/status', (q, s) => {}); app.use(config.api.prefix, routes()); };`,
  'config.ts': `export default { api: { prefix: '/api' } };`,
  'api/index.ts': `import { Router } from 'express'; import user from './user'; export default () => { const app = Router(); user(app); return app; };`,
  'api/user.ts': `import { Router } from 'express'; const route = Router(); export default (app: Router) => { app.use('/users', route); route.get('/me', (q, s) => {}); };`,
}, ['HEAD /status', 'GET /api/users/me']));

test('an app handed to a function that is picked while running', () => finds({
  'app.ts': app(`const add = { users(a) { helper(a); } }; const helper = (a) => { a.get('/users', h); }; for (const name of ['users']) add[name](app);`),
}, ['GET /users']));

test('an app that nothing in the project starts', () => finds({
  'app.ts': `import express from 'express'; export const createApp = ({ prefix = '/api' }) => { const app = express(); app.get(prefix + '/a', () => {}); return app; };`,
}, ['GET /api/a']));

test('guards only count for what comes after them, under their path', () => finds({
  'app.ts': app(`const log = (q, s, n) => {}; const auth = () => (q, s, n) => {}; const limit = (q, s, n) => {};
    app.get('/first', h); app.use(log); app.use('/api', auth()); app.get('/apis', h); app.get('/api/a', limit, h); app.use((err, q, s, n) => {});`),
}, ['GET /first', 'GET /apis [log]', 'GET /api/a [log, auth, limit]']));

test('a guard on a deeper path than the router it protects', () => finds({
  'app.js': `const app = require('express')(); const v1 = require('express').Router(); const auth = require('express').Router(); const h = (q, s) => {};
    app.use(require('helmet')()); if (process.env.SAFE) app.use('/v1/auth', limit); function limit(q, s, n) {}
    app.use('/v1', v1); v1.use('/auth', auth); auth.post('/login', h); v1.get('/users', h);`,
}, ['POST /v1/auth/login [helmet, limit?]', 'GET /v1/users [helmet]']));

test('guards given as lists, and guards inside a router', () => finds({
  'app.ts': app(`const a = (q, s, n) => {}, b = (q, s, n) => {}, c = (q, s, n) => {}; const both = [a, b]; const r = Router(); r.get('/open', h); r.use(c); r.get('/x', both, h); app.use('/r', r);`),
}, ['GET /r/open', 'GET /r/x [c, a, b]']));

test('routes and guards that depend on a condition say so', () => finds({
  'app.ts': app(`const auth = (q, s, n) => {}; if (process.env.SAFE) app.use(auth); app.get('/a', h); if (process.env.DEV) { app.get('/debug', h); }`),
}, ['GET /a [auth?]', 'GET /debug [auth?] sometimes']));

test('an app inside another app', () => finds({ 'app.ts': app(`const admin = express(); admin.get('/x', h); app.use('/admin', admin);`) }, ['GET /admin/x']));

test('routes in tests are left out', () => finds({ 'app.ts': app(`app.get('/a', h);`), 'test/app.test.ts': app(`app.get('/fake', h);`) }, ['GET /a']));

test('other things with a get method are not routes', () => finds({
  'app.ts': app(`import axios from 'axios'; const m = new Map(); m.get('/x'); axios.get('/users', { a: 1 }); const api = axios.create(); api.post('/users', h2); const h2 = {}; app.get('/a', h);`),
}, ['GET /a']));

// --- Saying so when something can't be worked out ---

test('a path only known while running', () => {
  const m = map({ 'app.ts': app(`app.get(process.env.PATH_A, h); app.get('/a', h);\napp.use(process.env.BASE, Router());`) });
  assert.deepEqual(routes(m), ['GET /a']);
  assert.deepEqual(problems(m), ['unclear-path app.ts:4', 'unclear-path app.ts:5']);
});

test('a router that is never connected', () => {
  const m = map({ 'app.ts': app(''), 'r.ts': `import { Router } from 'express';\nexport const r = Router();\nr.get('/a', () => {});` });
  assert.deepEqual(routes(m), []);
  assert.deepEqual(problems(m), ['not-mounted r.ts:2']);
});

test('a router from somewhere unknown', () => {
  const m = map({ 'a.ts': `import { r } from './missing';\nr.get('/a', () => {});`, 'b.ts': app(`import { r } from './missing'; app.use('/x', r);`) });
  assert.deepEqual(problems(m), ['unknown-router a.ts:2', 'unclear-mount b.ts:4']);
});

test('a route in code that is never followed', () => {
  const m = map({ 'app.ts': app(`const o = { nested: { set(x) { x.get('/lost', h); } } };`) });
  assert.deepEqual(problems(m), ['not-reached app.ts:4']);
});

test('other frameworks and broken files', () => {
  const m = map({ 'a.ts': `import fastify from 'fastify'; fastify().get('/a', () => {});`, 'b.ts': 'export function broken( { return 1', 'c.ts': app(`app.get('/ok', h);`) });
  assert.deepEqual(routes(m), ['GET /ok']);
  assert.deepEqual(problems(m), ['syntax b.ts:1', 'framework a.ts:1']);
});

test('code that goes in circles still finishes', () => finds({
  'app.ts': app(`import './b'; const a = Router(); a.use('/again', a); a.get('/x', h); app.use('/a', a); function f() { app.get('/f', h); f(); } f(); export { app };`),
  'b.ts': `import { app } from './app'; export const x = app;`,
}, ['GET /a/x', 'GET /f']));
