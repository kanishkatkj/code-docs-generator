import { PgBoss } from 'pg-boss';
import type { Ai } from './ai.ts';
import type { Db } from './db.ts';
import type { CodeMap } from './map/index.ts';
import { readSavedFile, worthReading } from './reader.ts';

const READ = 'read-file';
const GAVE_UP = 'read-file-gave-up';

interface FileJob {
  fileId: string;
}

export interface Jobs {
  /** Reads the files of a project's newest version that weren't read yet, or that failed before. */
  readProject(projectId: string): Promise<void>;
  stop(): Promise<void>;
  boss: PgBoss;
}

/**
 * The background work. Jobs are kept in the database, so they survive a restart. If the server dies
 * in the middle of a job, its heartbeat stops and another try starts.
 */
export async function startJobs(db: Db, ai: Ai, { atOnce = ai.atOnce, retryDelay = 5 } = {}): Promise<Jobs> {
  const boss = new PgBoss({ ...db.forJobs, superviseIntervalSeconds: 15, monitorIntervalSeconds: 15 });
  boss.on('error', (err) => console.error('Job queue:', err));
  await boss.start();
  // After the last try, a job moves to the second queue. That also covers tries that ended in a crash.
  await boss.createQueue(GAVE_UP);
  const settings = { deadLetter: GAVE_UP, retryLimit: 3, retryDelay, retryBackoff: retryDelay > 0, expireInSeconds: 10 * 60, heartbeatSeconds: 30 };
  await boss.createQueue(READ, settings);
  await boss.updateQueue(READ, settings);

  await boss.work<FileJob>(READ, { localConcurrency: atOnce, burstWhenBatchFull: true, pollingIntervalSeconds: 1 }, async ([job]) => {
    try {
      await readSavedFile(db, ai, job.data.fileId, job.signal);
    } catch (err) {
      console.error(`File ${job.data.fileId} could not be read:`, err);
      throw err;
    }
  });
  await boss.work<FileJob>(GAVE_UP, { pollingIntervalSeconds: 1 }, async ([job]) => {
    await db.query(`UPDATE files SET status = 'failed' WHERE id = $1 AND status = 'waiting'`, [job.data.fileId]);
  });
  // The queue's details are looked up once and remembered. Inside a transaction, the built-in database couldn't look them up.
  await boss.insert(READ, []);

  return {
    boss,
    readProject: (projectId) => db.transaction(async (tx) => {
      const { rows: [snapshot] } = await tx.query<{ id: string; map: CodeMap }>('SELECT id, map FROM snapshots WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1', [projectId]);
      if (!snapshot) return;
      const { rows: files } = await tx.query<{ path: string; content: string }>(`SELECT path, content FROM files WHERE snapshot_id = $1 AND status IN ('new', 'failed')`, [snapshot.id]);
      const { rows } = await tx.query<{ id: string; status: string }>(
        `UPDATE files SET status = CASE WHEN path = ANY($2::text[]) THEN 'waiting' ELSE 'left out' END WHERE snapshot_id = $1 AND status IN ('new', 'failed') RETURNING id, status`,
        [snapshot.id, [...worthReading(files, snapshot.map, ai.maxLength)]]);
      const waiting = rows.filter((r) => r.status === 'waiting');
      // In the same transaction, so a file can't be waiting without a job, or the other way round.
      if (waiting.length) await boss.insert(READ, waiting.map((f) => ({ data: { fileId: f.id } })), { db: { executeSql: (sql, values) => tx.query(sql, values) } });
    }),
    stop: () => boss.stop({ graceful: true, timeout: 20_000 }),
  };
}
