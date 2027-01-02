import { useId, useRef, useState } from 'react';
import { messageOf } from './api.ts';

/** Turns the link of a document on and off, and shows it for copying. */
export function Share({ token, answers, guest, turn, close }: { token: string | null; answers: boolean; guest: boolean; turn: (on: boolean) => Promise<void>; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();

  async function change(on: boolean) {
    setBusy(true);
    setProblem('');
    setCopied(false);
    try {
      await turn(on);
    } catch (err) {
      setProblem(messageOf(err));
    }
    setBusy(false);
  }

  async function copy() {
    field.current?.select();
    setProblem('');
    setCopied(false);
    try {
      await navigator.clipboard.writeText(field.current!.value);
      setCopied(true);
    } catch {
      setProblem("The link couldn't be copied by itself. It is selected, so you can copy it with your keyboard.");
    }
  }

  return (
    <section className="share" aria-labelledby={`${id}title`}>
      <h3 id={`${id}title`}>{token ? 'This document is shared' : 'Share with a link'}</h3>
      <p>Anyone with the link can read and download this document, without an account.{answers && ' That includes your answers in it.'} They always see the newest version, also after you change it. They can't open your project or its other documents.</p>
      {guest && <p>You don't have an account, so the link stops working when your project is deleted after a day.</p>}
      {['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && <p>This app runs on your own computer, so the link only works there.</p>}
      {token && (
        <div className="copy">
          <label htmlFor={id}>Link</label>
          <input id={id} ref={field} readOnly value={`${location.origin}/shared/${token}`} onFocus={(e) => e.target.select()} />
          <button className="button" autoFocus onClick={copy}>Copy</button>
          <span role="status">{copied && 'Copied'}</span>
        </div>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="actions">
        {token ? <button key="off" className="link" disabled={busy} onClick={() => change(false)}>Switch the link off</button> : <button key="on" className="button" autoFocus disabled={busy} onClick={() => change(true)}>Create the link</button>}
        <button className="link" onClick={close}>Close</button>
      </p>
    </section>
  );
}
