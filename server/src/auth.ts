import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type CookieOptions, type Request, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Db } from './db.ts';
import { checkPassword, hashPassword } from './passwords.ts';
import { UserError } from './user-error.ts';

export interface GitHubApp {
  clientId: string;
  clientSecret: string;
}

export interface User {
  id: string;
  name: string;
  /** Someone without an account. They and their projects are deleted after a day. */
  guest: boolean;
}

interface Options {
  db: Db;
  get: typeof fetch;
  /** Without it, people can only use an email and password, or no account. */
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
const HOURS = 30 * 24;
const GUEST_HOURS = 24;

const credentials = z.object({
  email: z.string('Enter your email address.').trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address.')),
  password: z.string('Enter a password.').min(8, 'Use at least 8 characters for the password.').max(200, 'Use at most 200 characters for the password.'),
});
function readCredentials(body: unknown) {
  const { data, error } = credentials.safeParse(Array.isArray(body) || !body ? {} : body);
  if (!data) throw new UserError(400, error.issues[0].message);
  return data;
}

const sha256 = (text: string) => createHash('sha256').update(text);
const hashToken = (token: string) => sha256(token).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const same = (a: string, b: string) => timingSafeEqual(sha256(a).digest(), sha256(b).digest());

const readCookie = (req: Request, name: string) =>
  req.headers.cookie?.split('; ').find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

async function findUser(db: Db, req: Request): Promise<User | undefined> {
  const token = readCookie(req, SESSION);
  if (!token) return undefined;
  const { rows } = await db.query<User>(
    `SELECT u.id, u.name, u.guest_until IS NOT NULL AS guest FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)]);
  return rows[0];
}

/** Blocks the request unless it comes from a known person or guest, and puts them in res.locals.user. */
export function requireUser(db: Db): RequestHandler {
  return async (req, res, next) => {
    res.locals.user = await findUser(db, req);
    if (!res.locals.user) throw new UserError(401, 'Log in first.');
    next();
  };
}

/** Deletes guests whose day is over, with their projects. */
export const removeOldGuests = (db: Db) => db.query('DELETE FROM users WHERE guest_until < now()');

export function authRoutes({ db, get, github, appUrl, secureCookies, authLimit }: Options) {
  const router = express.Router();
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' };
  const callback = `${appUrl}/api/auth/github/callback`;
  /** These two addresses are opened by the browser itself, so problems are shown on the web page. */
  const goBack = (res: Response, problem: 'expired' | 'cancelled' | 'failed' | 'off' | 'busy') => res.redirect(`${appUrl}/login?signin=${problem}`);
  const limits = { windowMs: 15 * 60_000, limit: authLimit, standardHeaders: 'draft-8', legacyHeaders: false } as const;
  const limiter = rateLimit({ ...limits, handler: (_req, res) => goBack(res, 'busy') });
  const message = { error: 'Too many tries. Wait 15 minutes.' };
  const passwordLimiter = rateLimit({ ...limits, message });
  const guestLimiter = rateLimit({ ...limits, message });

  /** Signs someone in on this browser. What they added as a guest before comes with them. */
  async function startSession(req: Request, res: Response, userId: string, hours = HOURS) {
    const token = random();
    const old = readCookie(req, SESSION);
    await db.transaction(async (tx) => {
      const { rows: [guest] } = await tx.query<{ id: string }>(
        `SELECT u.id FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now() AND u.guest_until IS NOT NULL FOR UPDATE OF u`, [hashToken(old ?? '')]);
      if (guest) {
        await tx.query('UPDATE projects SET user_id = $1 WHERE user_id = $2', [userId, guest.id]);
        await tx.query('DELETE FROM users WHERE id = $1', [guest.id]);
      }
      await tx.query('DELETE FROM sessions WHERE expires_at < now() OR token_hash = $1', [hashToken(old ?? '')]);
      await tx.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))', [hashToken(token), userId, hours]);
    });
    res.cookie(SESSION, token, { ...cookie, maxAge: hours * 60 * 60_000 });
  }

  /** What the page can offer to people who aren't signed in. */
  router.get('/options', (_req, res) => {
    res.json({ github: !!github });
  });

  /** Lets someone use the app without an account. Asking again gives the same guest. */
  router.post('/guest', guestLimiter, async (req, res) => {
    let user = await findUser(db, req);
    if (!user) {
      await removeOldGuests(db);
      const { rows } = await db.query<User>("INSERT INTO users (name, guest_until) VALUES ('Guest', now() + make_interval(hours => $1)) RETURNING id, name, true AS guest", [GUEST_HOURS]);
      user = rows[0];
      await startSession(req, res, user.id, GUEST_HOURS);
    }
    res.json({ name: user.name, guest: user.guest });
  });

  router.post('/signup', passwordLimiter, async (req, res) => {
    const { email, password } = readCredentials(req.body);
    const { rows: [user] } = await db.query<User>('INSERT INTO users (email, name, password_hash) VALUES ($1, $1, $2) ON CONFLICT (email) DO NOTHING RETURNING id, name', [email, await hashPassword(password)]);
    if (!user) throw new UserError(409, 'That email already has an account. Log in instead.');
    await startSession(req, res, user.id);
    res.status(201).json({ name: user.name, guest: false });
  });

  // Checked when the email is unknown, so both cases take equally long and nobody can tell them apart.
  const noPassword = hashPassword(random());
  router.post('/login', passwordLimiter, async (req, res) => {
    const { email, password } = readCredentials(req.body);
    const { rows: [user] } = await db.query<User & { hash: string }>('SELECT id, name, password_hash AS hash FROM users WHERE email = $1', [email]);
    const right = await checkPassword(password, user?.hash ?? await noPassword);
    if (!user || !right) throw new UserError(401, 'Wrong email or password.');
    await startSession(req, res, user.id);
    res.json({ name: user.name, guest: false });
  });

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
    await startSession(req, res, user.id);
    res.redirect(`${appUrl}/`);
  });

  router.post('/logout', async (req, res) => {
    const token = readCookie(req, SESSION);
    if (token) {
      const { rows: [old] } = await db.query<{ id: string }>('DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id AS id', [hashToken(token)]);
      // There's no way back in for a guest, so their projects are deleted right away.
      if (old) await db.query('DELETE FROM users WHERE id = $1 AND guest_until IS NOT NULL', [old.id]);
    }
    res.clearCookie(SESSION, cookie);
    res.status(204).end();
  });

  router.get('/me', requireUser(db), (_req, res) => {
    const { name, guest }: User = res.locals.user;
    res.json({ name, guest });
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
