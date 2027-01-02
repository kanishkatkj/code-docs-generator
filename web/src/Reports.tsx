import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { fileName, hasReader, MAX_ABOUT, READERS, type Kind, type Reader } from '../../server/src/documents/readers.ts';
import { textsOf } from '../../server/src/documents/edits.ts';
import { canRedo } from '../../server/src/documents/redo.ts';
import { readerName, report } from '../../server/src/documents/report.ts';
import { api, messageOf, type Progress, type Project, type SavedDocument } from './api.ts';
import { questions } from '../../server/src/documents/questions.ts';
import { DocumentView } from './DocumentView.tsx';
import { EditText } from './EditText.tsx';
import { Questions } from './Questions.tsx';
import { RedoForm, RedoState } from './Redo.tsx';
import { Share } from './Share.tsx';
import type { Open } from './ProjectPage.tsx';

const DOCUMENTS: Record<Kind, { name: string; detail: string; button: string; note?: string }> = {
  summary: { name: 'Summary', detail: 'A few sentences', button: 'Write the summary' },
  report: { name: 'Report', detail: 'Several parts, with tables and pictures that fit the reader', button: 'Write the report' },
  paper: { name: 'Technical paper', detail: 'The long version, with an abstract, numbered figures and tables, and sources', button: 'Write the paper', note: "A paper is written for someone technical who doesn't know the project, like a teacher or a reviewer." },
  readme: { name: 'README', detail: 'The first page of a project on GitHub: what it does and how to run it', button: 'Write the README', note: 'The commands come from your package.json and are never made up. Download it as Markdown, read it, and save it as README.md in your project.' },
  architecture: { name: 'Architecture overview', detail: 'The main parts, how they connect, and what happens during a request', button: 'Write the overview', note: 'It is written for developers who need to understand how the program is built.' },
  handover: { name: 'Handover guide', detail: 'For someone who takes over the work', button: 'Write the guide', note: "It ends with questions that only you can answer, like who owns an account. The app doesn't guess those." },
};
const nameOf = (d: SavedDocument) => !hasReader(d.kind) ? DOCUMENTS[d.kind].name : `${DOCUMENTS[d.kind].name} for ${readerName(d).replace(/^(A|An|Someone)\b/, (w) => w.toLowerCase())}`;

/** If the author's own answers are in this kind of document. The README only has the first one, and the overview the second. */
const showsAnswers = (kind: Kind, { map, answers }: Project) => (kind === 'readme' ? !!answers.problem : kind === 'architecture' ? !!answers.why : questions(map).some((q) => q.in.some((k) => k === kind) && answers[q.id]));

/** All documents the AI writes. First it asks which one, and for some of them who it is for. */
export function Reports({ project, guest, onAnswers, selected, select, open }: { project: Project; guest: boolean; onAnswers: (answers: Project['answers']) => void; selected?: string; select: (id?: string) => void; open: Open }) {
  const [list, setList] = useState<SavedDocument[]>();
  const [progress, setProgress] = useState<Progress>();
  const [problem, setProblem] = useState('');
  const waiting = list?.some((d) => d.status === 'waiting' || d.redo?.status === 'waiting') ?? false;
  const load = () => Promise.all([api.documents(project.id), api.progress(project.id)]).then(([d, p]) => { setList(d); setProgress(p); setProblem(''); }, (err) => setProblem(messageOf(err)));

  useEffect(() => { void load(); }, [project.id]);
  const busy = waiting || (progress?.waiting ?? 0) > 0;
  // Asks again while something is being written. A failed try is shown, and the next one may work.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [project.id, busy]);

  async function write(order: { kind: Kind; reader: Reader; about: string }) {
    setProblem('');
    try {
      const { id } = await api.write(project.id, order);
      await load();
      select(id);
    } catch (err) {
      setProblem(messageOf(err));
    }
  }

  async function remove(id: string) {
    try {
      await api.removeDocument(project.id, id);
      select();
      await load();
    } catch (err) {
      setProblem(messageOf(err));
    }
  }

  const current = list?.find((d) => d.id === selected);
  const asked = useMemo(() => questions(project.map), [project.map]);
  const answered = asked.filter((q) => project.answers[q.id]).length;
  const error = problem && <p className="problem" role="alert">{problem}</p>;
  if (!list || !progress) return error || <p>Loading…</p>;
  if (selected === 'questions') return <div className="reports"><Questions project={project} onAnswers={onAnswers} /></div>;
  if (selected) {
    return (
      <div className="reports">
        <p><Link to="?view=reports">All documents</Link></p>
        {error}
        {current ? <Shown key={current.id} project={project} guest={guest} ai={progress.available} document={current} open={open} redo={async (order) => { await api.redo(project.id, current.id, order); await load(); }} keep={async (keep) => { await api.keep(project.id, current.id, keep); await load(); }} again={() => write(current)} remove={() => remove(current.id)} save={async (edits) => { await api.edit(project.id, current.id, edits); await load(); }} share={async (on) => { await api.share(project.id, current.id, on); await load(); }} /> : <p>This document doesn't exist anymore.</p>}
      </div>
    );
  }
  return (
    <div className="reports">
      {error}
      {!progress.available ? <p>No AI is set up on this server, so it can't write documents. The overview works without one.</p>
        : progress.waiting > 0 ? <p role="status">The AI is still reading the files. You can ask for a document when it's finished.</p>
        : !progress.done ? <p>These documents are made from facts about your code, so the AI has to read it first. <Link to="?view=explained">Start that under “In words”</Link>.</p>
        : <Ask write={write} />}
      <section>
        <h2>Questions only you can answer</h2>
        <p>The code doesn't say why it was built or who to ask. You answered {answered} of {asked.length}. <Link to="?view=reports&report=questions">{answered ? 'See your answers' : 'Answer them'}</Link></p>
      </section>
      {list.length > 0 && (
        <section>
          <h2>Written so far</h2>
          <ul className="written">{list.map((d) => <li key={d.id}><Link to={`?view=reports&report=${d.id}`}>{nameOf(d)}</Link>{d.status !== 'done' && <span>{d.status === 'waiting' ? 'Being written' : "Didn't work"}</span>}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

function Ask({ write }: { write: (order: { kind: Kind; reader: Reader; about: string }) => Promise<void> }) {
  const [kind, setKind] = useState<Kind>('summary');
  const [reader, setReader] = useState<Reader>('developer');
  const [about, setAbout] = useState('');
  const [sending, setSending] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    await write({ kind, reader, about });
    setSending(false);
  }

  return (
    <form className="ask" onSubmit={send}>
      <fieldset>
        <legend>What do you need?</legend>
        <div className="choices">
          {(Object.keys(DOCUMENTS) as Kind[]).map((k) => <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /><span><b>{DOCUMENTS[k].name}</b> {DOCUMENTS[k].detail}</span></label>)}
        </div>
      </fieldset>
      {!hasReader(kind) ? <p>{DOCUMENTS[kind].note}</p> : (
        <fieldset>
          <legend>Who is it for?</legend>
          <div className="choices">
            {(Object.keys(READERS) as Reader[]).map((r) => (
              <label key={r}><input type="radio" name="reader" checked={reader === r} onChange={() => setReader(r)} /><span><b>{READERS[r].name}</b> {READERS[r].detail}</span></label>
            ))}
          </div>
          {reader === 'other' && (
            <div className="about">
              <label htmlFor="about">Who are they, and what do they know already?</label>
              <input id="about" required maxLength={MAX_ABOUT} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="My teacher, who knows Python but not web apps" />
            </div>
          )}
        </fieldset>
      )}
      <div><button className="button" disabled={sending}>{DOCUMENTS[kind].button}</button></div>
    </form>
  );
}

function Shown({ project, guest, ai, redo, keep, document: d, open, again, remove, save, share }: { project: Project; guest: boolean; /** If an AI is set up. */ ai: boolean; redo: (order: { section: number; title: string; about: string }) => Promise<void>; keep: (keep: boolean) => Promise<void>; document: SavedDocument; open: Open; again: () => void; remove: () => void; save: (edits: SavedDocument['edits']) => Promise<void>; share: (on: boolean) => Promise<void> }) {
  const doc = useMemo(() => d.content && report(project, d, d.content, d.edits), [project, d.content, d.edits]);
  const [editing, setEditing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const busy = d.redo?.status === 'waiting';
  // Both would delete what the person changed, so they ask first.
  const [losing, setLosing] = useState<'again' | 'remove'>();
  const actions = losing ? (
    <p key="losing" className="actions" role="alert">Your changes to this text will be lost. <button className="link" onClick={() => { setLosing(undefined); (losing === 'again' ? again : remove)(); }}>{losing === 'again' ? 'Write it again anyway' : 'Delete it anyway'}</button> <button className="link" autoFocus onClick={() => setLosing(undefined)}>Keep my text</button></p>
  ) : (
    <p className="actions">
      {!!d.content?.sections.length && !busy && <button className="link" onClick={() => setEditing(true)}>Edit the text</button>}
      {ai && !busy && !choosing && d.content?.sections.some(canRedo) && <button className="link" onClick={() => setChoosing(true)}>Write one part again</button>}
      {doc && !sharing && <button className="link" onClick={() => setSharing(true)}>{d.share ? 'Shared with a link' : 'Share with a link'}</button>}
      {(d.kind === 'handover' || d.kind === 'paper') && <Link to="?view=reports&report=questions">Answer the open questions</Link>}
      <button className="link" onClick={d.edits ? () => setLosing('again') : again}>Write all of it again</button>
      <button className="link" onClick={d.edits ? () => setLosing('remove') : remove}>Delete it</button>
    </p>
  );
  if (d.status === 'waiting') return <><h2>{nameOf(d)}</h2><p role="status">This is being written, and every sentence is checked. It usually takes {hasReader(d.kind) ? 'less than a minute' : 'a few minutes'}. You can leave this page in the meantime.</p></>;
  if (!doc) return <><h2>{nameOf(d)}</h2><p>This could not be written.</p>{actions}</>;
  if (editing) return <><h2>{nameOf(d)}</h2><EditText written={d.content!} edits={d.edits} save={save} close={() => setEditing(false)} /></>;
  return (
    <>
      <h2>{nameOf(d)}</h2>
      {actions}
      {choosing && <RedoForm written={d.content!} edits={d.edits} send={redo} close={() => setChoosing(false)} />}
      {d.redo && <RedoState redo={d.redo} title={d.content!.sections[d.redo.section].title} old={d.old} now={(d.edits ?? textsOf(d.content!))[d.redo.section]} keep={keep} />}
      {sharing && <Share token={d.share} guest={guest} answers={showsAnswers(d.kind, project)} turn={share} close={() => setSharing(false)} />}
      {!d.content!.sections.length && <p>No sentence passed the checks, so there is no text. It can help to choose another reader, or to let the AI read more files.</p>}
      <DocumentView doc={doc} name={fileName(project.name, d)} open={open} />
    </>
  );
}
