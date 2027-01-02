import { PgBoss } from 'pg-boss';
import type { Ai } from './ai.ts';
import type { Db } from './db.ts';
import type { CodeMap } from './map/index.ts';
import { readSavedFile, worthReading } from './reader.ts';
import { UserError } from './user-error.ts';
import { writeSavedDocument, type Order } from './writer.ts';

const READ = 'read-file';
const GAVE_UP = 'read-file-gave-up';
const WRITE = 'write-document';
const WRITE_GAVE_UP = 'write-document-gave-up';
/** For one version of the code. */
const MAX_DOCUMENTS = 30;

interface FileJob {
  fileId: string;
}

interface DocumentJob {
  documentId: string;
}

export interface Jobs {
  /** Reads the files of a project's newest version that weren't read yet, or that failed before. */
  readProject(projectId: string): Promise<void>;
  /** Writes a document, or writes it again if it exists. Returns its id. */
  writeDocument(projectId: string, order: Order): Promise<string>;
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
  for (const queue of [GAVE_UP, WRITE_GAVE_UP]) await boss.createQueue(queue);
  const settings = { retryLimit: 3, retryDelay, retryBackoff: retryDelay > 0, heartbeatSeconds: 30 };
  for (const [queue, deadLetter] of [[READ, GAVE_UP], [WRITE, WRITE_GAVE_UP]]) {
    // A paper asks the AI more than a hundred times.
    const own = { ...settings, deadLetter, expireInSeconds: (queue === WRITE ? 60 : 10) * 60 };
    await boss.createQueue(queue, own);
    await boss.updateQueue(queue, own);
  }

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
  await boss.work<DocumentJob>(WRITE, { localConcurrency: atOnce, pollingIntervalSeconds: 1 }, async ([job]) => {
    try {
      await writeSavedDocument(db, ai, job.data.documentId, job.signal);
    } catch (err) {
      console.error(`Document ${job.data.documentId} could not be written:`, err);
      throw err;
    }
  });
  await boss.work<DocumentJob>(WRITE_GAVE_UP, { pollingIntervalSeconds: 1 }, async ([job]) => {
    await db.query(`UPDATE documents SET status = 'failed' WHERE id = $1 AND status = 'waiting'`, [job.data.documentId]);
  });
  // The queue's details are looked up once and remembered. Inside a transaction, the built-in database couldn't look them up.
  await boss.insert(READ, []);
  await boss.insert(WRITE, []);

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
    writeDocument: (projectId, { kind, reader, about = '' }) => db.transaction(async (tx) => {
      // Locks the version, so two requests at the same moment can't both take the last place.
      const { rows: [snapshot] } = await tx.query<{ id: string }>('SELECT id FROM snapshots WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE', [projectId]);
      if (!snapshot) throw new UserError(404, 'Project not found.');
      const { rows: [files] } = await tx.query<{ waiting: number; done: number }>(
        `SELECT count(*) FILTER (WHERE status = 'waiting')::int AS waiting, count(*) FILTER (WHERE status = 'done')::int AS done FROM files WHERE snapshot_id = $1`, [snapshot.id]);
      if (files.waiting) throw new UserError(409, 'The files are still being read. Try again when that is finished.');
      if (!files.done) throw new UserError(409, 'The AI has to read the files first. You can start that under “In words”.');
      const { rows: documents } = await tx.query<{ id: string; status: string; same: boolean }>(
        'SELECT id, status, kind = $2 AND reader = $3 AND about = $4 AS same FROM documents WHERE snapshot_id = $1', [snapshot.id, kind, reader, about]);
      const old = documents.find((d) => d.same);
      if (old?.status === 'waiting') return old.id;
      if (!old && documents.length >= MAX_DOCUMENTS) throw new UserError(409, `This project has ${MAX_DOCUMENTS} documents, which is the limit. Delete one first.`);
      const { rows: [{ id }] } = await tx.query<{ id: string }>(
        `INSERT INTO documents (snapshot_id, kind, reader, about) VALUES ($1, $2, $3, $4)
         ON CONFLICT (snapshot_id, kind, reader, about) DO UPDATE SET status = 'waiting', content = NULL, edits = NULL, created_at = now() RETURNING id`, [snapshot.id, kind, reader, about]);
      await boss.insert(WRITE, [{ data: { documentId: id } }], { db: { executeSql: (sql, values) => tx.query(sql, values) } });
      return id;
    }),
    stop: () => boss.stop({ graceful: true, timeout: 20_000 }),
  };
}
