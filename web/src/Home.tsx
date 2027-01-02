import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AddProject } from './AddProject.tsx';
import { api, messageOf, type ProjectInfo, type User } from './api.ts';
import { ExampleButton } from './ExampleButton.tsx';

const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'long', year: 'numeric' });

export function Home({ user, onUser }: { user: User; onUser: (user: User) => void }) {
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
      <AddProject user={user} onUser={onUser} />
      <h2>Your projects</h2>
      {user.guest && <p className="warning">You're a guest, so these are only in this browser and are deleted after a day. <Link to="/signup">Create an account</Link> to keep them.</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!projects && !problem && <p>Loading…</p>}
      {projects?.length === 0 && <><p>None yet. Add one above, or look around in an example first.</p><ExampleButton user={user} onUser={onUser} /></>}
      <ul className="projects">
        {projects?.map((p) => (
          <li key={p.id}>
            <Link to={`/projects/${p.id}`}>{p.name}</Link>
            <span>{p.example && 'Ready-made example, '}{p.repo ?? (p.origin === 'folder' ? 'Folder' : 'ZIP file')}, added {day.format(new Date(p.createdAt))}</span>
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
