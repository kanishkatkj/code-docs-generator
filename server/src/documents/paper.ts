import { connections as linksOf, fileRows, plural } from '../map/lists.ts';
import type { CodeMap } from '../map/types.ts';
import { atAGlance, connections, missing, packages, requestBlocks, routes, settings, sizes, tables, text, type Block, type Document, type Source, type Text } from './overview.ts';
import type { Part, Written } from './readers.ts';
import { questions, type Answers } from './questions.ts';
import { exampleRoutes } from './request.ts';
import { share, sumOf } from './sizes.ts';
import { backticks, prose, sources } from './words.ts';

type Section = Document['sections'][number];

const MAX_ROWS = 15;
const MAX_TESTS = 30;
const MAX_REQUESTS = 3;

/**
 * The long technical paper. The AI only wrote the sentences with a number behind them. The order, the
 * figures, the tables and everything about method, tests and limits come from the map.
 */
export function paper({ name, repo, commit, map, skipped = [], answers = {} }: Source, written: Written): Document {
  const words = (part: Part): Block[] => written.sections.filter((s) => s.part === part).map((s) => prose(s.sentences, written));
  const abstract = words('abstract');
  const body: (Section | undefined)[] = [
    { title: 'Introduction', blocks: [...(answers.problem ? [text('The author describes the purpose like this: ', ...backticks(answers.problem))] : []), ...words('introduction'), text(`This paper describes ${name}${commit ? ' in version ' : ''}`, ...(commit ? [{ code: commit.slice(0, 7) }] : []), `, which has ${plural(sumOf(map.files), 'line')} of code in ${plural(map.files.length, 'file')}. It goes from the structure as a whole to the single parts, and ends with what the code can't tell.`)] },
    method(written),
    { title: 'Structure', blocks: [text('The size of the project, without code that comes from packages.'), ...atAGlance(map).blocks, ...(sizes(map)?.blocks ?? []), ...(connections(map)?.blocks ?? []), ...mostUsed(map)] },
    folders(map, written),
    requests(map),
    section('Data', [...words('data'), ...(tables(map)?.blocks ?? [])]),
    section('Rules, limits and errors', words('rules')),
    tests(map),
    { title: 'Settings and packages', blocks: [...settings(map).blocks, ...(packages(map)?.blocks ?? [])] },
    limits(map, skipped, written, answers),
  ];
  const numbered = body.filter((s) => s !== undefined).map((s, i): Section => {
    let heading = 0;
    return { title: `${i + 1}. ${s.title}`, blocks: s.blocks.map((b) => (b.kind === 'heading' ? { ...b, title: `${i + 1}.${++heading} ${b.title}` } : b)) };
  });
  const proof = written.sections.some((s) => s.sentences.some((x) => x.sources.length)) ? [{ ...sources(written), title: 'Sources' }] : [];
  const sections = labelled(numbered);
  return {
    title: `${name}: technical paper`,
    ...(repo && commit && { source: { repo, commit } }),
    intro: ['Written by an AI from facts that were checked against the code. Each number leads to the lines behind a sentence. A check can miss a mistake, so read it with the code next to you before you hand it in.'],
    sections: [
      ...(abstract.length ? [{ title: 'Abstract', blocks: abstract }] : []),
      { title: 'Contents', blocks: [{ kind: 'contents', titles: [...sections, ...proof].map((s) => s.title) }] },
      ...sections, ...proof,
    ],
  };
}

const section = (title: string, blocks: Block[]) => (blocks.length ? { title, blocks } : undefined);

/** Gives each figure and table a number, and mentions it in the text before it. */
function labelled(sections: Section[]): Section[] {
  let figures = 0;
  let tableCount = 0;
  return sections.map((s) => {
    const blocks: Block[] = [];
    for (const b of s.blocks) {
      if (b.kind !== 'table' && b.kind !== 'bars' && b.kind !== 'diagram') { blocks.push(b); continue; }
      const label = b.kind === 'table' ? `Table ${++tableCount}` : `Figure ${++figures}`;
      const before = blocks.at(-1);
      if (before?.kind === 'text') blocks[blocks.length - 1] = { ...before, text: [...before.text, ` See ${label}.`] };
      else blocks.push(text(`${label} adds to this.`));
      blocks.push({ ...b, label });
    }
    return { ...s, blocks };
  });
}

function method({ facts, sources: used, left }: Written): Section {
  return { title: 'Method', blocks: [
    text('The code was read, but never run. A program without AI took it apart and listed its files, their connections, routes, settings, packages and database tables. All figures and tables in this paper come from that list.'),
    text(`An AI then read the files one by one and stated facts, each with a quote. A fact was only kept if the quote is in the file and a second look at the quote confirmed it. Together with the list, that gave ${plural(facts, 'usable fact')}. The sentences with a number were written from ${used.length} of them, and each was checked against its own facts.${left ? ` ${plural(left, 'sentence')} failed a check and ${left === 1 ? 'is' : 'are'} not in the paper.` : ''}`),
    text('So the paper says what the code does, as far as it can be seen without running it. It doesn\'t measure speed, and it doesn\'t judge quality.'),
  ] };
}

function mostUsed(map: CodeMap): Block[] {
  const files = fileRows(map).filter((f) => !f.test && f.usedBy > 0).slice(0, 10);
  if (files.length < 3) return [];
  return [
    text('A change in a file that many others use can have effects in many places. These files are used the most, with tests counted too.'),
    { kind: 'bars', title: 'How many files use the most used ones', unit: ['file', 'files'], bars: files.map((f) => ({ name: f.file, file: f.file, lines: f.usedBy })) },
  ];
}

const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));

/** One part for each folder the AI wrote about, with a table of its files. */
function folders(map: CodeMap, written: Written): Section | undefined {
  const parts = written.sections.filter((s) => s.part === 'folder');
  if (!parts.length) return undefined;
  const rows = fileRows(map).filter((f) => !f.test);
  const others = [...new Set(rows.map((f) => folderOf(f.file)))].filter((f) => !parts.some((p) => p.title === f));
  return { title: 'The parts', blocks: [
    text('The folders of the project, one after the other. Each only covers the files directly in it. What was already said in another section is not repeated here.'),
    ...parts.flatMap((p): Block[] => {
      const own = rows.filter((f) => folderOf(f.file) === p.title);
      const title = p.title || 'Main folder';
      return [
        { kind: 'heading', title },
        prose(p.sentences, written),
        ...(own.length === 1 ? [text('It has one file, ', { file: own[0].file }, `, with ${plural(own[0].lines, 'line')}. ${own[0].usedBy ? `${plural(own[0].usedBy, 'file uses', 'files use')}` : 'No other file uses'} it.`)] : own.length ? [
          text(own.length > MAX_ROWS ? `The ${MAX_ROWS} most used of its ${own.length} files.` : `It has ${plural(own.length, 'file')} with ${plural(sumOf(own), 'line')} of code.`),
          { kind: 'table', title: `Files in ${title}`, head: ['File', 'Lines', 'Used by', 'Uses'], rows: own.slice(0, MAX_ROWS).map((f) => [[{ file: f.file }], [f.lines.toLocaleString('en')], [plural(f.usedBy, 'file')], [plural(f.uses, 'file')]]) } as Block,
        ] : []),
      ];
    }),
    ...(others.length ? [text(`Not described here: ${others.slice(0, 20).map((f) => f || 'the main folder').join(', ')}${others.length > 20 ? ` and ${others.length - 20} more` : ''}. There were too few facts about them, or other folders are bigger.`)] : []),
  ] };
}

function requests(map: CodeMap): Section | undefined {
  if (!map.routes.length) return undefined;
  const examples = exampleRoutes(map, MAX_REQUESTS);
  return { title: 'Requests', blocks: [
    text(`The program answers ${plural(map.routes.length, 'kind')} of requests. A route is the method and address of one of them.`),
    ...routes(map).blocks,
    ...examples.flatMap((r): Block[] => [{ kind: 'heading', title: `Example: ${r.method} ${r.path}` }, ...requestBlocks(map, r)]),
  ] };
}

function tests(map: CodeMap): Section {
  const own = map.files.filter((f) => f.test).sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file));
  if (!own.length) return { title: 'Tests', blocks: [text('No test files were found.')] };
  const code = map.files.filter((f) => !f.test);
  const known = new Set(code.map((f) => f.file));
  const uses = new Map(own.map((f) => [f.file, linksOf(map, f.file).uses.filter((u) => known.has(u))]));
  const touched = new Set([...uses.values()].flat());
  const total = sumOf(map.files);
  return { title: 'Tests', blocks: [
    text(`There ${own.length === 1 ? 'is' : 'are'} ${plural(own.length, 'test file')}, with ${share(sumOf(own), total)} of all lines. Nothing was run, so this paper can't say if the tests pass.`),
    { kind: 'bars', title: 'Lines of code in the program and in its tests', total, bars: [{ name: 'Program', lines: sumOf(code), group: 'rest' }, { name: 'Tests', lines: sumOf(own), group: 'tests' }] },
    text(`${touched.size || 'None'} of the ${plural(code.length, 'other file')} ${touched.size === 1 ? 'is' : 'are'} used directly by a test. The rest may still be reached through them, or by requests to the running program.${own.length > MAX_TESTS ? ` Only the ${MAX_TESTS} longest test files are shown.` : ''}`),
    { kind: 'table', title: 'Test files and what they use directly', head: ['Test file', 'Lines', 'Uses'], rows: own.slice(0, MAX_TESTS).map((f) => {
      const files = uses.get(f.file)!;
      return [[{ file: f.file }], [f.lines.toLocaleString('en')], files.length ? [...files.slice(0, 4).flatMap((file, i): Text => [...(i ? [', '] : []), { file }]), ...(files.length > 4 ? [` and ${files.length - 4} more`] : [])] : ['Nothing directly']];
    }) },
  ] };
}

function limits(map: CodeMap, skipped: { file: string; reason: string }[], { notes = [], silent = [] }: Written, answers: Answers): Section {
  const asked = questions(map).filter((q) => q.in.includes('paper'));
  const open = asked.filter((q) => !answers[q.id]);
  // The purpose is in the introduction already.
  const answered = asked.filter((q) => answers[q.id] && q.id !== 'problem');
  return { title: 'Limits and open questions', blocks: [
    { kind: 'heading', title: 'What could not be read' },
    ...missing(map, skipped).blocks,
    ...(silent.length ? [text('For these files there is no checked fact, so the text leaves out what they do. They are still in the figures and tables. The longest come first:'), { kind: 'list', items: [...silent.slice(0, MAX_ROWS).map((file): Text => [{ file }]), ...(silent.length > MAX_ROWS ? [[`and ${silent.length - MAX_ROWS} more`]] : [])] } as Block] : []),
    { kind: 'heading', title: 'What only the author knows' },
    ...(answered.length ? [text('The code doesn\'t contain these answers. They come from the author and could not be checked.'), { kind: 'table', title: 'Answers of the author', head: ['Question', 'Answer'], rows: answered.map((q) => [q.text, backticks(answers[q.id])]) } as Block] : []),
    ...(open.length ? [text(`The code doesn't contain ${answered.length ? 'these either, and they are not answered yet' : 'these answers, so they are missing here on purpose'}:`), { kind: 'list', items: open.map((q) => q.text) } as Block] : []),
    ...(notes.length ? [
      { kind: 'heading', title: 'Notes the author left in the code' } as Block,
      text('Comments marked as TODO or FIXME, word for word. Some may be out of date.'),
      { kind: 'table', title: 'Notes in the code', head: ['Note', 'Code'], rows: notes.map((n) => [[n.text], [{ file: n.file, lines: n.lines }]]) } as Block,
    ] : []),
  ] };
}
