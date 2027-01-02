import { useEffect, useState, type FormEvent } from 'react';
import { api, messageOf, type Account, type User } from './api.ts';
import { PasswordField } from './PasswordField.tsx';

export function AccountPage({ user, onDeleted }: { user: User; onDeleted: () => void }) {
  const [account, setAccount] = useState<Account>();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    document.title = 'Your account · Code docs';
    api.account().then(setAccount, (err) => setProblem(messageOf(err)));
  }, []);

  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const proof = String(new FormData(e.currentTarget).get('proof'));
    setBusy(true);
    setProblem('');
    try {
      await api.deleteAccount(proof);
      onDeleted();
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <main className="page auth">
      <h1>Your account</h1>
      {account && (
        <>
          <p className="name">{account.password ? 'You log in with' : 'You log in with GitHub as'} <b>{user.name}</b>.</p>
          <h2>Delete your account</h2>
          <p>This deletes your account{account.projects > 0 && ` and your ${account.projects === 1 ? 'project' : `${account.projects} projects`}, with the saved code and all documents. Links you shared stop working`}. It can't be undone.</p>
          {asking ? (
            <form onSubmit={remove}>
              {account.password
                ? <PasswordField name="proof" label="Your password, to be sure it's you" focus />
                : <label>Type {user.name} to confirm<input name="proof" autoComplete="off" autoCapitalize="none" spellCheck={false} required autoFocus /></label>}
              {problem && <p className="problem" role="alert">{problem}</p>}
              <div className="row">
                <button type="button" className="button plain" disabled={busy} onClick={() => { setAsking(false); setProblem(''); }}>Keep my account</button>
                <button className="button danger" disabled={busy}>Delete my account</button>
              </div>
            </form>
          ) : <div className="row"><button className="button danger" onClick={() => setAsking(true)}>Delete my account…</button></div>}
        </>
      )}
      {problem && !asking && <p className="problem" role="alert">{problem}</p>}
    </main>
  );
}
