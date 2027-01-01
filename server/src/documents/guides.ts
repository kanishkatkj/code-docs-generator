import { connections as linksOf, fileRows, plural, settingRows } from '../map/lists.ts';
import type { CodeMap } from '../map/types.ts';
import { folderDiagram } from './diagram.ts';
import { connections, oneRequest, settings, tables, text, type Block, type Document, type Piece, type Source, type Text } from './overview.ts';
import type { Part, Written } from './readers.ts';
import { run, services, startScript, type Setup } from './setup.ts';
import { sumOf } from './sizes.ts';
import { prose, sources } from './words.ts';

type Section = Document['sections'][number];

const MAX_ROUTES = 30;
const MAX_PACKAGES = 20;
const MAX_FOLDERS = 15;
const MAX_RISKS = 10;
const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf('/')));
const nameOf = (folder: string) => folder || 'Main folder';
const section = (title: string, blocks: (Block | undefined)[]): Section | undefined => {
  const own = blocks.filter((b) => b !== undefined);
  return own.length ? { title, blocks: own } : undefined;
};
const join = (pieces: Piece[]): Text => pieces.flatMap((p, i) => (i ? [', ', p] : [p]));
const wordsOf = (written: Written) => (part: Part): Block[] => written.sections.filter((s) => s.part === part).map((s) => prose(s.sentences, written));
const proof = (written: Written) => (written.sources.length ? { ...sources(written), aside: true } : undefined);
const linked = ({ repo, commit }: Source) => (repo && commit ? { source: { repo, commit } } : {});
const present = (sections: (Section | undefined)[]) => sections.filter((s) => s !== undefined);

/** A README to put into the project. The numbers and sources are only shown here, and not in the saved file. */
export function readme(source: Source, written: Written): Document {
  const { name, map } = source;
  const { setup } = written;
  const features = written.sections.find((s) => s.part === 'features');
  const own = map.files.filter((f) => !f.test);
  const main = setup?.dependencies.filter((d) => !d.startsWith('@types/')) ?? [];
  return {
    title: name,
    ...linked(source),
    clean: true,
    intro: ['A first version of a README. The saved file doesn\'t have the source numbers or the list of sources. Read it before you use it, and add what only you know, like why you built this and a screenshot.'],
    sections: present([
      section('About', [
        setup?.description && text(setup.description.text, /[.!?]$/.test(setup.description.text) ? '' : '.'),
        ...wordsOf(written)('introduction'),
      ].filter((b) => !!b)),
      features && { title: 'Features', blocks: [{ kind: 'list', items: features.sentences.map((s) => (prose([{ ...s, text: asFeature(s.text) }], written) as Extract<Block, { kind: 'text' }>).text) }] },
      main.length ? section('Built with', [text(...join(main.slice(0, MAX_PACKAGES).map((code) => ({ code }))), ...(main.length > MAX_PACKAGES ? [` and ${main.length - MAX_PACKAGES} more packages`] : []), '.')]) : undefined,
      section('Getting started', start(source, setup)),
      section('Settings', settingRows(map).length ? settings(map).blocks : []),
      section('Commands', commands(setup)),
      section('API', api(map)),
      section('Folders', own.length > 3 ? [folderTable(map)] : []),
      setup?.license ? section('License', [text(`${setup.license}, as it says in `, { file: setup.file }, '.')]) : undefined,
      proof(written),
    ]),
  };
}

/** "People can use the program to log in." becomes "Log in", like in most lists of features. */
function asFeature(sentence: string): string {
  const own = sentence.replace(/^(people|users|you|anyone) (can )?((use|ask) (the|this) (program|tool|app) to |send (the|this) program requests to )?(?=[a-z])/i, '');
  return own[0].toUpperCase() + own.slice(1);
}

/** What has to be there, and the commands in order. Only commands that exist in the project. */
function start(source: Source, setup?: Setup): (Block | undefined)[] {
  const { map, repo } = source;
  const needs: Text[] = [
    ...(setup ? [[setup.node ? `Node.js ${setup.node.replace(/^>=\s*/, '')}${/^>=/.test(setup.node) ? ' or newer' : ''}` : 'Node.js']] : []),
    ...services(map).map((s): Text => [`${s.name}, because the code uses `, { code: s.package }]),
  ];
  if (!setup) return [text('There is no package.json that could be read, so the steps to run this project aren\'t known.')];
  const folder = folderOf(setup.file);
  const script = startScript(setup);
  const command = setup.scripts.find((s) => s.name === script)?.command ?? '';
  // Started from built files, so those have to be made first.
  const build = /\b(dist|build|out)\//.test(command) && setup.scripts.some((s) => s.name === 'build');
  const steps = [
    ...(repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? [`git clone https://github.com/${repo}.git`, `cd ${repo.split('/')[1]}${/^[\w./-]+$/.test(folder) ? `/${folder}` : ''}`] : []),
    'npm install',
    ...(build ? [run('build')] : []),
    ...(script ? [run(script)] : []),
  ];
  return [
    text('You need:'), { kind: 'list', items: needs },
    text(repo ? 'Then get the code, install its packages' : 'Then open a terminal in the project\'s folder, install its packages', script ? ' and start it:' : ':'),
    { kind: 'code', text: steps.join('\n') },
    settingRows(map).length ? text('The program reads settings from its surroundings, often from a file called ', { code: '.env' }, '. They are listed below. The code alone doesn\'t show which values are right for you.') : undefined,
    script ? undefined : text('No command to start it was found in ', { file: setup.file }, '.'),
  ];
}

function commands(setup?: Setup): (Block | undefined)[] {
  if (!setup?.scripts.length) return [];
  return [{ kind: 'table', head: ['Command', 'What it runs', 'Code'], rows: setup.scripts.map((s) => [[{ code: run(s.name) }], [{ code: s.command }], [{ file: setup.file, lines: s.lines }]]) }];
}

/** The routes without their checks, because a README is about using the program. */
function api({ routes }: CodeMap): (Block | undefined)[] {
  const own = routes.filter((r) => r.method !== 'OPTIONS');
  if (!own.length) return [];
  return [
    { kind: 'table', head: ['Method', 'Path', 'Code'], rows: own.slice(0, MAX_ROUTES).map((r) => [[r.method], [{ code: r.path }, ...(r.conditional ? [' (only sometimes)'] : [])], [{ file: r.file, lines: r.lines }]]) },
    own.length > MAX_ROUTES ? text(`And ${own.length - MAX_ROUTES} more.`) : undefined,
  ];
}

/** Folders with code, the biggest first. */
function folderTable(map: CodeMap): Block {
  const folders = [...Map.groupBy(map.files, (f) => folderOf(f.file))].map(([folder, files]) => ({ folder, files, lines: sumOf(files) })).sort((a, b) => b.lines - a.lines || a.folder.localeCompare(b.folder));
  const rest = folders.slice(MAX_FOLDERS);
  return { kind: 'table', head: ['Folder', 'Files', 'Lines'], rows: [
    ...folders.slice(0, MAX_FOLDERS).map((f): Text[] => [f.folder ? [{ code: f.folder }] : ['Main folder'], [String(f.files.length)], [f.lines.toLocaleString('en')]]),
    ...(rest.length ? [[[plural(rest.length, 'more folder')], [String(rest.reduce((n, f) => n + f.files.length, 0))], [sumOf(rest).toLocaleString('en')]]] : []),
  ] };
}

/** The main parts, how they connect, and what happens during a typical request. */
export function architecture(source: Source, written: Written): Document {
  const { name, commit, map } = source;
  const words = wordsOf(written);
  const parts = written.sections.filter((s) => s.part === 'folder');
  const uses = new Map<string, Set<string>>();
  const known = new Map(map.files.filter((f) => !f.test).map((f) => [f.file, folderOf(f.file)]));
  for (const l of map.links) {
    const [from, to] = [known.get(l.file), l.to && known.get(l.to)];
    if (from !== undefined && to !== undefined && from !== to && l.kind !== 'type') uses.set(from, (uses.get(from) ?? new Set()).add(to));
  }
  const outside = services(map);
  const fits = connections(map);
  return {
    title: `${name}: architecture`,
    ...linked(source),
    intro: [`How the program is built${commit ? ', version ' : ''}`, ...(commit ? [{ code: commit.slice(0, 7) }] : []), '. Diagrams and tables come from the code itself. The sentences were written by an AI from checked facts, and each number leads to the lines behind one.'],
    sections: present([
      section('In short', [
        ...words('introduction'),
        text(`It has ${plural(known.size, 'file')} of code in ${plural(new Set(known.values()).size, 'folder')}${map.routes.length ? `, and answers ${plural(map.routes.length, 'kind')} of requests` : ''}${map.tables?.length ? `. It stores its data in ${plural(map.tables.length, 'database table')}` : ''}.`),
      ]),
      fits && { title: 'How the parts connect', blocks: fits.blocks },
      section('What each part does', parts.flatMap((p): Block[] => {
        const others = [...uses.get(p.title) ?? []].sort();
        return [{ kind: 'heading', title: nameOf(p.title) }, prose(p.sentences, written), text(...(others.length ? ['It uses ', ...join(others.map((o) => (o ? { code: o } : 'the main folder'))), '.'] : ['It uses no other folder.']))];
      })),
      oneRequest(map),
      section('Data', [...words('data'), ...(tables(map)?.blocks ?? [])]),
      outside.length ? section('Services outside of the program', [serviceTable(outside)]) : undefined,
      proof(written),
    ]),
  };
}

const serviceTable = (list: ReturnType<typeof services>): Block => ({ kind: 'table', head: ['Service', 'Seen because of', 'Used in'], rows: list.map((s) => [[s.name], [{ code: s.package }], join(s.files.slice(0, 3).map((file) => ({ file })))]) });

/** For someone who takes over the work. What only the author knows is asked and never guessed. */
export function handover(source: Source, written: Written): Document {
  const { name, commit, map } = source;
  const words = wordsOf(written);
  const { setup, notes = [] } = written;
  const outside = services(map);
  const diagram = folderDiagram(map);
  return {
    title: `${name}: handover guide`,
    ...linked(source),
    intro: [`For someone who takes over this project${commit ? ', version ' : ''}`, ...(commit ? [{ code: commit.slice(0, 7) }] : []), '. It starts with what you need on the first day. Questions that the code can\'t answer are at the end, for the person who leaves.'],
    sections: present([
      section('What it does', words('introduction')),
      section('Run it', [...start(source, setup), ...(setup?.scripts.length ? [text('These commands are in ', { file: setup.file }, ':'), ...commands(setup)] : [])]),
      section('What to read first', readFirst(map, written)),
      diagram && { title: 'Where things are', blocks: [text('Each arrow goes from a folder to one that it uses.'), { kind: 'diagram', diagram, title: 'How the folders use each other', head: ['Folder', 'Uses'] }, ...places(map)] },
      section('Common tasks', tasks(map, setup)),
      section('Rules to know before changing something', words('rules')),
      section('Where to be careful', risks(map)),
      section('Settings and services', [...settings(map).blocks, ...(outside.length ? [text('The program also depends on these. Someone has to own the accounts or keep them running.'), serviceTable(outside)] : [])]),
      section('Unfinished', [
        ...(notes.length ? [text('Notes the author left in the code, word for word. Some may be out of date.'), { kind: 'table', head: ['Note', 'Code'], rows: notes.map((n) => [[n.text], [{ file: n.file, lines: n.lines }]]) } as Block] : [text('There are no TODO or FIXME notes in the code. That doesn\'t mean that everything is finished.')]),
      ]),
      { title: 'Questions for the author', blocks: [text('The code doesn\'t have these answers. Ask before the person leaves, and write down where a password is kept, never the password itself.'), { kind: 'table', head: ['Question', 'Answer'], rows: questions(map, outside).map((q) => [q, ['Not answered yet']]) }] },
      proof(written),
    ]),
  };
}

/** The file that starts the program, then the most used ones. What they do is a checked fact, word for word. */
function readFirst(map: CodeMap, { told = {} }: Written): Block[] {
  const rows = fileRows(map).filter((f) => !f.test);
  // Nothing uses the file that starts everything, and it uses many others.
  const first = rows.filter((f) => !f.usedBy && f.uses > 1 && !/\.config\.\w+$/.test(f.file)).sort((a, b) => b.uses - a.uses || a.file.localeCompare(b.file)).slice(0, 1);
  const list = [...first, ...rows.filter((f) => f.usedBy > 1 && !first.includes(f)).slice(0, 7)];
  if (!list.length) return [];
  return [
    text(first.length ? 'The first one isn\'t used by any other file but uses many itself, so the program probably starts there. The others are used the most, so much of the code makes more sense after them.' : 'These files are used the most, so much of the code makes more sense after them.'),
    { kind: 'table', head: ['File', 'Used by', 'One thing it does'], rows: list.map((f) => {
      const fact = told[f.file];
      return [[{ file: f.file }], [plural(f.usedBy, 'file')], fact ? [fact.statement, ' ', { file: f.file, lines: fact.lines }] : ['No checked fact']];
    }) },
  ];
}

/** Which folder to open for what. */
function places(map: CodeMap): Block[] {
  const count = (files: string[]) => [...Map.groupBy(files, folderOf)].map(([folder, all]) => ({ folder, n: new Set(all).size })).sort((a, b) => b.n - a.n || a.folder.localeCompare(b.folder)).slice(0, 3);
  const rows = ([
    ['Requests and their addresses', map.routes.map((r) => r.file)],
    ['Database tables', (map.tables ?? []).map((t) => t.file)],
    ['Settings', map.settings.map((s) => s.file)],
    ['Tests', map.files.filter((f) => f.test).map((f) => f.file)],
  ] as const).filter(([, files]) => files.length);
  if (!rows.length) return [];
  return [{ kind: 'table', head: ['Looking for', 'Folders'], rows: rows.map(([what, files]) => [[what], join(count([...files]).map(({ folder }) => (folder ? { code: folder } : 'Main folder')))]) }];
}

/** How to add something, with an example that is in the code already. */
function tasks(map: CodeMap, setup?: Setup): Block[] {
  const blocks: Block[] = [];
  const add = (title: string, ...items: Text[]) => blocks.push({ kind: 'heading', title }, { kind: 'list', items });
  const perFile = Map.groupBy(map.routes.filter((r) => r.method !== 'OPTIONS' && !r.conditional), (r) => r.file);
  const [routes] = [...perFile.values()].sort((a, b) => b.length - a.length || a[0].file.localeCompare(b[0].file));
  if (routes) {
    const route = [...routes].sort((a, b) => b.guards.length - a.guards.length)[0];
    const files = [...perFile.keys()].filter((f) => f !== route.file).slice(0, 4);
    add('Add a request',
      ['Use ', { code: `${route.method} ${route.path}` }, ' as an example: ', { file: route.file, lines: route.lines }, '.'],
      ...(route.guards.length ? [['Before it is answered, it passes through ', ...join(route.guards.map((g) => ({ code: g.name }))), '. Check which of these a new one needs too.'] as Text] : []),
      ...(files.length ? [['Other requests are in ', ...join(files.map((file) => ({ file }))), '. Put a new one where it fits best.'] as Text] : []));
  }
  const tables = (map.tables ?? []).filter((t) => t.file.endsWith('.sql'));
  const newest = tables.map((t) => t.file).sort().at(-1);
  if (newest) add('Change the database', ['The tables are made in SQL files. The last one in order is ', { file: newest }, '.'], ['If the program has been used already, add a new file instead of changing an old one. Databases that exist have run the old ones.']);
  const settingFiles = [...Map.groupBy(map.settings, (s) => s.file)].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  if (settingFiles.length) add('Add a setting', [settingFiles.length === 1 ? 'All settings are read in ' : 'Most settings are read in ', { file: settingFiles[0][0] }, '. ', { code: settingFiles[0][1][0].name }, ' is an example: ', { file: settingFiles[0][0], lines: settingFiles[0][1][0].lines }, '.']);
  const tests = map.files.filter((f) => f.test && linksOf(map, f.file).uses.length).sort((a, b) => a.lines - b.lines);
  const test = tests[Math.floor(tests.length / 2)];
  const script = setup?.scripts.find((s) => s.name === 'test');
  if (test) add('Add a test', ['One of average length to start from is ', { file: test.file }, '.'], ...(script ? [['Run all of them with ', { code: run('test') }, '.'] as Text] : []));
  return blocks;
}

/** Files where a mistake spreads far or is easy to miss. The numbers are facts, and the order is only a rule of thumb. */
function risks(map: CodeMap): Block[] {
  const tested = new Set(map.files.filter((f) => f.test).flatMap((f) => linksOf(map, f.file).uses));
  const list = fileRows(map).filter((f) => !f.test && f.lines >= 20 && (f.usedBy >= 3 || f.lines >= 150))
    .map((f) => ({ ...f, tested: tested.has(f.file), score: (f.usedBy + 1) * Math.sqrt(f.lines) * (tested.has(f.file) ? 1 : 2) }))
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file)).slice(0, MAX_RISKS);
  if (!list.length) return [];
  return [
    text('Files that many others use, or that are long. Ones that no test uses directly count double. This is a rule of thumb, and it says nothing about how good the code is.'),
    { kind: 'table', head: ['File', 'Used by', 'Lines', 'Used directly by a test'], rows: list.map((f) => [[{ file: f.file }], [plural(f.usedBy, 'file')], [f.lines.toLocaleString('en')], [f.tested ? 'Yes' : 'No']]) },
  ];
}

function questions(map: CodeMap, outside: ReturnType<typeof services>): Text[] {
  const secret = settingRows(map).filter((s) => /(KEY|SECRET|TOKEN|PASS(WORD)?|CREDENTIAL)/i.test(s.name) && !/(EXPIR|MINUTES|HOURS|DAYS|SECONDS|LENGTH|_TTL)/i.test(s.name)).slice(0, 8);
  return [
    ['Which problem does this solve, and who uses it?'],
    ['Why was it built this way, and what was tried before?'],
    ['What is broken or unfinished right now?'],
    ['Where does it run, and how does a new version get there?'],
    ...outside.map((s): Text => [`Who owns the account or server for ${s.name.replace(/^An /, 'the ')}, and how do I get access?`]),
    ...(secret.length ? [['Where are the real values of ', ...join(secret.map((s) => ({ code: s.name }))), ' kept?'] as Text] : []),
    ['Who can I ask when something goes wrong?'],
  ];
}
