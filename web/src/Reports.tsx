import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MAX_ABOUT, READERS, type Kind, type Reader } from '../../server/src/documents/readers.ts';
import { readerName, report } from '../../server/src/documents/report.ts';
import { api, messageOf, type Progress, type Project, type SavedDocument } from './api.ts';
import { DocumentView } from './DocumentView.tsx';
import type { Open } from './ProjectPage.tsx';

const LENGTHS: [Kind, string, string][] = [['summary', 'Summary', 'A few sentences'], ['report', 'Report', 'Several parts, with tables and pictures that fit the reader'], ['paper', 'Technical paper', 'The long version, with an abstract, numbered figures and tables, and sources']];
const nameOf = (d: SavedDocument) => d.kind === 'paper' ? 'Technical paper' : `${d.kind === 'summary' ? 'Summary' : 'Report'} for ${readerName(d).replace(/^(A|An|Someone)\b/, (w) => w.toLowerCase())}`;

/** Summaries, reports and papers. First it asks which one, and who it is for. */
export function Reports({ project, selected, select, open }: { project: Project; selected?: string; select: (id?: string) => void; open: Open }) {
  const [list, setList] = useState<SavedDocument[]>();
  const [progress, setProgress] = useState<Progress>();
  const [problem, setProblem] = useState('');
  const waiting = list?.some((d) => d.status === 'waiting') ?? false;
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
  const error = problem && <p className="problem" role="alert">{problem}</p>;
  if (!list || !progress) return error || <p>Loading…</p>;
  if (selected) {
    return (
      <div className="reports">
        <p><Link to="?view=reports">All reports</Link></p>
        {error}
        {current ? <Shown key={current.id} project={project} document={current} open={open} again={() => write(current)} remove={() => remove(current.id)} /> : <p>This report doesn't exist anymore.</p>}
      </div>
    );
  }
  return (
    <div className="reports">
      {error}
      {!progress.available ? <p>No AI is set up on this server, so it can't write reports. The overview works without one.</p>
        : progress.waiting > 0 ? <p role="status">The AI is still reading the files. You can ask for a report when it's finished.</p>
        : !progress.done ? <p>Reports are made from facts about your code, so the AI has to read it first. <Link to="?view=explained">Start that under “In words”</Link>.</p>
        : <Ask write={write} />}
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
        <legend>How long?</legend>
        <div className="choices">
          {LENGTHS.map(([k, name, detail]) => <label key={k}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /><span><b>{name}</b> {detail}</span></label>)}
        </div>
      </fieldset>
      {kind === 'paper' ? <p>A paper is written for someone technical who doesn't know the project, like a teacher or a reviewer.</p> : (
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
      <div><button className="button" disabled={sending}>{{ summary: 'Write the summary', report: 'Write the report', paper: 'Write the paper' }[kind]}</button></div>
    </form>
  );
}

function Shown({ project, document: d, open, again, remove }: { project: Project; document: SavedDocument; open: Open; again: () => void; remove: () => void }) {
  const doc = useMemo(() => d.content && report(project, d, d.content), [project, d.content]);
  const actions = <p className="actions"><button className="link" onClick={again}>Write it again</button> <button className="link" onClick={remove}>Delete it</button></p>;
  if (d.status === 'waiting') return <><h2>{nameOf(d)}</h2><p role="status">This is being written, and every sentence is checked. It usually takes {d.kind === 'paper' ? 'a few minutes' : 'less than a minute'}. You can leave this page in the meantime.</p></>;
  if (!doc) return <><h2>{nameOf(d)}</h2><p>This could not be written.</p>{actions}</>;
  return (
    <>
      <h2>{nameOf(d)}</h2>
      {!d.content!.sections.length && <p>No sentence passed the checks, so there is no text. It can help to choose another reader, or to let the AI read more files.</p>}
      <DocumentView doc={doc} name={`${project.name}-${d.kind}${d.kind === 'paper' ? '' : `-${d.reader}`}`} open={open} />
      {actions}
    </>
  );
}
