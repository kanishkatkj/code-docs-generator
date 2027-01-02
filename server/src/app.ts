import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { MulterError } from 'multer';
import { authRoutes, requireUser, type GitHubApp } from './auth.ts';
import type { Db } from './db.ts';
import type { Jobs } from './jobs.ts';
import type { Mailer } from './mail.ts';
import { MAX_ZIP_MB, projectRoutes } from './projects.ts';
import { sharedRoutes } from './shared.ts';
import { UserError } from './user-error.ts';

interface Options {
  db: Db;
  github?: GitHubApp;
  mailer?: Mailer;
  appUrl?: string;
  production?: boolean;
  /** Replaced in tests, so they don't need the internet. */
  fetch?: typeof fetch;
  atOnce?: number;
  mapSeconds?: number;
  authLimit?: number;
  addLimit?: number;
  /** Replaced in tests. */
  example?: URL;
  /** Shared documents one address can open per minute. */
  sharedLimit?: number;
  jobs?: Pick<Jobs, 'readProject' | 'writeDocument' | 'rewriteSection'>;
  /** Folder with the built web page. */
  webDir?: string;
}

/** Refuses changes that a browser sends from another website. */
const sameOriginOnly: RequestHandler = (req, res, next) => {
  const { origin, host } = req.headers;
  const safe = req.method === 'GET' || req.method === 'HEAD';
  if (safe || !origin || URL.parse(origin)?.host === host) next();
  else res.status(403).json({ error: 'Request blocked.' });
};

const handleError: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.destroyed) return; // The person left, so nobody is waiting for an answer.
  if (res.headersSent) return next(err);
  if (err instanceof UserError) {
    res.status(err.status).json({ error: err.message });
  } else if (err instanceof MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? `This ZIP is over ${MAX_ZIP_MB} MB. Leave out node_modules and try again.` : 'Upload one ZIP file.' });
  } else if (err.status >= 400 && err.status < 500) {
    res.status(err.status).json({ error: 'The request could not be read.' });
  } else {
    console.error('Request failed:', err);
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
};

export function createApp({ db, github, mailer, appUrl = 'http://localhost:3001', production = false, fetch: get = fetch, atOnce = 3, mapSeconds, authLimit = 30, addLimit = 30, sharedLimit = 60, example, jobs, webDir }: Options) {
  const app = express();
  app.disable('x-powered-by');
  // Behind one hosting proxy, this gives the rate limiter the visitor's real address.
  if (production) app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    // The page only runs its own scripts, and other websites can't show it inside theirs.
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    });
    next();
  });
  app.use(sameOriginOnly);
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // A link is only for the people it was sent to, so search engines shouldn't list it.
  app.use(['/shared', '/api/shared'], (_req, res, next) => {
    res.set('X-Robots-Tag', 'noindex');
    next();
  });
  app.use(express.json({ limit: '10kb' }));
  app.use('/api/auth', authRoutes({ db, get, github, mailer, appUrl, secureCookies: production, authLimit }));
  app.use('/api/projects', requireUser(db), projectRoutes({ db, get, atOnce, addLimit, mapSeconds, example, jobs }));
  app.use('/api/shared', sharedRoutes({ db, sharedLimit }));
  if (webDir && existsSync(webDir)) {
    app.use(express.static(webDir));
    // Addresses like /projects/… are pages inside the web app.
    app.get(/^\/(?!api\/|assets\/)/, (_req, res) => res.sendFile(path.join(webDir, 'index.html')));
  }
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });
  app.use(handleError);
  return app;
}
