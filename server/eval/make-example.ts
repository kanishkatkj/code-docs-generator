// Makes the ready-made example: reads a project with the real AI, writes its documents, and saves everything in example.json.gz.
// The AI's texts go in as they are. What is done stays in data/example, so a stopped run can go on.
// Usage: node --env-file=../.env eval/make-example.ts <GitHub link> [--again]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { chooseAi } from '../src/ai.ts';
import { migrate, openDb } from '../src/db.ts';
import type { Kind, Reader } from '../src/documents/readers.ts';
import { EXAMPLE, type Example } from '../src/example.ts';
import { startJobs } from '../src/jobs.ts';
import { addRepo } from '../src/projects.ts';

const ORDERS: [Kind, Reader][] = [
  ['handover', 'developer'], ['architecture', 'developer'], ['readme', 'developer'], ['paper', 'developer'],
  ['report', 'developer'], ['report', 'recruiter'], ['summary', 'plain'], ['summary', 'child'],
];

const SHOWN = ['summary plain', 'summary child', 'report recruiter', 'report developer', 'paper developer', 'readme developer', 'architecture developer', 'handover developer'];
const place = (d: { kind: string; reader: string }) => SHOWN.indexOf(`${d.kind} ${d.reader}`);

// After a change to how texts are written: --again keeps the facts and writes the documents again.
const again = process.argv.includes('--again');
const ai = chooseAi(process.env.AI_MODEL);
if (!ai) throw new Error('Set AI_MODEL to a model file.');
const db = await openDb(undefined, fileURLToPath(new URL('../../data/example', import.meta.url)));
await migrate(db);
const jobs = await startJobs(db, ai);

let { rows: [project] } = await db.query<{ id: string }>('SELECT id FROM projects');
if (!project) {
  const { rows: [user] } = await db.query<{ id: string }>("INSERT INTO users (email, name, password_hash) VALUES ('example@example.com', 'Example', '-') RETURNING id");
  project = { id: await addRepo({ db, get: fetch }, user.id, process.argv[2], AbortSignal.timeout(120_000)) };
}
const counts = async (table: string) => Object.fromEntries((await db.query<{ status: string; n: number }>(`SELECT status, count(*)::int AS n FROM ${table} GROUP BY status`)).rows.map((r) => [r.status, r.n]));
async function finished(table: string) {
  for (let last = ''; ; await wait(3000)) {
    const now = await counts(table);
    const line = `${new Date().toLocaleTimeString('en')} ${table} ${JSON.stringify(now)}`;
    if (line.slice(11) !== last) console.log(line);
    last = line.slice(11);
    if (!now.waiting) return now;
  }
}
await jobs.readProject(project.id);
if ((await finished('files')).failed) throw new Error('Some files could not be read. Run this again to try those again.');
if (again) await db.query('DELETE FROM documents');
const { rows: there } = await db.query<{ kind: string; reader: string }>("SELECT kind, reader FROM documents WHERE status <> 'failed'");
for (const [kind, reader] of ORDERS) {
  if (!there.some((d) => d.kind === kind && d.reader === reader)) await jobs.writeDocument(project.id, { kind, reader });
}
if ((await finished('documents')).failed) throw new Error('Some documents could not be written. Run this again to try those again.');

const { rows: [info] } = await db.query<Omit<Example, 'files' | 'documents'>>('SELECT p.name, p.repo, s.commit_sha AS "commit", s.skipped, s.hidden FROM projects p JOIN snapshots s ON s.project_id = p.id');
const { rows: files } = await db.query<Example['files'][number]>(
  `SELECT f.path, f.content, f.status, f.summary, f.tags, coalesce((
     SELECT json_agg(json_build_object('statement', a.statement, 'lines', json_build_array(e.line_start, e.line_end), 'quote', e.quote) ORDER BY e.line_start, a.id)
     FROM evidence e JOIN facts a ON a.id = e.fact_id WHERE e.file_id = f.id), '[]') AS facts FROM files f ORDER BY f.path`);
const { rows: documents } = await db.query<Example['documents'][number]>('SELECT kind, reader, content FROM documents ORDER BY created_at, id');
// The order on the page: short ones first, for people who are just looking.
documents.sort((a, b) => place(a) - place(b));
const packed = gzipSync(JSON.stringify({ ...info, files, documents } satisfies Example), { level: 9 });
writeFileSync(EXAMPLE, packed);
console.log(`${files.length} files, ${files.reduce((n, f) => n + f.facts.length, 0)} facts, ${documents.length} documents, ${Math.round(packed.length / 1024)} KB`);
await jobs.stop();
await db.close();
process.exit();
