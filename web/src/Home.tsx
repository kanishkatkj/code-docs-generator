import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, messageOf, type Project, type ProjectInfo } from './api.ts';

const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' });

export function Home() {
  const [projects, setProjects] = useState<ProjectInfo[]>();
  const [problem, setProblem] = useState('');
  const [leaving, setLeaving] = useState<ProjectInfo>();

  useEffect(() => {
    document.title = 'Code docs';
    api.projects().then(setProjects, (err) => setProblem(messageOf(err)));
  }, []);

  return (
    <main className="page">
      <h1>Add a project</h1>
      <AddProject />
      <h2>Your projects</h2>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!projects && !problem && <p>Loading…</p>}
      {projects?.length === 0 && <p>None yet. Add one above, or try <code>github.com/hagopj13/node-express-boilerplate</code>.</p>}
      <ul className="projects">
        {projects?.map((p) => (
          <li key={p.id}>
            <Link to={`/projects/${p.id}`}>{p.name}</Link>
            <span>{p.repo ?? 'ZIP file'}, added {day.format(new Date(p.createdAt))}</span>
            <button onClick={() => setLeaving(p)} aria-label={`Delete ${p.name}`}>Delete</button>
          </li>
        ))}
      </ul>
      {leaving && (
        <DeleteDialog project={leaving} onClose={(deleted) => {
          if (deleted) setProjects((all) => all?.filter((p) => p.id !== leaving.id));
          setLeaving(undefined);
        }} />
      )}
    </main>
  );
}

function AddProject() {
  const [link, setLink] = useState('');
  const [reading, setReading] = useState('');
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const go = useNavigate();

  async function add(what: string, work: () => Promise<Project>) {
    setProblem('');
    setReading(what);
    try {
      go(`/projects/${(await work()).id}`);
    } catch (err) {
      setProblem(messageOf(err));
      setReading('');
    }
  }
  function addLink(e: FormEvent) {
    e.preventDefault();
    void add(link.trim(), () => api.addLink(link));
  }
  function addZip(file?: File) {
    if (!file || reading) return;
    if (!/\.zip$/i.test(file.name)) setProblem('Choose a ZIP file.');
    else void add(file.name, () => api.addZip(file));
  }

  return (
    <section
      className={over ? 'add over' : 'add'}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); addZip(e.dataTransfer.files[0]); }}
    >
      <form onSubmit={addLink}>
        <label htmlFor="link">Public GitHub link</label>
        <div className="row">
          <input id="link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://github.com/owner/project" required disabled={!!reading} autoComplete="off" spellCheck={false} />
          <button className="button" disabled={!!reading}>Add project</button>
        </div>
      </form>
      <p>
        Or <button className="link" disabled={!!reading} onClick={() => picker.current?.click()}>choose a ZIP file</button>, or drop one here.
        <input ref={picker} type="file" accept=".zip" hidden onChange={(e) => { addZip(e.target.files?.[0]); e.target.value = ''; }} />
      </p>
      <p role="status" className="status">{reading && `Reading ${reading}. This usually takes a few seconds.`}</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="small">
        The code is saved so it can be shown to you, and deleted when you delete the project. Files like <code>.env</code> are left out, and passwords and keys are hidden where
        they are recognised. Some can be missed, so remove real ones first.
      </p>
    </section>
  );
}

function DeleteDialog({ project, onClose }: { project: ProjectInfo; onClose: (deleted: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => dialog.current?.showModal(), []);

  async function remove() {
    setBusy(true);
    try {
      await api.remove(project.id);
      onClose(true);
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  }
  return (
    <dialog ref={dialog} onClose={() => onClose(false)} aria-labelledby="delete-title">
      <h2 id="delete-title">Delete {project.name}?</h2>
      <p>This deletes its map and the saved code. It can't be undone.</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="row">
        <button className="button plain" onClick={() => dialog.current?.close()}>Keep it</button>
        <button className="button danger" onClick={remove} disabled={busy}>Delete project</button>
      </div>
    </dialog>
  );
}
