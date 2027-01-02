import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MAX_ANSWER, questions, type Answers } from '../../server/src/documents/questions.ts';
import { api, messageOf, type Project } from './api.ts';

/** What the code can't tell. The answers go into the handover guide, the paper, the README and the architecture overview. */
export function Questions({ project, onAnswers }: { project: Project; onAnswers: (answers: Answers) => void }) {
  const list = useMemo(() => questions(project.map), [project.map]);
  const [answers, setAnswers] = useState<Answers>(project.answers);
  const [state, setState] = useState<'saving' | 'saved'>();
  const [problem, setProblem] = useState('');

  async function save(e: FormEvent) {
    e.preventDefault();
    setState('saving');
    setProblem('');
    try {
      const saved = await api.answer(project.id, Object.fromEntries(list.map((q) => [q.id, answers[q.id] ?? ''])));
      setAnswers(saved);
      onAnswers(saved);
      setState('saved');
    } catch (err) {
      setProblem(messageOf(err));
      setState(undefined);
    }
  }

  return (
    <form className="edit" onSubmit={save}>
      <p><Link to="?view=reports">All documents</Link></p>
      <h2>Questions only you can answer</h2>
      <p>The code doesn't say why it was built or who to ask. Answer what you can, and leave the rest empty. Your answers appear in the handover guide, and some also in the technical paper, the README and the architecture overview.</p>
      <p>Never write down a password or key, only where it is kept.</p>
      {list.map((q) => (
        <div className="question" key={q.id}>
          <label htmlFor={`q-${q.id}`}>{q.text.map((p, i) => (typeof p === 'string' ? p : 'code' in p ? <code key={i}>{p.code}</code> : p.file))}</label>
          <textarea id={`q-${q.id}`} rows={2} maxLength={MAX_ANSWER} value={answers[q.id] ?? ''} onChange={(e) => { setState(undefined); setAnswers({ ...answers, [q.id]: e.target.value }); }} />
        </div>
      ))}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="save">
        <button className="button" disabled={state === 'saving'}>Save answers</button>
        <span role="status">{state === 'saved' && 'Saved. Your documents have them already.'}</span>
      </div>
    </form>
  );
}
