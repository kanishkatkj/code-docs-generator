import { useEffect, useState } from 'react';
import { api, messageOf, type Explained as File, type Progress } from './api.ts';
import type { Open } from './ProjectPage.tsx';
import { matches, plural } from './view.ts';

/** Shows names between backticks as code. */
const Words = ({ text }: { text: string }) => text.split('`').map((part, i, all) => (i % 2 && i < all.length - 1 ? <code key={i}>{part}</code> : i % 2 ? `\`${part}` : part));

/** What the AI says about each file. Every fact opens the lines that prove it. */
export function Explained({ id, search, open }: { id: string; search: string; open: Open }) {
  const [progress, setProgress] = useState<Progress>();
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState('');
  const [starting, setStarting] = useState(false);
  const waiting = progress?.waiting ?? 0;
  const done = progress?.done ?? 0;

  useEffect(() => {
    let current = true;
    api.progress(id).then((p) => current && setProgress(p), (err) => current && setProblem(messageOf(err)));
    return () => { current = false; };
  }, [id]);

  // Asks again while files are being read. A failed try is shown, and the next one may work.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      api.progress(id).then((p) => { setProgress(p); setProblem(''); }, (err) => setProblem(messageOf(err)));
    }, 3000);
    return () => clearInterval(timer);
  }, [id, waiting > 0]);

  useEffect(() => {
    if (!done) return;
    let current = true;
    api.facts(id).then((f) => current && setFiles(f), (err) => current && setProblem(messageOf(err)));
    return () => { current = false; };
  }, [id, done]);

  async function start() {
    setStarting(true);
    setProblem('');
    try {
      setProgress(await api.explain(id));
    } catch (err) {
      setProblem(messageOf(err));
    }
    setStarting(false);
  }

  const total = waiting + done + (progress?.failed ?? 0);
  const shown = files.filter((f) => matches(search, f.file, f.summary, ...f.tags, ...f.facts.map((x) => x.statement)));
  return (
    <div className="explained">
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!progress && !problem && <p>Loading…</p>}
      {progress && !progress.available && !done && <p>No AI is set up on this server, so it can't explain code in words. Everything else works without one.</p>}
      {progress?.available && !waiting && (progress.new > 0 || progress.failed > 0) && (
        <section className="add">
          {progress.failed > 0 && <p>{plural(progress.failed, 'file')} could not be read.</p>}
          {progress.new > 0 && <p>An AI can describe what each file does. Each fact is checked against the code before it's shown, and links to the lines.</p>}
          <div><button className="button" onClick={start} disabled={starting}>{progress.new > 0 ? 'Explain the files' : 'Try those again'}</button></div>
          <p className="small">The AI runs on this server, so the code isn't sent to another company. A big project can take a while, and you can leave this page in the meantime.</p>
        </section>
      )}
      {waiting > 0 && (
        <div role="status" className="reading">
          <p>Reading the files: {total - waiting} of {total} done</p>
          <progress value={total - waiting} max={total} aria-label="Files read" />
        </div>
      )}
      {shown.map((f) => (
        <section key={f.file}>
          <h2><button className="link" onClick={() => open(f.file)}>{f.file}</button></h2>
          <p><Words text={f.summary} /></p>
          {f.tags.length > 0 && <ul className="tags" aria-label="Tags">{f.tags.map((t) => <li key={t}>{t}</li>)}</ul>}
          {f.facts.length > 0
            ? <ul className="facts">{f.facts.map((x) => <li key={x.id}><Words text={x.statement} /> <button className="link place" onClick={() => open(f.file, x.lines)}>{x.lines[0] === x.lines[1] ? `line ${x.lines[0]}` : `lines ${x.lines.join('–')}`}</button></li>)}</ul>
            : <p className="small">No fact about this file passed the checks.</p>}
        </section>
      ))}
      {done > 0 && files.length > 0 && !shown.length && <p>Nothing matches your search.</p>}
      {done > 0 && (
        <p className="small">The summaries and tags are written by an AI and not checked. The facts are: each quote is really in the file, and a second look by the AI found that it proves the sentence. That second look can still be wrong, so open the lines when it matters.
          {progress!.leftOut > 0 && ` Left out: ${plural(progress!.leftOut, 'file')}, like tests, styles and very long files.`}</p>
      )}
    </div>
  );
}
