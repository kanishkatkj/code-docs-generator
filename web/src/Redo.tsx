import { useId, useState, type FormEvent } from 'react';
import { textsOf, type Edits } from '../../server/src/documents/edits.ts';
import { canRedo, type Redo } from '../../server/src/documents/redo.ts';
import { MAX_ABOUT, type Written } from '../../server/src/documents/readers.ts';
import { messageOf } from './api.ts';

const nameOf = (title: string) => title || 'Main folder';

/** Names between backticks look like code, as in the document. */
const withCode = (sentences: string[]) => sentences.join(' ').split(/`([^`]+)`/).map((x, i) => (i % 2 ? <code key={i}>{x}</code> : x));

/** Asks which part to write again, and what it should be about. */
export function RedoForm({ written, edits, send, close }: { written: Written; edits: Edits | null; send: (order: { section: number; title: string; about: string }) => Promise<void>; close: () => void }) {
  const parts = written.sections.map((s, section) => ({ section, title: s.title, possible: canRedo(s) })).filter((p) => p.possible);
  const [chosen, setChosen] = useState(parts[0].section);
  const [about, setAbout] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const id = useId();
  const changed = !!edits && JSON.stringify(edits[chosen]) !== JSON.stringify(textsOf(written)[chosen]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setProblem('');
    try {
      await send({ section: chosen, title: written.sections[chosen].title, about });
      close();
    } catch (err) {
      setProblem(messageOf(err));
      setSending(false);
    }
  }

  return (
    <form className="share" aria-labelledby={`${id}title`} onSubmit={submit}>
      <h3 id={`${id}title`}>Write one part again</h3>
      <p>The other parts stay as they are. You see the old and the new text next to each other, and choose which one stays.</p>
      <div className="field">
        <label htmlFor={`${id}part`}>Part</label>
        <select id={`${id}part`} autoFocus value={chosen} onChange={(e) => setChosen(Number(e.target.value))}>
          {parts.map((p) => <option key={p.section} value={p.section}>{nameOf(p.title)}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}about`}>What do you want to read more about?</label>
        <input id={`${id}about`} maxLength={MAX_ABOUT} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="How passwords are stored" aria-describedby={`${id}hint`} />
        <p className="small" id={`${id}hint`}>If you leave this empty, the AI chooses other facts than last time.</p>
      </div>
      {changed && <p>You changed this part. The new text replaces your changes too, unless you go back.</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <p className="actions">
        <button className="button" disabled={sending}>Write this part again</button>
        <button type="button" className="link" disabled={sending} onClick={close}>Cancel</button>
      </p>
    </form>
  );
}

/** Says how it went, and lets the person go back. */
export function RedoState({ redo, title, old, now, keep }: { redo: Redo; title: string; old: string[] | null; now: string[]; keep: (keep: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const part = `“${nameOf(title)}”`;

  async function choose(to: boolean) {
    setBusy(true);
    setProblem('');
    try {
      await keep(to);
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <section className="share" aria-label="The part that was written again">
      <p role="status">{{
        waiting: `${part} is being written again. It usually takes less than a minute, and the old text stays until then.`,
        done: `${part} has a new text${redo.about && `, about: ${redo.about}`}. Which one do you want to keep?`,
        nothing: redo.about ? `There was no other checked sentence for ${part} about: ${redo.about}. The old text is still there. Other words may help, or another part.` : `The AI found no other checked sentence for ${part}, so the old text is still there.`,
        failed: `${part} could not be written again. The old text is still there.`,
      }[redo.status]}</p>
      {redo.status === 'done' && old && (
        <div className="compare">
          <div><h3>Old</h3><p>{old.length ? withCode(old) : 'This part was left out.'}</p></div>
          <div><h3>New</h3><p>{withCode(now)}</p></div>
        </div>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {redo.status !== 'waiting' && (
        <p className="actions">
          <button className={redo.status === 'done' ? 'button' : 'link'} disabled={busy} onClick={() => choose(true)}>{redo.status === 'done' ? 'Keep the new text' : 'OK'}</button>
          {redo.status === 'done' && <button className="link" disabled={busy} onClick={() => choose(false)}>Bring back the old text</button>}
        </p>
      )}
    </section>
  );
}
