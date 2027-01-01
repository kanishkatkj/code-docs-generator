import { useMemo } from 'react';
import { diagramRows, toMarkdown } from '../../server/src/documents/markdown.ts';
import { overview, type Block, type Text } from '../../server/src/documents/overview.ts';
import { share } from '../../server/src/documents/sizes.ts';
import type { Project } from './api.ts';
import { DiagramView } from './DiagramView.tsx';
import { Place, type Open } from './ProjectPage.tsx';

/** The overview, with a button that saves the same document as Markdown. */
export function DocumentView({ project, open }: { project: Project; open: Open }) {
  const doc = useMemo(() => overview(project), [project]);

  function download() {
    const url = URL.createObjectURL(new Blob([toMarkdown(doc)], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${project.name.replace(/[^\p{L}\p{N}._-]+/gu, '-')}-overview.md`;
    link.click();
    // The browser needs a moment to start the download.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <article className="document">
      <div className="document-head">
        <p><Pieces text={doc.intro} open={open} /> The Markdown file has the same content, with diagrams that GitHub can show.</p>
        <button className="button" onClick={download}>Download as Markdown</button>
      </div>
      {doc.sections.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          {s.blocks.map((b, i) => <BlockView key={i} block={b} open={open} />)}
        </section>
      ))}
    </article>
  );
}

export function BlockView({ block, open }: { block: Block; open: Open }) {
  if (block.kind === 'text') return <p><Pieces text={block.text} open={open} /></p>;
  if (block.kind === 'list') return <ul>{block.items.map((t, i) => <li key={i}><Pieces text={t} open={open} /></li>)}</ul>;
  if (block.kind === 'bars') return <Bars {...block} open={open} />;
  if (block.kind === 'table') return <Table {...block} open={open} />;
  return (
    <>
      <DiagramView diagram={block.diagram} title={block.title} open={open} />
      <details>
        <summary>All connections as text</summary>
        <Table head={block.head} rows={diagramRows(block.diagram)} open={open} />
      </details>
    </>
  );
}

/** Every bar has its number next to it, so nothing has to be read from the length alone. */
function Bars({ title, bars, total, open }: Extract<Block, { kind: 'bars' }> & { open: Open }) {
  const most = Math.max(...bars.map((b) => b.lines));
  return (
    <ul className="bars" aria-label={title}>
      {bars.map((b) => (
        <li key={b.name} className={b.group}>
          <span>{b.file ? <Place file={b.file} open={open} /> : b.group || b.name === 'Main folder' ? b.name : <code>{b.name}</code>}</span>
          <span className="bar" aria-hidden="true"><span style={{ width: `${(b.lines / most) * 100}%` }} /></span>
          <span className="amount">{b.lines.toLocaleString('en')} {b.lines === 1 ? 'line' : 'lines'}{total && <i> {share(b.lines, total)}</i>}</span>
        </li>
      ))}
    </ul>
  );
}

function Table({ head, rows, open }: { head: string[]; rows: Text[][]; open: Open }) {
  return (
    <div className="scroll">
      <table>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n} data-label={head[n]}><Pieces text={c} open={open} /></td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Pieces({ text, open }: { text: Text; open: Open }) {
  return text.map((p, i) => (typeof p === 'string' ? p : 'code' in p ? <code key={i}>{p.code}</code> : <Place key={i} {...p} open={open} />));
}
