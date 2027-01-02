import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MAX_LENGTH, MAX_SENTENCES, textsOf, type Edits } from '../../server/src/documents/edits.ts';
import type { Written } from '../../server/src/documents/readers.ts';
import { messageOf } from './api.ts';

interface Line {
  key: number;
  text: string;
}

/** Changes a text sentence by sentence, so the ones that stay the same keep their proof. */
export function EditText({ written, edits, save, close }: { written: Written; edits: Edits | null; save: (edits: Edits | null) => Promise<void>; close: () => void }) {
  const next = useRef(0);
  const line = (text: string): Line => ({ key: next.current++, text });
  const [parts, setParts] = useState(() => (edits ?? textsOf(written)).map((s) => s.map(line)));
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const added = useRef<number>(undefined);

  // The browser asks before it closes a page with changes that aren't saved.
  useEffect(() => {
    if (!changed) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [changed]);

  function change(part: number, to: (lines: Line[]) => Line[]) {
    setChanged(true);
    setParts((all) => all.map((lines, i) => (i === part ? to(lines) : lines)));
  }

  async function send(to: Edits | null) {
    setSaving(true);
    setProblem('');
    try {
      await save(to);
      close();
    } catch (err) {
      setProblem(messageOf(err));
      setSaving(false);
    }
  }

  return (
    <form className="edit" onSubmit={(e: FormEvent) => { e.preventDefault(); void send(parts.map((lines) => lines.map((l) => l.text))); }}>
      <p>You can change what the AI wrote. Tables and diagrams come from the code, so they stay as they are. A sentence you change loses its number, because nobody has checked it against the code.</p>
      {written.sections.map((s, i) => {
        const title = s.title || 'Main folder';
        const checked = new Set(s.sentences.map((x) => x.text));
        return (
          <fieldset key={i}>
            <legend>{title}</legend>
            {parts[i].map((l, n) => (
              <div className="sentence" key={l.key}>
                <textarea aria-label={`${title}, sentence ${n + 1}`} rows={2} maxLength={MAX_LENGTH} value={l.text} ref={(el) => { if (el && added.current === l.key) { added.current = undefined; el.focus(); } }}
                  onChange={(e) => change(i, (lines) => lines.map((x) => (x.key === l.key ? { ...x, text: e.target.value } : x)))} />
                <p className="small"><span>{checked.has(l.text) ? 'Checked against the code' : 'Your own words'}</span> <button type="button" className="link" aria-label={`Remove sentence ${n + 1} of ${title}`} onClick={() => change(i, (lines) => lines.filter((x) => x.key !== l.key))}>Remove</button></p>
              </div>
            ))}
            {!parts[i].length && <p className="none">This part will be left out.</p>}
            {parts[i].length < MAX_SENTENCES && <button type="button" className="link" aria-label={`Add a sentence to ${title}`} onClick={() => { const own = line(''); added.current = own.key; change(i, (lines) => [...lines, own]); }}>Add a sentence</button>}
          </fieldset>
        );
      })}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="save">
        <button className="button" disabled={saving}>Save</button>
        <button type="button" className="button plain" disabled={saving} onClick={close}>Cancel</button>
        {edits && <button type="button" className="link" disabled={saving} onClick={() => send(null)}>Go back to what the AI wrote</button>}
      </div>
    </form>
  );
}
