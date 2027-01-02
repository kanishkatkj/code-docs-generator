import { randomBytes } from 'node:crypto';
import express, { type Request, type RequestHandler, type Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import multer, { MulterError } from 'multer';
import { z } from 'zod';
import type { Db } from './db.ts';
import { MAX_LENGTH, MAX_SENTENCES, textsOf, type Edits } from './documents/edits.ts';
import { MAX_ANSWER, questions, type Answers } from './documents/questions.ts';
import type { Redo } from './documents/redo.ts';
import { hasReader, KINDS, MAX_ABOUT, READERS, type Kind, type Reader, type Written } from './documents/readers.ts';
import { openExample } from './example.ts';
import { downloadRepo, parseLink } from './github.ts';
import type { Jobs } from './jobs.ts';
import type { CodeMap } from './map/index.ts';
import { readZip, type Skipped } from './read-zip.ts';
import { runMap } from './run-map.ts';
import { checkRoom, saveProject, type New } from './save.ts';
import { hideSecrets, type Hidden } from './secrets.ts';
import { UserError } from './user-error.ts';

export const MAX_ZIP_MB = 50;

/** A project in a list. */
export interface ProjectInfo {
  id: string;
  name: string;
  origin: 'github' | 'zip' | 'folder';
  repo: string | null;
  /** The ready-made one. */
  example: boolean;
  createdAt: string;
}

export interface Project extends ProjectInfo {
  /** The exact version that was read. */
  commit: string | null;
  skipped: Skipped[];
  /** Where keys and passwords were replaced by stars. */
  hidden: Hidden[];
  map: CodeMap;
  /** To questions the code can't answer. */
  answers: Answers;
}

interface Options {
  db: Db;
  get: typeof fetch;
  /** Projects read at the same time. More are asked to wait. */
  atOnce: number;
  /** Projects one person can add per hour. */
  addLimit: number;
  /** Seconds allowed for mapping one project. */
  mapSeconds?: number;
  /** The file with the ready-made example. */
  example?: URL;
  /** Without it, files can't be read by the AI. */
  jobs?: Pick<Jobs, 'readProject' | 'writeDocument' | 'rewriteSection'>;
}

/** How many files the AI has read. */
export interface Progress {
  /** Off when no AI is set up. */
  available: boolean;
  new: number;
  waiting: number;
  done: number;
  failed: number;
  leftOut: number;
}

/** A document about the whole project. */
export interface SavedDocument {
  id: string;
  kind: Kind;
  reader: Reader;
  /** The reader in the user's own words. */
  about: string;
  status: 'waiting' | 'done' | 'failed';
  content: Written | null;
  /** What the person changed in it. */
  edits: Edits | null;
  /** The section that was written again last, until the person keeps it or takes it back. */
  redo: Redo | null;
  /** The sentences of that section from before, for comparing. */
  old: string[] | null;
  /** The secret part of its link, if it is shared. */
  share: string | null;
}

/** One line, because line breaks could start something new in a Markdown file. */
const oneLine = (max: number) => z.string().transform((s) => s.replaceAll('\0', '').replace(/\s+/g, ' ').trim()).pipe(z.string().max(max));
const Changes = z.object({ edits: z.array(z.array(oneLine(MAX_LENGTH)).max(MAX_SENTENCES)).max(50).transform((all) => all.map((s) => s.filter(Boolean))).nullable() });
const Section = z.object({ section: z.int().min(0).max(50), title: z.string().max(1000), about: oneLine(MAX_ABOUT).default('') });
const AnswerList = z.object({ answers: z.record(z.string(), oneLine(MAX_ANSWER)) });

/** These texts are made for showing to others, so a key in them would spread. */
function refuseSecrets(texts: string[]): void {
  if (hideSecrets(new Map([['', texts.join('\n')]])).hidden.length) throw new UserError(400, 'This looks like it has a password or key in it. Write down where it is kept instead.');
}

const Order = z.object({
  kind: z.enum(KINDS),
  reader: z.enum(Object.keys(READERS) as [Reader, ...Reader[]]),
  about: z.string().transform((s) => s.replaceAll('\0', '').replace(/\s+/g, ' ').trim()).pipe(z.string().max(MAX_ABOUT)).default(''),
});

const INFO = 'p.id, p.name, p.origin, p.repo, p.example, p.created_at AS "createdAt"';

/** All routes here need `requireUser` before them. Every query asks for the person's own projects only. */
export function projectRoutes({ db, get, atOnce, addLimit, mapSeconds, example, jobs }: Options) {
  const router = express.Router();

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
  const limiter = rateLimit({
    windowMs: 60 * 60_000, limit: addLimit, standardHeaders: 'draft-8', legacyHeaders: false, 
    // Anyone can become a new guest, so guests are counted by their address instead.
    keyGenerator: (req, res) => (res.locals.user.guest ? ipKeyGenerator(req.ip ?? '') : res.locals.user.id),
    message: { error: 'You added a lot of projects. Try again in an hour.' },
  });
  // Checked before the download as well as when saving, so nobody waits for nothing.
  const hasRoom: RequestHandler = async (_req, res, next) => {
    await checkRoom(db, res.locals.user.id);
    next();
  };
  const receive = multer({ defParamCharset: 'utf8', limits: { fileSize: MAX_ZIP_MB * 1024 * 1024, files: 1, fields: 0 } }).single('file');
  const upload: RequestHandler = (req, res, next) => receive(req, res, (err) => {
    next(err && !(err instanceof MulterError) ? new UserError(400, 'The upload was cut off. Try again.') : err);
  });

  router.post('/github', limiter, hasRoom, takeTurn, async (req, res) => {
    if (typeof req.body?.link !== 'string') throw new UserError(400, 'Paste a GitHub link.');
    const { signal, user } = res.locals;
    const id = await addRepo({ db, get, mapSeconds }, user.id, req.body.link, signal);
    res.status(201).json(await find(db, user.id, id));
  });

  /** Gives the person their own copy of the ready-made example, so they can change everything in it. */
  router.post('/example', limiter, async (_req, res) => {
    res.json({ id: await openExample(db, res.locals.user.id, example) });
  });

  /** The web page packs a chosen folder into a ZIP, so both are read the same way. */
  const addZip = (origin: 'zip' | 'folder'): RequestHandler => async (req, res) => {
    if (!req.file) throw new UserError(400, 'Upload one ZIP file.');
    const { signal, user } = res.locals;
    const { folder, files, skipped } = await readZip(req.file.buffer, origin === 'folder');
    const mapped = await runMap(files, signal, mapSeconds);
    const name = (folder ?? req.file.originalname.replace(/\.zip$/i, '')).replaceAll('\0', '').slice(0, 200) || 'Project';
    const id = await save(db, { ...mapped, userId: user.id, name, origin, skipped });
    res.status(201).json(await find(db, user.id, id));
  };
  router.post('/zip', limiter, hasRoom, takeTurn, upload, addZip('zip'));
  router.post('/folder', limiter, hasRoom, takeTurn, upload, addZip('folder'));

  router.get('/', async (_req, res) => {
    const { rows } = await db.query<ProjectInfo>(`SELECT ${INFO} FROM projects p WHERE p.user_id = $1 ORDER BY p.created_at DESC`, [res.locals.user.id]);
    res.json(rows);
  });

  router.param('id', (_req, _res, next, id: string) => {
    next(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? undefined : new UserError(404, 'Project not found.'));
  });

  router.get('/:id', async (req, res) => {
    const project = await find(db, res.locals.user.id, req.params.id);
    if (!project) throw new UserError(404, 'Project not found.');
    res.json(project);
  });

  /** One file of the newest version, as it was saved. */
  router.get('/:id/file', async (req, res) => {
    const { rows } = await db.query<{ content: string }>(
      `SELECT f.content FROM files f JOIN snapshots s ON s.id = f.snapshot_id JOIN projects p ON p.id = s.project_id
       WHERE p.id = $1 AND p.user_id = $2 AND f.path = $3 ORDER BY s.created_at DESC LIMIT 1`, [req.params.id, res.locals.user.id, String(req.query.path ?? '').replaceAll('\0', '')]);
    if (!rows[0]) throw new UserError(404, 'File not found.');
    res.json(rows[0]);
  });

  const progress = async (userId: string, id: string): Promise<Progress> => {
    const { rows } = await db.query<{ status: string; count: number }>(
      `SELECT f.status, count(*)::int AS count FROM files f WHERE f.snapshot_id = (
         SELECT s.id FROM snapshots s JOIN projects p ON p.id = s.project_id WHERE p.id = $1 AND p.user_id = $2 ORDER BY s.created_at DESC LIMIT 1
       ) GROUP BY f.status`, [id, userId]);
    if (!rows.length) throw new UserError(404, 'Project not found.');
    const of = (status: string) => rows.find((r) => r.status === status)?.count ?? 0;
    return { available: !!jobs, new: of('new'), waiting: of('waiting'), done: of('done'), failed: of('failed'), leftOut: of('left out') };
  };

  router.get('/:id/progress', async (req, res) => {
    res.json(await progress(res.locals.user.id, req.params.id));
  });

  /** Starts reading the files with the AI. A step of its own, because it sends code to the AI and can cost money. */
  router.post('/:id/read', async (req, res) => {
    await progress(res.locals.user.id, req.params.id); // Stops here if the project isn't theirs.
    if (!jobs) throw new UserError(503, "Reading files with AI isn't set up on this server.");
    await jobs.readProject(req.params.id);
    res.status(202).json(await progress(res.locals.user.id, req.params.id));
  });

  /** What is known about each file that was read, with the lines that prove it. */
  router.get('/:id/facts', async (req, res) => {
    const { rows } = await db.query(
      `SELECT f.path AS file, f.summary, f.tags, coalesce((
         SELECT json_agg(json_build_object('id', a.id, 'statement', a.statement, 'lines', json_build_array(e.line_start, e.line_end), 'quote', e.quote) ORDER BY e.line_start, a.id)
         FROM evidence e JOIN facts a ON a.id = e.fact_id WHERE e.file_id = f.id), '[]') AS facts
       FROM files f WHERE f.status = 'done' AND f.snapshot_id = (
         SELECT s.id FROM snapshots s JOIN projects p ON p.id = s.project_id WHERE p.id = $1 AND p.user_id = $2 ORDER BY s.created_at DESC LIMIT 1
       ) ORDER BY f.path`, [req.params.id, res.locals.user.id]);
    if (!rows.length) await progress(res.locals.user.id, req.params.id);
    res.json(rows);
  });

  /** The documents of the newest version. The page needs all of them for its list, and they are small. */
  const documents = async (userId: string, id: string): Promise<SavedDocument[]> => (await db.query<Omit<SavedDocument, 'old'> & { before: { content: Written; edits: Edits | null } | null }>(
    `SELECT d.id, d.kind, d.reader, d.about, d.status, d.content, d.edits, d.redo, d.before, d.share_token AS share FROM documents d WHERE d.snapshot_id = (
       SELECT s.id FROM snapshots s JOIN projects p ON p.id = s.project_id WHERE p.id = $1 AND p.user_id = $2 ORDER BY s.created_at DESC LIMIT 1
     ) ORDER BY d.created_at DESC, d.id`, [id, userId])).rows.map(({ before, ...d }) => ({ ...d, old: before && d.redo ? (before.edits ?? textsOf(before.content))[d.redo.section] : null }));

  router.get('/:id/documents', async (req, res) => {
    await progress(res.locals.user.id, req.params.id);
    res.json(await documents(res.locals.user.id, req.params.id));
  });

  router.post('/:id/documents', async (req, res) => {
    await progress(res.locals.user.id, req.params.id); // Stops here if the project isn't theirs.
    const order = Order.safeParse(req.body);
    if (!order.success) throw new UserError(400, 'Choose what to write and who it is for.');
    const { kind, about } = order.data;
    const reader = hasReader(kind) ? order.data.reader : 'developer';
    if (reader === 'other' && !about) throw new UserError(400, 'Describe in a few words who it is for.');
    if (!jobs) throw new UserError(503, "Writing with AI isn't set up on this server.");
    const id = await jobs.writeDocument(req.params.id, { kind, reader, about: reader === 'other' ? about : '' });
    res.status(202).json({ id });
  });

  /** Saves what the person changed in a text, or takes all changes back with null. */
  router.put('/:id/documents/:document', async (req, res) => {
    const changes = Changes.safeParse(req.body);
    if (!changes.success) throw new UserError(400, `A sentence can have up to ${MAX_LENGTH} characters, and a part up to ${MAX_SENTENCES} sentences.`);
    const { edits } = changes.data;
    await db.transaction(async (tx) => {
      const { rows: [row] } = await tx.query<{ status: string; content: Written; redo: Redo | null }>(
        `SELECT d.status, d.content, d.redo FROM documents d JOIN snapshots s ON s.id = d.snapshot_id JOIN projects p ON p.id = s.project_id
         WHERE d.id::text = $1 AND p.id = $2 AND p.user_id = $3 FOR UPDATE OF d`, [req.params.document, req.params.id, res.locals.user.id]);
      if (!row) throw new UserError(404, 'Document not found.');
      if (row.status !== 'done' || (edits && edits.length !== row.content.sections.length)) throw new UserError(409, 'This text was written again in the meantime. Load the page again to see the new one.');
      if (row.redo?.status === 'waiting') throw new UserError(409, 'A part of this text is being written again. Save your changes when that is finished.');
      const before = textsOf(row.content);
      // Only the person's own words. The AI's were made from code that has its keys hidden already.
      if (edits) refuseSecrets(edits.flatMap((s, i) => s.filter((x) => !before[i].includes(x))));
      const same = !edits || JSON.stringify(edits) === JSON.stringify(before);
      await tx.query('UPDATE documents SET edits = $2::text::json, redo = NULL, before = NULL WHERE id::text = $1', [req.params.document, same ? null : JSON.stringify(edits)]);
    });
    res.status(204).end();
  });

  /** Writes one section again, about something the person names or with other facts. */
  router.post('/:id/documents/:document/redo', async (req, res) => {
    await progress(res.locals.user.id, req.params.id); // Stops here if the project isn't theirs.
    const order = Section.safeParse(req.body);
    if (!order.success) throw new UserError(400, `Choose a part. What it should be about can have up to ${MAX_ABOUT} characters.`);
    if (!jobs) throw new UserError(503, "Writing with AI isn't set up on this server.");
    await jobs.rewriteSection(req.params.id, req.params.document, order.data);
    res.status(202).end();
  });

  /** Keeps the new section, or brings back the text from before. */
  router.put('/:id/documents/:document/redo', async (req, res) => {
    if (typeof req.body?.keep !== 'boolean') throw new UserError(400, 'Choose which text to keep.');
    const back = req.body.keep ? '' : `content = d.before->'content', edits = CASE WHEN json_typeof(d.before->'edits') = 'array' THEN d.before->'edits' END, `;
    const { rows } = await db.query(
      `UPDATE documents d SET ${back}redo = NULL, before = NULL FROM snapshots s, projects p
       WHERE d.id::text = $1 AND s.id = d.snapshot_id AND p.id = s.project_id AND p.id = $2 AND p.user_id = $3 AND d.status = 'done' AND d.redo->>'status' ${req.body.keep ? "<> 'waiting'" : "= 'done'"} RETURNING d.id`,
      [req.params.document, req.params.id, res.locals.user.id]);
    if (!rows.length) throw new UserError(409, 'This is not possible anymore. Load the page again to see the newest text.');
    res.status(204).end();
  });

  /** Changes the link of one document. Switched off and on again, it gets a new one, so the old link stays dead. */
  const setShare = async (req: Request<{ id: string; document: string }>, res: Response, value: string, token: string[] = []) => {
    const { rows } = await db.query<{ share: string | null }>(
      `UPDATE documents d SET share_token = ${value} FROM snapshots s, projects p
       WHERE d.id::text = $1 AND s.id = d.snapshot_id AND p.id = s.project_id AND p.id = $2 AND p.user_id = $3 RETURNING d.share_token AS share`,
      [req.params.document, req.params.id, res.locals.user.id, ...token]);
    if (!rows[0]) throw new UserError(404, 'Document not found.');
    return rows[0].share;
  };

  /** Makes a link that anyone can open. Asking again gives the same one. */
  router.post('/:id/documents/:document/share', async (req, res) => {
    res.json({ share: await setShare(req, res, 'coalesce(d.share_token, $4)', [randomBytes(32).toString('base64url')]) });
  });

  router.delete('/:id/documents/:document/share', async (req, res) => {
    await setShare(req, res, 'NULL');
    res.status(204).end();
  });

  /** Saves answers to questions the code can't answer. An empty one is deleted, and ones that aren't sent stay. */
  router.put('/:id/answers', async (req, res) => {
    const project = await find(db, res.locals.user.id, req.params.id);
    if (!project) throw new UserError(404, 'Project not found.');
    const list = AnswerList.safeParse(req.body);
    if (!list.success) throw new UserError(400, `An answer can have up to ${MAX_ANSWER} characters.`);
    const known = new Set(questions(project.map).map((q) => q.id));
    const answers = Object.entries(list.data.answers);
    if (answers.some(([id]) => !known.has(id))) throw new UserError(400, 'This question does not exist.');
    refuseSecrets(answers.map(([, a]) => a));
    await db.transaction(async (tx) => {
      for (const [id, answer] of answers) {
        if (answer) await tx.query('INSERT INTO answers (project_id, question, answer) VALUES ($1, $2, $3) ON CONFLICT (project_id, question) DO UPDATE SET answer = excluded.answer', [project.id, id, answer]);
        else await tx.query('DELETE FROM answers WHERE project_id = $1 AND question = $2', [project.id, id]);
      }
    });
    res.json((await find(db, res.locals.user.id, req.params.id))?.answers ?? {});
  });

  router.delete('/:id/documents/:document', async (req, res) => {
    const { rows } = await db.query(
      `DELETE FROM documents d USING snapshots s, projects p WHERE d.id::text = $1 AND s.id = d.snapshot_id AND p.id = s.project_id AND p.id = $2 AND p.user_id = $3 RETURNING d.id`,
      [req.params.document, req.params.id, res.locals.user.id]);
    if (!rows.length) throw new UserError(404, 'Document not found.');
    res.status(204).end();
  });

  /** Deletes the project with all of its code. */
  router.delete('/:id', async (req, res) => {
    const { rows } = await db.query('DELETE FROM projects WHERE id = $1 AND user_id = $2 RETURNING id', [req.params.id, res.locals.user.id]);
    if (!rows.length) throw new UserError(404, 'Project not found.');
    res.status(204).end();
  });

  return router;
}

/** Downloads a public project from GitHub and saves it for this person. */
export async function addRepo({ db, get, mapSeconds }: Pick<Options, 'db' | 'get' | 'mapSeconds'>, userId: string, link: string, signal: AbortSignal): Promise<string> {
  const { owner, name, ref } = parseLink(link);
  const { files, skipped, comment } = await readZip(await downloadRepo({ owner, name, ref }, get, signal));
  const mapped = await runMap(files, signal, mapSeconds);
  return save(db, { ...mapped, userId, name, origin: 'github', repo: `${owner}/${name}`, commit: comment, skipped });
}

const save = (db: Db, project: New) => db.transaction(async (tx) => (await saveProject(tx, project)).id);

/** A project with its newest version. */
async function find(db: Db, userId: string, id: string): Promise<Project | undefined> {
  const { rows } = await db.query<Project>(
    `SELECT ${INFO}, s.commit_sha AS "commit", s.skipped, s.hidden, s.map,
       coalesce((SELECT json_object_agg(a.question, a.answer) FROM answers a WHERE a.project_id = p.id), '{}') AS answers FROM projects p JOIN snapshots s ON s.project_id = p.id
     WHERE p.id = $1 AND p.user_id = $2 ORDER BY s.created_at DESC LIMIT 1`, [id, userId]);
  return rows[0];
}
