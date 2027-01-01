import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { Diagram } from '../../server/src/documents/diagram.ts';
import { diagramRows, placeLink, placeName } from '../../server/src/documents/markdown.ts';
import { caption, forFile, type Block, type Document, type Text } from '../../server/src/documents/overview.ts';
import { share } from '../../server/src/documents/sizes.ts';
import { HEIGHT, place } from './layout.ts';

const BLUE = '#0a4fa3';
const INK = '#14181d';
const SOFT = '#525c68';
const RULE = '#d5dae0';
const SHEET = '#f2f4f6';
const MARGIN = 42;
/** An A4 page, without its margins. */
const WIDE = 842 - 2 * MARGIN;
const NARROW = 595 - 2 * MARGIN;
/** Room for a diagram that still leaves space for the heading and text above it. */
const TALL = 590;
const LOW = 385;

/** The font has no letters for some languages, and no small pictures. */
const unknown = /[^\x20-\x7e\xa0-\xff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2122\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]/gu;

/** The same document as on the page, described for pdfmake. */
export function toPdf(whole: Document): TDocumentDefinitions {
  const doc = forFile(whole);
  let replaced = false;
  const plain = (s: string) => s.replace(/\s+/g, ' ').replace(unknown, () => { replaced = true; return '?'; });
  const inline = (text: Text): Content[] => text.map((p): Content => {
    if (typeof p === 'string') return plain(p);
    if ('code' in p) return { text: plain(p.code), bold: true };
    const name = plain(placeName(p));
    return doc.source ? { text: name, color: BLUE, link: placeLink(p, doc.source) } : { text: name, bold: true };
  });

  function table(head: string[], rows: Text[][]): Content {
    const columns = head.map((h, i) => [h, ...rows.map((r) => r[i].map((p) => (typeof p === 'string' ? p : 'code' in p ? p.code : placeName(p))).join(''))]);
    const widths = share100(columns);
    return {
      // A row stays on one page, unless it's so long that it might not fit on any.
      table: { headerRows: 1, dontBreakRows: columns.flat().every((t) => t.length < 1500), widths: widths.map((w) => `${w}%`), body: [head.map((h) => ({ text: h, color: SOFT })), ...rows.map((r) => r.map((c) => ({ text: inline(c) })))] },
      layout: { hLineWidth: (i) => (i === 0 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => RULE, paddingLeft: (i) => (i ? 5 : 0), paddingRight: () => 5, paddingTop: () => 3.5, paddingBottom: () => 3.5 },
      fontSize: 8.5,
      margin: [0, 2, 0, 10],
    };
  }

  function bars({ bars: list, total, unit = ['line', 'lines'] }: Extract<Block, { kind: 'bars' }>): Content {
    const most = Math.max(...list.map((b) => b.lines));
    return {
      table: { widths: ['36%', '*', 'auto', ...(total ? ['auto'] : [])], dontBreakRows: true, body: list.map((b) => [
        { text: inline([b.file ? { file: b.file } : b.group || b.name === 'Main folder' ? b.name : { code: b.name }]) },
        { canvas: [{ type: 'rect', x: 0, y: 2, w: Math.max(1, (b.lines / most) * 210), h: 7, color: b.group === 'tests' ? SOFT : BLUE }] },
        { text: `${b.lines.toLocaleString('en')} ${unit[b.lines === 1 ? 0 : 1]}`, alignment: 'right' },
        ...(total ? [{ text: share(b.lines, total), alignment: 'right' as const, color: SOFT }] : []),
      ]) },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: (i) => (i ? 8 : 0), paddingRight: () => 0, paddingTop: () => 2, paddingBottom: () => 2 },
      fontSize: 9,
      margin: [0, 2, 0, 10],
    };
  }

  const content: Content[] = [
    { text: plain(doc.title), fontSize: 24, bold: true, margin: [0, 0, 0, 6] },
    { text: inline(doc.intro), color: SOFT, margin: [0, 0, 0, 4] },
  ];
  // Wide diagrams get a page on its side. What comes after them starts on an upright one.
  let sideways = false;
  const add = (part: Content[], wide = false) => {
    if (!part.length) return;
    const turn = wide || sideways ? { pageBreak: 'before' as const, pageOrientation: wide ? 'landscape' as const : 'portrait' as const } : {};
    content.push(...(wide || sideways ? [{ stack: part, ...turn }] : part));
    sideways = wide;
  };
  const listed = new Set(doc.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'contents' ? b.titles : []))));
  for (const section of doc.sections) {
    // A heading and the text above a table or diagram wait for it, so they end up on the same page.
    let waiting: Content[] = [{ text: plain(section.title), fontSize: 15, bold: true, margin: [0, 12, 0, 5], headlineLevel: 1, outline: true, tocItem: listed.has(section.title) } as Content];
    for (const b of section.blocks) {
      const label = caption(b);
      if (label) waiting.push({ text: plain(label), bold: true, color: SOFT, fontSize: 9, margin: [0, 4, 0, 4] });
      if (b.kind === 'heading') { add(waiting); waiting = [{ text: plain(b.title), fontSize: 12, bold: true, margin: [0, 10, 0, 4], headlineLevel: 2 }]; }
      else if (b.kind === 'contents') { add([...waiting, { toc: { numberStyle: { color: SOFT } }, margin: [0, 0, 0, 8] }]); waiting = []; }
      else if (b.kind === 'code') { add([...waiting, { table: { widths: ['*'], body: [[{ stack: b.text.split('\n').map((l) => plain(l)), fillColor: SHEET, margin: [8, 6, 8, 6] }]] }, layout: 'noBorders', margin: [0, 2, 0, 10] }]); waiting = []; }
      else if (b.kind === 'text') waiting.push({ text: inline(b.text), margin: [0, 0, 0, 7] });
      else if (b.kind === 'list') { add([...waiting, { ul: b.items.map((t) => ({ text: inline(t), margin: [0, 0, 0, 3] })), margin: [0, 0, 0, 8] }]); waiting = []; }
      else if (b.kind === 'table') { add([...waiting, table(b.head, b.rows)]); waiting = []; }
      else if (b.kind === 'bars') { add([{ stack: [...waiting, bars(b)], unbreakable: true }]); waiting = []; }
      else {
        const { svg, width, height } = draw(b.diagram, plain);
        const wide = NARROW / width < 0.62 && width > height;
        const size = Math.min(0.8, (wide ? WIDE : NARROW) / width, (wide ? LOW : TALL) / height);
        const picture: Content = { svg, width: width * size, height: height * size, alignment: 'center', margin: [0, 2, 0, 10] };
        add(wide ? [...waiting, picture] : [{ stack: [...waiting, picture], unbreakable: true }], wide);
        add([{ text: 'All connections as text', bold: true, margin: [0, 2, 0, 3], headlineLevel: 2 }, table(b.head, diagramRows(b.diagram))]);
        waiting = [];
      }
    }
    add(waiting);
  }
  if (replaced) content.splice(2, 0, { text: 'Some letters or symbols could not be shown in this PDF. There is a ? in their place.', color: SOFT, margin: [0, 0, 0, 4] });

  return {
    content,
    info: { title: plain(doc.title) },
    language: 'en',
    pageSize: 'A4',
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN + 6],
    defaultStyle: { font: 'Roboto', fontSize: doc.large ? 14 : 10, lineHeight: 1.2, color: INK },
    footer: (page, pages) => ({ columns: [{ text: plain(doc.title) }, { text: `${page} of ${pages}`, alignment: 'right' }], fontSize: 8, color: SOFT, margin: [MARGIN, 12, MARGIN, 0] }),
    // A heading at the very bottom moves to the next page.
    pageBreakBefore: (node) => !!node.headlineLevel && node.startPosition.verticalRatio > 0.86,
  };
}

/**
 * Widths in percent. Every column first gets room for its longest word, so names aren't cut in two.
 * What's left goes to the columns with more text. One percent is about as wide as one letter.
 */
export function share100(columns: string[][]): number[] {
  const words = columns.map((c) => Math.min(45, 3 + Math.max(...c.flatMap((t) => t.split(/[\s/-]/).map((w) => w.length)))));
  const needed = words.reduce((a, b) => a + b, 0);
  if (needed >= 100) return words.map((w) => (w / needed) * 100);
  const more = columns.map((c, i) => {
    const lengths = c.map((t) => t.length);
    return Math.max(1, Math.min(70, (Math.max(...lengths) + lengths.reduce((a, b) => a + b, 0) / lengths.length) / 2) - words[i]);
  });
  const sum = more.reduce((a, b) => a + b, 0);
  return words.map((w, i) => w + (more[i] / sum) * (100 - needed));
}

/** A diagram as a picture, with the same layout as on the page. */
export function draw(diagram: Diagram, plain: (s: string) => string): { svg: string; width: number; height: number } {
  const { left, width, height, nodes, edges } = place(diagram);
  const ordered = diagram.arrows.some((a) => a.next);
  const safe = (s: string) => plain(s).replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const lines = edges.map((e) => {
    const [from, to] = e.points.slice(-2);
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const [x, y] = [(to.x - from.x) / length, (to.y - from.y) / length];
    const tip = `${to.x},${to.y} ${to.x - 10 * x - 5 * y},${to.y - 10 * y + 5 * x} ${to.x - 10 * x + 5 * y},${to.y - 10 * y - 5 * x}`;
    return `<path d="${e.path}" fill="none" stroke="${SOFT}" stroke-width="1.5"${ordered && !e.next ? ' stroke-dasharray="5 5"' : ''}/><polygon points="${tip}" fill="${SOFT}"/>`;
  });
  const counts = edges.map((e) => (e.count > 1 && e.x !== undefined && e.y !== undefined ? `<rect x="${e.x - 15}" y="${e.y - 11}" width="30" height="21" fill="${SHEET}"/>${words(e.x, e.y + 5, String(e.count))}` : ''));
  const boxes = nodes.map((n) => `<rect x="${n.x - n.width / 2}" y="${n.y - HEIGHT / 2}" width="${n.width}" height="${HEIGHT}" rx="9" fill="#ffffff" stroke="${BLUE}" stroke-width="1.5"/>${words(n.x, n.y - 3, safe(n.name), 'font-weight="bold" font-size="16"')}${words(n.x, n.y + 17, safe(n.detail))}`);
  const edge = 14;
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left - edge} ${-edge} ${width + 2 * edge} ${height + 2 * edge}"><rect x="${left - edge}" y="${-edge}" width="${width + 2 * edge}" height="${height + 2 * edge}" rx="12" fill="${SHEET}"/>${lines.join('')}${counts.join('')}${boxes.join('')}</svg>`,
    width: width + 2 * edge,
    height: height + 2 * edge,
  };
}

const words = (x: number, y: number, text: string, style = 'font-size="14"') => `<text x="${x}" y="${y}" text-anchor="middle" font-family="Roboto" fill="${INK}" ${style}>${text}</text>`;
