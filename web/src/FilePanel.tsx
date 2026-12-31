import { useEffect, useMemo, useRef, useState } from 'react';
import { api, messageOf, type Project } from './api.ts';
import type { Open } from './ProjectPage.tsx';
import { connections, plural } from './view.ts';

interface Props {
  project: Project;
  file: string;
  lines?: [number, number];
  open: Open;
  onClose: () => void;
}

/** One file: what uses it, what it uses, and its code with the chosen lines marked. */
export function FilePanel({ project, file, lines, open, onClose }: Props) {
  const { map } = project;
  const [content, setContent] = useState<string>();
  const [problem, setProblem] = useState('');
  const { uses, usedBy } = useMemo(() => connections(map, file), [map, file]);
  const symbols = map.symbols.filter((s) => s.file === file && s.exported);
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    title.current?.focus({ preventScroll: true });
    // On a narrow screen the panel is below the list.
    if (matchMedia('(max-width: 999px)').matches) title.current?.scrollIntoView();
    api.file(project.id, file).then((f) => current && setContent(f.content), (err) => current && setProblem(messageOf(err)));
    return () => { current = false; };
  }, [project.id, file]);

  return (
    <aside className="file" aria-label={file}>
      <div className="file-head">
        <h2 ref={title} tabIndex={-1}>{file}</h2>
        <button onClick={onClose}>Close</button>
      </div>
      {/* Files like SQL aren't part of the map, so nothing is known about what uses them. */}
      {map.files.some((f) => f.file === file) && <div className="junction">
        <Side title={`Used by ${plural(usedBy.length, 'file')}`} files={usedBy} open={open} />
        <Side title={`Uses ${plural(uses.length, 'file')}`} files={uses} open={open} />
      </div>}
      {symbols.length > 0 && (
        <p className="exports">Offers {symbols.map((s, i) => <span key={i}>{i > 0 && ', '}<button className="link" onClick={() => open(file, s.lines)}>{s.name}</button></span>)}</p>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {content !== undefined && <Code text={content} lines={lines} />}
    </aside>
  );
}

function Side({ title, files, open }: { title: string; files: string[]; open: Open }) {
  return (
    <div>
      <h3>{title}</h3>
      <ul>{files.map((f) => <li key={f}><button className="link place" onClick={() => open(f)}>{f}</button></li>)}</ul>
    </div>
  );
}

function Code({ text, lines }: { text: string; lines?: [number, number] }) {
  const box = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const count = text.replace(/\n$/, '').split('\n').length;
  const [from, to] = lines ?? [0, 0];
  const shown = from >= 1 && from <= count;

  useEffect(() => {
    if (box.current) box.current.scrollTop = mark.current ? mark.current.offsetTop - 80 : 0;
  }, [text, from, to]);

  return (
    <div className="code" ref={box} tabIndex={0} role="region" aria-label={shown ? `Code, lines ${from} to ${to} marked` : 'Code'}>
      <div className="sheet">
        {shown && <div className="mark" ref={mark} style={{ top: `calc(${from - 1} * var(--line))`, height: `calc(${Math.min(to, count) - from + 1} * var(--line))` }} />}
        <pre className="gutter" aria-hidden="true">{Array.from({ length: count }, (_, i) => i + 1).join('\n')}</pre>
        <pre>{text}</pre>
      </div>
    </div>
  );
}
