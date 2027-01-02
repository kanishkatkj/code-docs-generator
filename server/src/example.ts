import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type { Db } from './db.ts';
import type { Kind, Reader, Written } from './documents/readers.ts';
import type { CodeMap } from './map/index.ts';
import type { Skipped } from './read-zip.ts';
import { runMap } from './run-map.ts';
import { saveProject } from './save.ts';
import type { Hidden } from './secrets.ts';

/** A project that was read and written about before, so people can look around without adding anything. */
export interface Example {
  name: string;
  repo: string;
  commit: string;
  skipped: Skipped[];
  hidden: Hidden[];
  files: { path: string; content: string; status: 'done' | 'left out'; summary: string | null; tags: string[]; facts: { statement: string; lines: [number, number]; quote: string }[] }[];
  documents: { kind: Kind; reader: Reader; content: Written }[];
}

/** Made by eval/make-example.ts. */
export const EXAMPLE = new URL('../example.json.gz', import.meta.url);

type Loaded = Example & { code: Map<string, string>; map: CodeMap };
const loaded = new Map<string, Promise<Loaded>>();

/** Read once and kept. The map isn't in the file but made here, so it always fits the newest version of the app. */
export function loadExample(from = EXAMPLE): Promise<Loaded> {
  let example = loaded.get(from.href);
  if (!example) {
    example = (async () => {
      const saved = JSON.parse((await promisify(gunzip)(await readFile(from))).toString()) as Example;
      const code = new Map(saved.files.map((f) => [f.path, f.content]));
      return { ...saved, code, map: (await runMap(code, new AbortController().signal)).map };
    })();
    loaded.set(from.href, example);
    example.catch(() => loaded.delete(from.href));
  }
  return example;
}

/** Copies the example into someone's projects, or finds the copy they already have. */
export async function openExample(db: Db, userId: string, from?: URL): Promise<string> {
  const { name, repo, commit, skipped, hidden, files, documents, code, map } = await loadExample(from);
  return db.transaction(async (tx) => {
    // Locks the person's row, so two clicks don't make two copies.
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    const { rows: [old] } = await tx.query<{ id: string }>('SELECT id FROM projects WHERE user_id = $1 AND example ORDER BY created_at LIMIT 1', [userId]);
    if (old) return old.id;
    const { id, snapshotId } = await saveProject(tx, { userId, name, origin: 'github', repo, commit, skipped, hidden, files: code, map, example: true });
    await tx.query(
      `UPDATE files f SET status = x.status, summary = x.summary, tags = x.tags
       FROM json_to_recordset($2::text::json) AS x(path text, status text, summary text, tags text[]) WHERE f.snapshot_id = $1 AND f.path = x.path`,
      [snapshotId, JSON.stringify(files.map(({ path, status, summary, tags }) => ({ path, status, summary, tags })))]);
    const facts = JSON.stringify(files.flatMap((f) => f.facts.map((x) => ({ id: randomUUID(), path: f.path, statement: x.statement, first: x.lines[0], last: x.lines[1], quote: x.quote }))));
    await tx.query('INSERT INTO facts (id, project_id, statement) SELECT id, $1, statement FROM json_to_recordset($2::text::json) AS x(id uuid, statement text)', [id, facts]);
    await tx.query(
      `INSERT INTO evidence (fact_id, file_id, line_start, line_end, quote) SELECT x.id, f.id, x.first, x.last, x.quote
       FROM json_to_recordset($2::text::json) AS x(id uuid, path text, first int, last int, quote text) JOIN files f ON f.snapshot_id = $1 AND f.path = x.path`, [snapshotId, facts]);
    // The newest is listed first, so each one is a bit older than the one before.
    await tx.query(
      `INSERT INTO documents (snapshot_id, kind, reader, status, content, created_at) SELECT $1, x.kind, x.reader, 'done', x.content, now() - x.place * interval '1 millisecond'
       FROM json_to_recordset($2::text::json) AS x(kind text, reader text, content json, place int)`, [snapshotId, JSON.stringify(documents.map((d, place) => ({ ...d, place })))]);
    return id;
  });
}
