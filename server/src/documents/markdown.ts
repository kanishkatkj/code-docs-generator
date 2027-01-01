import type { Diagram } from './diagram.ts';
import { share } from './sizes.ts';
import { caption, forFile, type Block, type Document, type Piece, type Text } from './overview.ts';

/**
 * Turns a document into Markdown for GitHub. Names in it come from other people's code,
 * so none of them may turn into a link, a picture or HTML.
 */
export function toMarkdown(whole: Document): string {
  const doc = forFile(whole);
  const inline = (text: Text, cell = false) => {
    const all = text.map((p) => piece(p, doc.clean ? 'own' : doc.source)).join('');
    return cell ? all.replaceAll('|', '\\|') : all;
  };
  const block = (b: Block): string => {
    const label = caption(b);
    return label ? `**${plain(label)}**\n\n${content(b)}` : content(b);
  };
  const content = (b: Block): string => {
    if (b.kind === 'code') return ['```', ...b.text.split('\n').map((l) => l.replaceAll('`', '')), '```'].join('\n');
    if (b.kind === 'heading') return `### ${plain(b.title)}`;
    if (b.kind === 'contents') return b.titles.map((t) => `- [${plain(t)}](#${anchor(t)})`).join('\n');
    if (b.kind === 'text') return inline(b.text);
    if (b.kind === 'list') return b.items.map((i) => `- ${inline(i)}`).join('\n');
    if (b.kind === 'bars') return bars(b, (t) => inline(t, true));
    if (b.kind === 'diagram') return `${mermaid(b.diagram, b.title)}\n\n<details>\n<summary>All connections as text</summary>\n\n${table(b.head, diagramRows(b.diagram).map((r) => r.map((t) => inline(t, true))))}\n\n</details>`;
    return table(b.head, b.rows.map((r) => r.map((c) => inline(c, true))));
  };
  return `${[`# ${plain(doc.title)}`, ...(doc.intro.length ? [inline(doc.intro)] : []), ...doc.sections.flatMap((s) => [`## ${plain(s.title)}`, ...s.blocks.map(block)])].join('\n\n')}\n`;
}

/** What a diagram shows, for people who can't see it. */
export function diagramRows({ boxes, arrows }: Diagram): Text[][] {
  const name = (i: number): Piece => (boxes[i].file && !boxes[i].lines ? { file: boxes[i].file! } : { code: boxes[i].name });
  return boxes.flatMap((_, i) => {
    const uses = arrows.filter((a) => a.from === i);
    return uses.length ? [[[name(i)], uses.flatMap((a, n) => [...(n ? [', '] : []), ...(a.next ? ['then '] : []), name(a.to), ...(a.count > 1 ? [` (${a.count})`] : [])])]] : [];
  });
}

/** Bars made of text, because GitHub's own charts have no room for long file names. */
function bars({ bars: list, total, unit }: Extract<Block, { kind: 'bars' }>, inline: (t: Text) => string): string {
  const most = Math.max(...list.map((b) => b.lines));
  const draw = (lines: number) => {
    const halves = Math.max(1, Math.round((lines / most) * 40));
    return '█'.repeat(halves >> 1) + (halves % 2 ? '▌' : '');
  };
  return table([list[0].file ? 'File' : 'Folder', unit ? capital(unit[1]) : 'Lines', ...(total ? ['Share'] : []), 'Size'], list.map((b) => [
    inline([b.file ? { file: b.file } : b.group || b.name === 'Main folder' ? b.name : { code: b.name }]),
    b.lines.toLocaleString('en'), ...(total ? [share(b.lines, total)] : []), draw(b.lines),
  ]));
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
/** The name GitHub gives to a heading. */
export const anchor = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-');

const table = (head: string[], rows: string[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

const oneLine = (s: string) => s.replace(/\s+/g, ' ');
const plain = (s: string) => oneLine(s).replace(/[\\`*_[\]<>&~#@$]/g, (c) => (c === '@' ? '&#64;' : c === '&' ? '&amp;' : c === '<' ? '&lt;' : `\\${c}`));

/** Code between enough backticks that the ones inside it don't end it. */
function code(s: string): string {
  const line = oneLine(s);
  const fence = '`'.repeat(Math.max(0, ...(line.match(/`+/g) ?? []).map((t) => t.length)) + 1);
  const space = /^`|`$/.test(line) ? ' ' : '';
  return `${fence}${space}${line}${space}${fence}`;
}

type Place = Extract<Piece, { file: string }>;

/** A document that goes into the project itself links to the files next to it, so the links never get old. */
function piece(p: Piece, source: Document['source'] | 'own'): string {
  if (typeof p === 'string') return plain(p);
  if ('code' in p) return code(p.code);
  const label = p.note ? `\\[${p.note}\\]` : code(placeName(p));
  return source ? `[${label}](${source === 'own' ? inProject(p) : placeLink(p, source)})` : label;
}

export const placeName = ({ file, lines, note }: Place) => (note ? `[${note}]` : lines ? `${file}:${lines[0]}` : file);

/** The code on GitHub, in the version that was read. */
export const placeLink = (p: Place, source: NonNullable<Document['source']>) => `https://github.com/${source.repo}/blob/${source.commit}/${inProject(p)}`;

/** Where the code is, seen from the top of the project. */
function inProject(p: Place): string {
  const [from, to] = p.lines ?? [];
  const path = p.file.split('/').map((s) => encodeURIComponent(s).replace(/[()'*!~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');
  return `${path}${from ? `#L${from}${to! > from ? `-L${to}` : ''}` : ''}`;
}

/** GitHub draws this as a picture. Anything unusual in a name becomes a character code, so it can't end the label. */
function mermaid({ boxes, arrows }: Diagram, title: string): string {
  const label = (s: string) => oneLine(s).replace(/[^\p{L}\p{N} ./_-]/gu, (c) => `#${c.codePointAt(0)};`);
  return ['```mermaid', 'flowchart TD', `  accTitle: ${title}`,
    ...boxes.map((b, i) => `  b${i}["${label(b.name)}<br/>${label(b.detail)}"]`),
    ...arrows.filter((a) => !a.hidden).map((a) => `  b${a.from} ${arrows.some((o) => o.next) && !a.next ? '-.->' : '-->'}${a.count > 1 ? `|${a.count}|` : ''} b${a.to}`), '```'].join('\n');
}
