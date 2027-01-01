import { useState } from 'react';
import { anchor, diagramRows, toMarkdown } from '../../server/src/documents/markdown.ts';
import { caption, type Block, type Document, type Text } from '../../server/src/documents/overview.ts';
import { share } from '../../server/src/documents/sizes.ts';
import { DiagramView } from './DiagramView.tsx';
import { Place, type Open } from './ProjectPage.tsx';

/** A document, with buttons that save it as a PDF or as Markdown. `name` is for the files. */
export function DocumentView({ doc, name, open }: { doc: Document; name: string; open: Open }) {
  const [pdf, setPdf] = useState<'making' | 'failed'>();

  function save(file: Blob, ending: string) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    // This one goes straight into a project, where it needs this name.
    link.download = doc.clean && ending === 'md' ? 'README.md' : `${name.replace(/[^\p{L}\p{N}._-]+/gu, '-')}.${ending}`;
    link.click();
    // The browser needs a moment to start the download.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function savePdf() {
    setPdf('making');
    try {
      // Only loaded when someone wants a PDF, because it's big.
      const { makePdf } = await import('./make-pdf.ts');
      save(await makePdf(doc), 'pdf');
      setPdf(undefined);
    } catch (err) {
      console.error(err);
      setPdf('failed');
    }
  }

  return (
    <article className={doc.large ? 'document large' : 'document'}>
      <div className="document-head">
        <p><Pieces text={doc.intro} open={open} /> {doc.clean ? 'The Markdown file is the one for your project.' : 'Both files have the same content. The Markdown one is for GitHub, which can show its diagrams.'}</p>
        <div className="downloads">
          <button className="button" disabled={pdf === 'making'} onClick={savePdf}>{pdf === 'making' ? 'Making the PDF…' : 'Download as PDF'}</button>
          <button className="button plain" onClick={() => save(new Blob([toMarkdown(doc)], { type: 'text/markdown' }), 'md')}>Download as Markdown</button>
        </div>
        {pdf === 'failed' && <p className="problem" role="alert">The PDF could not be made. Try again, or download the Markdown file.</p>}
      </div>
      {doc.sections.map((s) => (
        <section key={s.title}>
          <h2 id={anchor(s.title)}>{s.title}</h2>
          {s.blocks.map((b, i) => <BlockView key={i} block={b} open={open} />)}
        </section>
      ))}
    </article>
  );
}

export function BlockView({ block, open }: { block: Block; open: Open }) {
  const label = caption(block);
  return label ? <><p className="caption">{label}</p><Content block={block} open={open} /></> : <Content block={block} open={open} />;
}

function Content({ block, open }: { block: Block; open: Open }) {
  if (block.kind === 'code') return <pre className="scroll commands" tabIndex={0}>{block.text}</pre>;
  if (block.kind === 'heading') return <h3>{block.title}</h3>;
  if (block.kind === 'contents') return <ul className="contents">{block.titles.map((t) => <li key={t}><a href={`#${encodeURIComponent(anchor(t))}`}>{t}</a></li>)}</ul>;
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
function Bars({ title, bars, total, unit = ['line', 'lines'], open }: Extract<Block, { kind: 'bars' }> & { open: Open }) {
  const most = Math.max(...bars.map((b) => b.lines));
  return (
    <ul className="bars" aria-label={title}>
      {bars.map((b) => (
        <li key={b.name} className={b.group}>
          <span>{b.file ? <Place file={b.file} open={open} /> : b.group || b.name === 'Main folder' ? b.name : <code>{b.name}</code>}</span>
          <span className="bar" aria-hidden="true"><span style={{ width: `${(b.lines / most) * 100}%` }} /></span>
          <span className="amount">{b.lines.toLocaleString('en')} {unit[b.lines === 1 ? 0 : 1]}{total && <i> {share(b.lines, total)}</i>}</span>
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
  return text.map((p, i) => (typeof p === 'string' ? p : 'code' in p ? <code key={i}>{p.code}</code> : p.note ? <button key={i} className="link note" aria-label={`Source ${p.note}`} title={p.lines ? `${p.file}:${p.lines[0]}` : p.file} onClick={() => open(p.file, p.lines)}>{p.note}</button> : <Place key={i} {...p} open={open} />));
}
