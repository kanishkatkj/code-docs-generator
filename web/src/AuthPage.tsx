import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, messageOf, type User } from './api.ts';

const PROBLEMS: Record<string, string> = {
  expired: 'That sign-in took too long or was started in another browser. Try again.',
  cancelled: 'You cancelled the sign-in on GitHub.',
  failed: 'GitHub could not confirm the sign-in. Try again.',
  off: "GitHub sign-in isn't set up on this server yet.",
  busy: 'Too many tries. Wait 15 minutes.',
};

const TEXTS = {
  login: { title: 'Log in', button: 'Log in', other: 'New here?', to: '/signup', link: 'Create an account' },
  signup: { title: 'Create an account', button: 'Create account', other: 'Already have an account?', to: '/login', link: 'Log in' },
};

export function AuthPage({ mode, guest, onUser }: { mode: 'login' | 'signup'; guest: boolean; onUser: (user: User) => void }) {
  const [params] = useSearchParams();
  const [problem, setProblem] = useState(PROBLEMS[params.get('signin') ?? ''] ?? '');
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [github, setGithub] = useState(false);
  const { title, button, other, to, link } = TEXTS[mode];

  useEffect(() => {
    document.title = `${title} · Code docs`;
    // Without an answer the button stays hidden, and the form still works.
    api.options().then((o) => setGithub(o.github), () => {});
  }, [title]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setProblem('');
    try {
      onUser(await api[mode](String(form.get('email')), String(form.get('password'))));
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <main className="page auth">
      <h1>{title}</h1>
      {guest && <p>The projects you added as a guest will move to your account.</p>}
      <form onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} minLength={8} required aria-describedby={mode === 'signup' ? 'rule' : undefined} /></label>
        {mode === 'signup' && <p id="rule" className="small">At least 8 characters. There's no way to reset a forgotten password yet, so save it somewhere.</p>}
        <label className="check"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />Show password</label>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="button" disabled={busy}>{button}</button>
      </form>
      {github && <a className="button plain" href="/api/auth/github">Continue with GitHub</a>}
      <p>{other} <Link to={to}>{link}</Link></p>
      {!guest && <p>Or <Link to="/">use it without an account</Link>.</p>}
    </main>
  );
}
