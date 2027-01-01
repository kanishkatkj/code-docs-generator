import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import type { Document } from '../../server/src/documents/overview.ts';
import { draw, share100, toPdf } from '../src/pdf.ts';

const require = createRequire(import.meta.url);
const pdfmake = require('pdfmake') as typeof import('pdfmake');
const font = (name: string) => require.resolve(`pdfmake/fonts/Roboto/Roboto-${name}.ttf`);
pdfmake.setFonts({ Roboto: { normal: font('Regular'), bold: font('Medium'), italics: font('Italic'), bolditalics: font('MediumItalic') } });
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((path) => path.endsWith('.ttf'));

const plain = (s: string) => s;
const make = async (sections: Document['sections'], source?: Document['source']) => (await pdfmake.createPdf(toPdf({ title: 'shop: overview', intro: ['Made'], source, sections })).getBuffer()).toString('latin1');
const pages = (pdf: string) => pdf.match(/\/Type \/Page\b(?!s)/g)?.length;
const box = (name: string) => ({ name, detail: 'x' });

test('makes a real PDF, with links to the code and a list of sections', async () => {
  const pdf = await make([{ title: 'Files', blocks: [
    { kind: 'text', text: ['See ', { file: 'src/a b.ts', lines: [3, 9] }] },
    { kind: 'table', head: ['A', 'B'], rows: [[[{ code: 'x' }], ['y']]] },
    { kind: 'list', items: [['one'], [{ code: 'two' }]] },
    { kind: 'bars', title: 'Sizes', total: 10, bars: [{ name: 'src', lines: 9 }, { name: 'All tests, 1 file', lines: 1, group: 'tests' }] },
  ] }], { repo: 'me/shop', commit: 'abc' });
  assert.ok(pdf.startsWith('%PDF-'));
  assert.equal(pages(pdf), 1);
  assert.ok(pdf.includes('https://github.com/me/shop/blob/abc/src/a%20b.ts#L3-L9'));
  assert.ok(pdf.includes('/Outlines'));
});

test('a wide diagram gets a page on its side, and what follows an upright one', async () => {
  const boxes = Array.from({ length: 9 }, (_, i) => box(`a-long-name-${i}`));
  const diagram = { boxes, arrows: boxes.slice(1).map((_, i) => ({ from: 0, to: i + 1, count: 1 })) };
  const pdf = await make([{ title: 'Diagram', blocks: [{ kind: 'text', text: ['a'] }, { kind: 'diagram', diagram, title: 't', head: ['A', 'B'] }] }]);
  const sizes = [...pdf.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => (Number(m[1]) > Number(m[2]) ? 'wide' : 'tall'));
  assert.deepEqual(sizes, ['tall', 'wide', 'tall']);
});

test('text in a diagram stays text', () => {
  const { svg } = draw({ boxes: [box('<script>"&\''), box('b')], arrows: [{ from: 0, to: 1, count: 2 }] }, plain);
  assert.ok(!svg.includes('<script') && svg.includes('&#60;script&#62;&#34;&#38;&#39;'));
});

test('letters the font does not have are replaced, and the PDF says so', () => {
  const text = (title: string) => JSON.stringify(toPdf({ title, intro: [], sections: [] }).content);
  assert.ok(text('店 shop').includes('? shop') && text('店').includes('could not be shown'));
  assert.ok(!text('Größe, Привет, “quoted” – café').includes('could not be shown'));
});

test('a cell longer than a page, and a word longer than its column', async () => {
  const long = Array.from({ length: 1500 }, (_, i) => `column${i}`).join(', ');
  const pdf = await make([{ title: 'T', blocks: [{ kind: 'table', head: ['A', 'B'], rows: [[['x'.repeat(300)], [long]]] }] }]);
  assert.ok(pages(pdf)! > 1);
});

test('columns have room for their longest word', () => {
  const widths = share100([['Table', 'categories'], ['Columns', 'id uuid, '.repeat(40)], ['Made in', 'server/migrations/001_init.sql:1']]);
  assert.ok(widths[0] >= 12 && widths[1] > widths[2]);
  assert.ok(Math.abs(widths.reduce((a, b) => a + b, 0) - 100) < 0.001);
});

test('a source is a small number that leads to its lines, and some readers get larger letters', () => {
  const make = (large: boolean) => toPdf({ title: 't', large, intro: ['x'], source: { repo: 'me/shop', commit: 'abc' }, sections: [{ title: 's', blocks: [{ kind: 'text', text: ['You can log in.', ' ', { file: 'src/a.ts', lines: [3, 4], note: 2 }] }] }] });
  const made = JSON.stringify(make(false).content);
  assert.ok(made.includes('"[2]"') && made.includes('/src/a.ts#L3-L4') && !made.includes('a.ts:3'));
  assert.ok(make(true).defaultStyle!.fontSize! > make(false).defaultStyle!.fontSize!);
});

test('a paper has captions, smaller headings and a list of contents', async () => {
  const sections: Document['sections'] = [
    { title: 'Abstract', blocks: [{ kind: 'text', text: ['short'] }] },
    { title: 'Contents', blocks: [{ kind: 'contents', titles: ['1. Size'] }] },
    { title: '1. Size', blocks: [{ kind: 'heading', title: '1.1 Files' }, { kind: 'bars', title: 'Used', label: 'Figure 1', unit: ['file', 'files'], bars: [{ name: 'a', lines: 1 }, { name: 'b', lines: 2 }] }] },
  ];
  const made = JSON.stringify(toPdf({ title: 't', intro: ['x'], sections }).content);
  assert.ok(made.includes('Figure 1. Used') && made.includes('1.1 Files') && made.includes('1 file"') && made.includes('2 files"'));
  assert.equal(made.match(/"tocItem":true/g)?.length, 1);
  assert.equal(pages(await make(sections)), 1);
});
