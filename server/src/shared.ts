import express from 'express';
import { rateLimit } from 'express-rate-limit';
import type { Db } from './db.ts';
import type { Edits } from './documents/edits.ts';
import type { Document } from './documents/overview.ts';
import type { Answers } from './documents/questions.ts';
import { fileName, type Kind, type Reader, type Written } from './documents/readers.ts';
import { report } from './documents/report.ts';
import type { CodeMap } from './map/types.ts';
import { UserError } from './user-error.ts';

/** What someone with a link gets. */
export interface SharedDocument {
  /** For the files they can download. */
  name: string;
  document: Document;
}

interface Row {
  name: string;
  repo: string | null;
  commit: string | null;
  map: CodeMap;
  kind: Kind;
  reader: Reader;
  about: string;
  status: string;
  content: Written | null;
  edits: Edits | null;
  answers: Answers;
}

/**
 * Documents for people with a link, who don't need an account. The document is put together here instead of in the browser,
 * so they only get what it shows: not the whole code map, other answers, or sentences that the owner took out.
 */
export function sharedRoutes({ db, sharedLimit }: { db: Db; sharedLimit: number }) {
  const router = express.Router();
  // Putting a long document together takes some work, and anyone can ask for it.
  router.use(rateLimit({ windowMs: 60_000, limit: sharedLimit, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many tries. Wait a minute and try again.' } }));

  router.get('/:token', async (req, res) => {
    const { rows: [row] } = /^[\w-]{43}$/.test(req.params.token) ? await db.query<Row>(
      `SELECT p.name, p.repo, s.commit_sha AS "commit", s.map, d.kind, d.reader, d.about, d.status, d.content, d.edits,
         coalesce((SELECT json_object_agg(a.question, a.answer) FROM answers a WHERE a.project_id = p.id), '{}') AS answers
       FROM documents d JOIN snapshots s ON s.id = d.snapshot_id JOIN projects p ON p.id = s.project_id JOIN users u ON u.id = p.user_id
       WHERE d.share_token = $1 AND (u.guest_until IS NULL OR u.guest_until > now())`, [req.params.token]) : { rows: [] };
    if (!row) throw new UserError(404, "This link doesn't work. It may have been switched off. Ask the person who sent it to you for a new one.");
    if (!row.content) throw new UserError(409, 'This document is being written again and has no text right now. Try again in a few minutes.');
    const shared: SharedDocument = { name: fileName(row.name, row), document: report(row, row, row.content, row.edits) };
    res.json(shared);
  });
  return router;
}
