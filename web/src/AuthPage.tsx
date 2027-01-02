import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, messageOf, type Options, type User } from './api.ts';
import { PasswordField } from './PasswordField.tsx';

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
  const [options, setOptions] = useState<Options>();
  const { title, button, other, to, link } = TEXTS[mode];

  useEffect(() => {
    document.title = `${title} · Code docs`;
    // Without an answer the extras stay hidden, and the form still works.
    api.options().then(setOptions, () => {});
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
        <PasswordField isNew={mode === 'signup'} note={options?.reset === 'off' && "A forgotten password can't be replaced on this site yet, so save it somewhere."} />
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="button" disabled={busy}>{button}</button>
      </form>
      {mode === 'login' && options && options.reset !== 'off' && <p><Link to="/forgot">Forgot your password?</Link></p>}
      {options?.github && <a className="button plain" href="/api/auth/github">Continue with GitHub</a>}
      <p>{other} <Link to={to}>{link}</Link></p>
      {!guest && <p>Or <Link to="/">use it without an account</Link>.</p>}
    </main>
  );
}
