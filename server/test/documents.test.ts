import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileDiagram, folderDiagram, type Diagram } from '../src/documents/diagram.ts';
import { toMarkdown } from '../src/documents/markdown.ts';
import { overview, type Document } from '../src/documents/overview.ts';
import { map } from './helpers.ts';

const arrows = (d?: Diagram) => d?.arrows.map((a) => `${d.boxes[a.from].name} > ${d.boxes[a.to].name}${a.count > 1 ? ` ${a.count}` : ''}${a.hidden ? ' hidden' : ''}`);
const SHOP = {
  'src/app.ts': `import express from 'express';\nimport { find } from './db.ts';\nimport type { Row } from './db.ts';\nconst app = express();\nfunction auth(req, res, next) { next(); }\napp.use(express.json());\napp.get('/users/:id', auth, (req, res) => res.json(find(process.env.TABLE)));\napp.post('/users',\n  (req, res) => res.json(1));\n`,
  'src/db.ts': 'export interface Row { id: number }\nexport const find = (t: string) => t;\n',
  'src/app.test.ts': `import { find } from './db.ts';\nfind('a');\n`,
};

test('an overview says what is in the project, with places in the code', () => {
  const md = toMarkdown(overview({ name: 'shop', repo: 'me/shop', commit: 'abcdef1234567890', map: map(SHOP), skipped: [{ file: 'big.ts', reason: 'too long' }] }));
  const link = 'https://github.com/me/shop/blob/abcdef1234567890/src/app.ts';
  for (const part of [
    '# shop: overview', 'version `abcdef1`, without AI.', '| Code files | 3, 1 of them tests |', 'Every request first passes through `express.json`.',
    `| GET | \`/users/:id\` | \`auth\` | [\`src/app.ts:7\`](${link}#L7) |`, `| POST | \`/users\` | Nothing else | [\`src/app.ts:8\`](${link}#L8-L9) |`,
    `| \`TABLE\` | [\`src/app.ts:7\`](${link}#L7) |`, `| \`express\` | [\`src/app.ts\`](${link}) |`, '| 2 files | 2 | `Row`, `find` |', '- `big.ts`, too long',
  ]) assert.ok(md.includes(part), `${part}\n\n${md}`);
});

test('without GitHub, places are plain names', () => {
  const md = toMarkdown(overview({ name: 'shop', map: map(SHOP) }));
  assert.ok(md.includes('| `src/app.ts:7` |'));
  assert.ok(!md.includes('http'));
});

test('an empty project, or one without routes, says so', () => {
  assert.ok(toMarkdown(overview({ name: 'x', map: map({}) })).includes('No routes were found.'));
  const md = toMarkdown(overview({ name: 'x', map: map({ 'a.ts': 'export const a = 1;' }) }));
  assert.ok(md.includes('No settings were found.') && !md.includes('mermaid') && !md.includes('## Packages'));
});

test('says what could not be worked out', () => {
  const md = toMarkdown(overview({ name: 'x', map: map({ 'a.ts': `import fastify from 'fastify';\nfastify();` }) }));
  assert.match(md, /could not be worked out:\n\n- Uses Fastify\..* `a\.ts:1`/);
});

test('diagrams leave out tests, types and unknown files, and count each pair once', () => {
  const m = map({
    'a/one.ts': `import { x } from '../b/x.ts';\nimport { y } from '../b/y.ts';\nimport { x as z } from '../b/x.ts';\nimport './gone.ts';`,
    'b/x.ts': `import type { T } from '../a/one.ts';\nexport const x = 1;`, 'b/y.ts': 'export const y = 1;', 'a/one.test.ts': `import '../b/x.ts';`,
  });
  assert.deepEqual(arrows(folderDiagram(m)), ['a > b 2']);
  assert.deepEqual(folderDiagram(m)!.boxes.map((b) => b.detail), ['1 file', '2 files']);
  assert.deepEqual(arrows(fileDiagram(m)), ['one.ts > x.ts', 'one.ts > y.ts']);
});

test('hides an arrow only when the drawn ones still lead there', () => {
  const names = ['a', 'b', 'c', 'd', 'e'];
  const files = Object.fromEntries(names.map((n, i) => [`${n}.ts`, `${names.slice(i + 1).map((o) => `import { ${o} } from './${o}.ts';`).join('\n')}\nexport const ${n} = 1;`]));
  assert.deepEqual(arrows(fileDiagram(map(files)))!.filter((a) => !a.endsWith('hidden')), ['a.ts > b.ts', 'b.ts > c.ts', 'c.ts > d.ts', 'd.ts > e.ts']);
  // Two groups that all use each other: loops must not make both ways disappear.
  const loops = Object.fromEntries(names.map((n) => [`${n}.ts`, `${names.filter((o) => o !== n).map((o) => `import { ${o} } from './${o}.ts';`).join('\n')}\nexport const ${n} = 1;`]));
  const d = fileDiagram(map(loops))!;
  const reach = (from: number) => { const seen = new Set([from]); for (const s of seen) for (const a of d.arrows) if (!a.hidden && a.from === s) seen.add(a.to); return seen.size; };
  assert.deepEqual(names.map((_, i) => reach(i)), [5, 5, 5, 5, 5]);
  assert.equal(d.arrows.length, 20);
});

test('big projects stay readable, and every file is still counted', () => {
  const files: Record<string, string> = { 'main.ts': `import './f0/deep/a.ts';` };
  for (let i = 0; i < 30; i++) files[`f${i}/deep/a.ts`] = i ? `import '../../f${i - 1}/deep/a.ts';` : '';
  const m = map(files);
  assert.equal(fileDiagram(m)!.boxes.length, 14);
  const { boxes } = folderDiagram(m) ?? { boxes: [] };
  assert.ok(boxes.length <= 12);
  const spread: Record<string, string> = {};
  for (let i = 0; i < 40; i++) spread[`p/${i % 8}/${i % 20}/${i}.ts`] = i ? `import '../../${(i - 1) % 8}/${(i - 1) % 20}/${i - 1}.ts';` : '';
  const d = folderDiagram(map(spread))!;
  assert.ok(d.boxes.length <= 12 && d.boxes.some((b) => b.detail.includes('with folders inside')));
  assert.equal(d.boxes.reduce((n, b) => n + parseInt(b.detail), 0), 40);
});

test("names from someone's code can't become links, HTML, table cells or diagram commands", () => {
  const evil = 'a|b`c`<img src=x>"]\n```\n[click](http://evil.example)';
  const doc: Document = {
    title: `${evil} @someone`, intro: [evil], source: { repo: 'me/x', commit: 'abc' },
    sections: [{ title: 'S', blocks: [
      { kind: 'table', head: ['A'], rows: [[[{ code: evil }, evil, { file: 'src/(a) [id]|#?.ts', lines: [1, 2] }]]] },
      { kind: 'diagram', title: 'D', head: ['A', 'B'], diagram: { boxes: [{ name: evil, detail: 'x' }, { name: 'end', detail: '%% y' }], arrows: [{ from: 0, to: 1, count: 1 }] } },
    ] }],
  };
  const md = toMarkdown(doc);
  const outside = md.replace(/(`+)(?!`)[^\n]*?[^`]\1(?!`)/g, '');
  assert.ok(!/(?<!\\)\[click(?<!\\)\]/.test(outside) && !outside.includes('<img') && !md.includes('@someone'), md);
  assert.ok(md.includes('/src/%28a%29%20%5Bid%5D%7C%23%3F.ts#L1-L2)'));
  const row = md.split('\n').find((l) => l.startsWith('| ``'))!;
  assert.equal(row.match(/(?<!\\)\|/g)!.length, 2);
  const chart = md.split('```mermaid\n')[1].split('\n```')[0].split('\n');
  assert.equal(chart.length, 5);
  assert.match(chart[2], /^ {2}b0\["[\p{L}\p{N} .\/_#;-]+<br\/>x"\]$/u);
});
