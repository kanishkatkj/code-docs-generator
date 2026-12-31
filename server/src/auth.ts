import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type CookieOptions, type Request, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Db } from './db.ts';
import { UserError } from './user-error.ts';

export interface GitHubApp {
  clientId: string;
  clientSecret: string;
}

export interface User {
  id: string;
  name: string;
}

interface Options {
  db: Db;
  get: typeof fetch;
  /** Without it, nobody can sign in. */
  github?: GitHubApp;
  /** The address people use to open the app. */
  appUrl: string;
  secureCookies: boolean;
  /** Sign-in steps allowed per address every 15 minutes. */
  authLimit: number;
}

// Cookies on localhost are shared by every app there, so the names say which app they belong to.
const SESSION = 'docs_session';
const SIGN_IN = 'docs_sign_in';
const DAYS = 30;

const sha256 = (text: string) => createHash('sha256').update(text);
const hashToken = (token: string) => sha256(token).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const same = (a: string, b: string) => timingSafeEqual(sha256(a).digest(), sha256(b).digest());

const readCookie = (req: Request, name: string) =>
  req.headers.cookie?.split('; ').find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

/** Blocks the request unless someone is signed in, and puts them in res.locals.user. */
export function requireUser(db: Db): RequestHandler {
  return async (req, res, next) => {
    const token = readCookie(req, SESSION);
    const { rows } = token
      ? await db.query<User>('SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()', [hashToken(token)])
      : { rows: [] };
    if (!rows[0]) throw new UserError(401, 'Sign in first.');
    res.locals.user = rows[0];
    next();
  };
}

export function authRoutes({ db, get, github, appUrl, secureCookies, authLimit }: Options) {
  const router = express.Router();
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' };
  const callback = `${appUrl}/api/auth/github/callback`;
  /** These two addresses are opened by the browser itself, so problems are shown on the web page. */
  const goBack = (res: Response, problem: 'expired' | 'cancelled' | 'failed' | 'off' | 'busy') => res.redirect(`${appUrl}/?signin=${problem}`);
  const limiter = rateLimit({ windowMs: 15 * 60_000, limit: authLimit, standardHeaders: 'draft-8', legacyHeaders: false, handler: (_req, res) => goBack(res, 'busy') });

  router.get('/github', limiter, (_req, res) => {
    if (!github) return goBack(res, 'off');
    // GitHub sends the state back, which proves that this browser started the sign-in.
    // The verifier proves that whoever uses GitHub's code is whoever asked for it.
    const state = random();
    const verifier = random();
    res.cookie(SIGN_IN, `${state}.${verifier}`, { ...cookie, maxAge: 10 * 60_000 });
    const url = new URL('https://github.com/login/oauth/authorize');
    url.search = new URLSearchParams({
      client_id: github.clientId, redirect_uri: callback, state,
      code_challenge: sha256(verifier).digest('base64url'), code_challenge_method: 'S256',
    }).toString();
    res.redirect(url.href);
  });

  router.get('/github/callback', limiter, async (req, res) => {
    if (!github) return goBack(res, 'off');
    const [state, verifier] = readCookie(req, SIGN_IN)?.split('.') ?? [];
    res.clearCookie(SIGN_IN, cookie);
    if (!state || !verifier || typeof req.query.state !== 'string' || !same(state, req.query.state)) {
      return goBack(res, 'expired');
    }
    if (typeof req.query.code !== 'string') return goBack(res, 'cancelled');
    const person = await askGitHub(get, github, req.query.code, verifier, callback);
    if (!person) return goBack(res, 'failed');

    const { rows: [user] } = await db.query<User>(
      `INSERT INTO users (github_id, name) VALUES ($1, $2)
       ON CONFLICT (github_id) DO UPDATE SET name = excluded.name RETURNING id, name`, [person.id, person.login]);
    const token = random();
    await db.query('DELETE FROM sessions WHERE expires_at < now()');
    await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))', [hashToken(token), user.id, DAYS]);
    res.cookie(SESSION, token, { ...cookie, maxAge: DAYS * 24 * 60 * 60_000 });
    res.redirect(`${appUrl}/`);
  });

  router.post('/logout', async (req, res) => {
    const token = readCookie(req, SESSION);
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
    res.clearCookie(SESSION, cookie);
    res.status(204).end();
  });

  router.get('/me', requireUser(db), (_req, res) => {
    res.json({ name: res.locals.user.name });
  });

  return router;
}

/** Finds out who is signing in, or nothing if GitHub doesn't confirm it. GitHub's token is used once here and never saved. */
async function askGitHub(get: typeof fetch, app: GitHubApp, code: string, verifier: string, callback: string): Promise<{ id: number; login: string } | undefined> {
  try {
    const signal = AbortSignal.timeout(15_000);
    const answer = await get('https://github.com/login/oauth/access_token', {
      method: 'POST', signal, headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, code, redirect_uri: callback, code_verifier: verifier }),
    });
    // GitHub answers 200 even when it refuses, with the reason in the body.
    const { access_token: token, error } = await answer.json() as { access_token?: string; error?: string };
    if (!token) throw new Error(`GitHub refused the code: ${error ?? answer.status}`);
    const res = await get('https://api.github.com/user', {
      signal, headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'user-agent': 'code-docs' },
    });
    const person = await res.json() as { id?: unknown; login?: unknown };
    if (!res.ok || !Number.isSafeInteger(person.id) || typeof person.login !== 'string') throw new Error(`GitHub answered ${res.status} for the user`);
    return person as { id: number; login: string };
  } catch (err) {
    console.error('Sign-in failed:', err);
    return undefined;
  }
}
