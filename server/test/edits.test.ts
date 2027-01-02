import assert from 'node:assert/strict';
import { test } from 'node:test';
import { textsOf, withEdits } from '../src/documents/edits.ts';
import { toMarkdown } from '../src/documents/markdown.ts';
import { questions, type Answers } from '../src/documents/questions.ts';
import type { Kind, Written } from '../src/documents/readers.ts';
import { report } from '../src/documents/report.ts';
import { mapCode } from '../src/map/index.ts';

const map = mapCode(new Map([['src/app.ts', "import express from 'express';\nimport pg from 'pg';\nconst app = express();\napp.get('/notes', (req, res) => res.end(process.env.API_KEY));\n"]]));
const source = (statement: string) => ({ statement, file: 'src/app.ts', lines: [1, 2] as [number, number] });
const written: Written = {
  sections: [
    { title: 'Introduction', part: 'introduction', sentences: [{ text: 'It keeps notes.', sources: [1] }, { text: 'Notes are short.', sources: [2] }] },
    { title: 'Rules', part: 'rules', sentences: [{ text: 'Names are checked.', sources: [3] }] },
  ],
  sources: [source('Fact one.'), source('Fact two.'), source('Fact three.')], facts: 3, offered: 3, left: 0,
};
const show = (kind: Kind, edits: string[][] | null = null, answers: Answers = {}) => toMarkdown(report({ name: 'notes', map, answers }, { kind, reader: 'developer' }, written, edits));

test('a sentence keeps its sources only while it is word for word the same', () => {
  const edited = withEdits(written, [['Notes are short.', 'It keeps my notes.'], ['Names are checked.']]);
  assert.deepEqual(edited.sections[0].sentences, [{ text: 'Notes are short.', sources: [2] }, { text: 'It keeps my notes.', sources: [] }]);
  assert.equal(withEdits(written, null), written);
  assert.deepEqual(withEdits(written, textsOf(written)), written);
  // A sentence from another part was not checked for this one.
  assert.deepEqual(withEdits(written, [['Names are checked.'], []]).sections, [{ title: 'Introduction', part: 'introduction', sentences: [{ text: 'Names are checked.', sources: [] }] }]);
});

test('a document says how many sentences were not checked, and drops the facts nothing uses anymore', () => {
  const text = show('report', [['It keeps my notes.', 'Notes are short.'], []]);
  assert.match(text, /1 sentence has no number\. The author wrote or changed it/);
  assert.match(text, /It keeps my notes\. Notes are short\. \\\[2\\\]/);
  assert.ok(!text.includes('Fact one') && text.includes('Fact two') && !text.includes('Names are checked'));
  assert.ok(!show('report').includes('has no number'));
});

test('every kind of document works when all sentences were removed or replaced', () => {
  for (const kind of ['summary', 'report', 'paper', 'readme', 'architecture', 'handover'] as const) {
    assert.ok(!show(kind, [[], []]).includes('Fact one'), kind);
    assert.ok(show(kind, [['My <b>own</b> words.'], []]).includes('My &lt;b'), kind);
  }
});

test('answers replace "Not answered yet", and only for their own question', () => {
  const text = show('handover', null, { why: 'It was | fast to build.' });
  assert.match(text, /\| Why was it built this way, and what was tried before\? \| It was \\\| fast to build\. \|/);
  assert.equal(text.split('Not answered yet').length - 1, questions(map).filter((q) => q.in.includes('handover')).length - 1);
});

test('answers go into the paper, the README and the architecture overview', () => {
  const answers = { problem: 'I kept losing notes.', why: 'I know Express.' };
  const paper = show('paper', null, answers);
  assert.match(paper, /The author describes the purpose like this: I kept losing notes\./);
  assert.match(paper, /I know Express/);
  assert.match(paper, /- What should be built next\?/);
  assert.ok(!paper.includes('- Why was it built this way'));
  assert.match(show('readme', null, answers), /## About\n\nI kept losing notes\./);
  assert.match(show('architecture', null, answers), /In the words of the author: I know Express\./);
});

test('questions fit the project, and each has its own id', () => {
  const list = questions(map);
  assert.equal(new Set(list.map((q) => q.id)).size, list.length);
  assert.ok(list.some((q) => q.id === 'owner:PostgreSQL') && list.some((q) => q.id === 'secrets'));
  assert.ok(!questions(mapCode(new Map([['a.ts', 'export {};']]))).some((q) => q.id === 'secrets' || q.id.startsWith('owner:')));
});
