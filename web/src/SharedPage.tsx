import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { anchor } from '../../server/src/documents/markdown.ts';
import { api, messageOf, type SharedDocument } from './api.ts';
import { DocumentView } from './DocumentView.tsx';

/** One document, for someone who got a link to it. */
export function SharedPage() {
  const { token = '' } = useParams();
  const [shared, setShared] = useState<SharedDocument>();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let current = true;
    setShared(undefined);
    setProblem('');
    api.shared(token).then((s) => {
      if (!current) return;
      setShared(s);
      document.title = `${s.document.title} · Code docs`;
    }, (err) => current && setProblem(messageOf(err)));
    return () => { current = false; };
  }, [token]);

  if (problem) return <main className="page"><h1>This document can't be shown</h1><p role="alert">{problem}</p></main>;
  if (!shared) return <main className="page"><p>Loading…</p></main>;
  const { document: doc, name } = shared;
  // The code stays with its owner. Only code that is public on GitHub can be opened. Otherwise a number leads to its fact.
  const proof = doc.sections.find((s) => s.title === 'Sources' || s.title === 'Where this comes from');
  return (
    <main className="project">
      <div className="map">
        <h1>{doc.title}</h1>
        <p className="origin">Someone shared this document with you.{doc.source && ' Its numbers and file names lead to the code on GitHub.'}</p>
        <DocumentView doc={doc} name={name} open={doc.source ?? { section: proof && anchor(proof.title) }} />
      </div>
    </main>
  );
}
