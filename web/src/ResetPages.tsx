import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, messageOf, type Options, type User } from './api.ts';
import { PasswordField } from './PasswordField.tsx';

/** Asks for the email with a link for a new password. */
export function ForgotPage() {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [reset, setReset] = useState<Options['reset']>();

  useEffect(() => {
    document.title = 'Forgot your password? · Code docs';
    api.options().then((o) => setReset(o.reset), () => {});
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    setBusy(true);
    setProblem('');
    try {
      await api.forgot(email);
      setSentTo(email);
    } catch (err) {
      setProblem(messageOf(err));
    }
    setBusy(false);
  }

  return (
    <main className="page auth">
      <h1>Forgot your password?</h1>
      <div role="status" className="status">
        {sentTo && (reset === 'terminal'
          ? <p>No email service is set up, so nothing was sent. If {sentTo} has an account, the link is in the terminal where this app is running. It works for an hour.</p>
          : <p>If {sentTo} has an account, an email is on its way. The link in it works for an hour. If you can't find it, look in your spam folder.</p>)}
      </div>
      {sentTo ? <p><button className="link" onClick={() => setSentTo('')}>Use another email</button></p> : (
        <form onSubmit={submit}>
          <p>Enter your email, and you'll get a link to choose a new one.</p>
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="button" disabled={busy}>Send the link</button>
        </form>
      )}
      <p>Signed up with GitHub? Then you have no password here. <Link to="/login">Back to log in</Link></p>
    </main>
  );
}

/** Opened from the link in the email. The part after # proves that the person got it. */
export function ResetPage({ onUser }: { onUser: (user: User) => void }) {
  const [token] = useState(() => location.hash.slice(1));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  useEffect(() => { document.title = 'Choose a new password · Code docs'; }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get('password'));
    setBusy(true);
    setProblem('');
    try {
      onUser(await api.reset(token, password));
      navigate('/', { replace: true });
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <main className="page auth">
      <h1>Choose a new password</h1>
      {token ? (
        <form onSubmit={submit}>
          <p>You'll be logged out on your other devices.</p>
          <PasswordField label="New password" isNew />
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="button" disabled={busy}>Save and log in</button>
        </form>
      ) : <p>This link is incomplete. Copy the whole link from the email, or ask for a new one.</p>}
      {(!token || problem) && <p><Link to="/forgot">Ask for a new link</Link></p>}
    </main>
  );
}
