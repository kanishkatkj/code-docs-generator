import { createHash } from 'node:crypto';
import type { Queries } from './db.ts';
import type { Mapped } from './map-worker.ts';
import type { Skipped } from './read-zip.ts';
import { UserError } from './user-error.ts';

const MAX_PROJECTS = 20;

export type New = Mapped & { userId: string; name: string; origin: 'github' | 'zip' | 'folder'; repo?: string; commit?: string; skipped: Skipped[]; example?: boolean };

export async function checkRoom(db: Queries, userId: string): Promise<void> {
  const { rows } = await db.query<{ count: number }>('SELECT count(*)::int AS count FROM projects WHERE user_id = $1', [userId]);
  if (rows[0].count >= MAX_PROJECTS) throw new UserError(409, `You have ${MAX_PROJECTS} projects, which is the limit. Delete one first.`);
}

/** Saves a project with its first version. Call it inside a transaction. */
export async function saveProject(tx: Queries, p: New): Promise<{ id: string; snapshotId: string }> {
  // Locks the person's row, so two uploads at the same moment can't both take the last place.
  const { rows } = await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [p.userId]);
  if (!rows.length) throw new UserError(401, 'You logged in while this was being read. Add the project again.');
  await checkRoom(tx, p.userId);
  const { rows: [project] } = await tx.query<{ id: string }>('INSERT INTO projects (user_id, name, origin, repo, example) VALUES ($1, $2, $3, $4, $5) RETURNING id', [p.userId, p.name, p.origin, p.repo ?? null, p.example ?? false]);
  const { rows: [snapshot] } = await tx.query<{ id: string }>(
    'INSERT INTO snapshots (project_id, commit_sha, map, skipped, hidden) VALUES ($1, $2, $3::text::json, $4::text::json, $5::text::json) RETURNING id',
    [project.id, p.commit || null, JSON.stringify(p.map), JSON.stringify(p.skipped), JSON.stringify(p.hidden)]);
  const contents = [...p.files.values()];
  await tx.query('INSERT INTO files (snapshot_id, path, content_hash, content) SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[])',
    [snapshot.id, [...p.files.keys()], contents.map((c) => createHash('sha256').update(c).digest('hex')), contents]);
  return { id: project.id, snapshotId: snapshot.id };
}
