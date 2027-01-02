import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, messageOf, type User } from './api.ts';

/** Opens the ready-made example. Without an account, the person becomes a guest. */
export function ExampleButton({ user, onUser }: { user: User | null; onUser: (user: User) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const go = useNavigate();

  async function open() {
    setBusy(true);
    setProblem('');
    try {
      // Asked again for guests too, because their day may be over.
      const me = user && !user.guest ? user : await api.guest();
      const { id } = await api.example();
      onUser(me);
      go(`/projects/${id}`);
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="try">
      <button className="button" onClick={open} disabled={busy}>Open an example</button>
      <span className="small">A real project, with all its documents already written.</span>
      <p role="status" className="status">{busy && 'Opening the example…'}</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </div>
  );
}
