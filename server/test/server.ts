import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, type TestContext } from 'node:test';
import { createApp } from '../src/app.ts';
import { migrate, openDb } from '../src/db.ts';

export type Answer = (url: string, signal: AbortSignal) => Response | Promise<Response>;

/** One empty in-memory database for each test file. Every test signs in as someone new. */
export const db = await openDb();
await migrate(db);
// Left open, it keeps the test process waiting for 10 seconds.
/** Things to stop before the database closes. */
export const running: { stop(): Promise<void> }[] = [];
after(async () => {
  for (const r of running) await r.stop();
  await db.close();
});
let lastId = 1000;

/** Starts the real app with a stand-in for GitHub. `answer` handles downloads. */
export async function startServer(t: TestContext, answer: Answer = () => new Response(null, { status: 404 }), options = {}) {
  const asked: string[] = [];
  /** What the app sent to GitHub to sign someone in. */
  const exchanges: { body: any; user?: RequestInit }[] = [];
  const github = { person: { id: 1, login: 'someone' } as object, refuse: false };
  const get = (async (url: string, init: RequestInit) => {
    if (url === 'https://github.com/login/oauth/access_token') {
      exchanges.push({ body: JSON.parse(init.body as string) });
      return Response.json(github.refuse ? { error: 'bad_verification_code' } : { access_token: 'ghu_token' });
    }
    if (url === 'https://api.github.com/user') {
      exchanges.at(-1)!.user = init;
      return Response.json(github.person);
    }
    asked.push(url);
    return answer(url, init.signal!);
  }) as typeof fetch;
  const app = createApp({ db, github: { clientId: 'app-id', clientSecret: 'app-secret' }, fetch: get, authLimit: 1000, ...options });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** Someone with their own cookies, like a separate browser. */
  function visitor() {
    const cookies = new Map<string, string>();
    async function raw(path: string, init: RequestInit = {}) {
      const cookie = [...cookies].map((c) => c.join('=')).join('; ');
      const res = await fetch(base + path, { redirect: 'manual', ...init, headers: { cookie, ...init.headers } });
      for (const set of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(set)!;
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      const text = await res.text();
      return { status: res.status, headers: res.headers, body: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as any };
    }
    return {
      raw, cookies,
      post: (path: string, body: unknown = {}) => raw(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      link: (link: unknown, signal?: AbortSignal) => raw('/api/projects/github', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link }) }),
      zip: (file: Uint8Array<ArrayBuffer>, name = 'my shop.zip', field = 'file', kind = 'zip') => {
        const form = new FormData();
        form.append(field, new Blob([file]), name);
        return raw(`/api/projects/${kind}`, { method: 'POST', body: form });
      },
      /** Goes through the sign-in the way a browser does. */
      signIn: async (id: number, login = `user${id}`) => {
        github.person = { id, login };
        const to = new URL((await raw('/api/auth/github')).headers.get('location')!);
        return raw(`/api/auth/github/callback?code=abc&state=${to.searchParams.get('state')}`);
      },
    };
  }

  async function user() {
    const v = visitor();
    const res = await v.signIn(++lastId);
    if (!res.headers.get('location')?.endsWith('/')) throw new Error(`Sign-in failed: ${JSON.stringify(res.body)}`);
    return v;
  }
  return { asked, exchanges, github, visitor, user };
}
