import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { downloadRepo, parseLink } from './github.ts';
import type { CodeMap } from './map/index.ts';
import { readZip, type Skipped } from './read-zip.ts';
import { runMap } from './run-map.ts';
import { UserError } from './user-error.ts';

const MAX_ZIP_MB = 50;

export interface Project {
  name: string;
  origin: 'github' | 'zip';
  repo?: string;
  /** The exact version that was read. */
  commit?: string;
  skipped: Skipped[];
  map: CodeMap;
}

interface Options {
  /** Replaced in tests, so they don't need the internet. */
  fetch?: typeof fetch;
  /** Projects read at the same time. More are asked to wait. */
  atOnce?: number;
  /** Seconds allowed for mapping one project. */
  mapSeconds?: number;
}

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

export function createApp({ fetch: get = fetch, atOnce = 3, mapSeconds }: Options = {}) {
  const app = express();
  app.disable('x-powered-by');

  let busy = 0;
  /** Each project can take a lot of memory, so only a few are read at once. The work stops when the person leaves. */
  const takeTurn: RequestHandler = (_req, res, next) => {
    if (busy >= atOnce) throw new UserError(503, 'Other projects are being read right now. Try again in a minute.');
    busy++;
    const left = new AbortController();
    res.locals.signal = left.signal;
    res.once('close', () => {
      busy--;
      left.abort();
    });
    next();
  };
  const receive = multer({ limits: { fileSize: MAX_ZIP_MB * 1024 * 1024, files: 1, fields: 0 } }).single('file');
  const upload: RequestHandler = (req, res, next) => receive(req, res, (err) => {
    next(err && !(err instanceof MulterError) ? new UserError(400, 'The upload was cut off. Try again.') : err);
  });

  app.post('/projects/github', takeTurn, express.json({ limit: '10kb' }), async (req, res) => {
    if (typeof req.body?.link !== 'string') throw new UserError(400, 'Paste a GitHub link.');
    const { signal } = res.locals;
    const repo = parseLink(req.body.link);
    const { files, skipped, comment } = await readZip(await downloadRepo(repo, get, signal));
    const map = await runMap(files, signal, mapSeconds);
    res.json({ name: repo.name, origin: 'github', repo: `${repo.owner}/${repo.name}`, commit: comment, skipped, map } satisfies Project);
  });

  app.post('/projects/zip', takeTurn, upload, async (req, res) => {
    if (!req.file) throw new UserError(400, 'Upload one ZIP file.');
    const { folder, files, skipped } = await readZip(req.file.buffer);
    const map = await runMap(files, res.locals.signal, mapSeconds);
    res.json({ name: folder ?? req.file.originalname.replace(/\.zip$/i, ''), origin: 'zip', skipped, map } satisfies Project);
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });
  app.use(handleError);
  return app;
}
