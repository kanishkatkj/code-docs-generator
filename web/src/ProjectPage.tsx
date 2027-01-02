import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, messageOf, type CodeMap, type Project } from './api.ts';
import { placeLink } from '../../server/src/documents/markdown.ts';
import { overview, requestBlocks, type Document } from '../../server/src/documents/overview.ts';
import { BlockView, DocumentView } from './DocumentView.tsx';
import { Explained } from './Explained.tsx';
import { FilePanel } from './FilePanel.tsx';
import { Reports } from './Reports.tsx';
import { fileRows, matches, plural, settingRows, sharedSteps } from './view.ts';

type Lines = [number, number];
/** Opens a file at some lines. */
export type Open = (file: string, lines?: Lines) => void;
/** Where a place in a document leads: to the file next to it, to GitHub, or to the list of facts when the code isn't shared. */
export type Target = Open | NonNullable<Document['source']> | { section?: string };

export function ProjectPage({ guest }: { guest: boolean }) {
  const { id = '' } = useParams();
  const [project, setProject] = useState<Project>();
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let current = true;
    setProject(undefined);
    setProblem('');
    api.project(id).then((p) => {
      if (!current) return;
      setProject(p);
      document.title = `${p.name} · Code docs`;
    }, (err) => current && setProblem(messageOf(err)));
    return () => { current = false; };
  }, [id]);

  if (problem) return <main className="page"><p className="problem" role="alert">{problem}</p><p><Link to="/">Go to your projects</Link></p></main>;
  if (!project) return <main className="page"><p>Loading…</p></main>;
  return <Explorer key={id} project={project} guest={guest} onAnswers={(answers) => setProject({ ...project, answers })} />;
}

function Explorer({ project, guest, onAnswers }: { project: Project; guest: boolean; onAnswers: (answers: Project['answers']) => void }) {
  const { map } = project;
  // The address holds what is open, so the back button and shared links work.
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const settings = useMemo(() => settingRows(map), [map]);
  const packages = Object.keys(map.packages).filter((p) => !p.startsWith('node:'));
  const missing = map.problems.length + project.skipped.length + project.hidden.length;
  const views = [
    ['overview', 'Overview', undefined], ['explained', 'In words', undefined], ['reports', 'Documents', undefined], ['routes', 'Routes', map.routes.length], ['files', 'Files', map.files.length], ['settings', 'Settings', settings.length],
    ['packages', 'Packages', packages.length], ['missing', "What's missing", missing],
  ] as const;
  const view = views.find((v) => v[0] === params.get('view'))?.[0] ?? 'overview';
  const file = params.get('file') ?? undefined;
  const lines = /^(\d+)-(\d+)$/.exec(params.get('lines') ?? '')?.slice(1).map(Number) as Lines | undefined;

  const number = params.get('route') ?? '';
  const route = view === 'routes' && /^\d+$/.test(number) ? map.routes[Number(number)] : undefined;
  const selected = (view === 'reports' && params.get('report')) || undefined;
  const here = { view, ...(route && { route: number }), ...(selected && { report: selected }) };
  const doc = useMemo(() => overview(project), [project]);

  const open: Open = (to, at) => setParams({ ...here, file: to, ...(at && { lines: at.join('-') }) });

  return (
    <main className={file ? 'project split' : 'project'}>
      <div className="map">
        <h1>{project.name}</h1>
        <p className="origin">
          {project.repo ? <a href={`https://github.com/${project.repo}`} target="_blank" rel="noreferrer">{project.repo}</a> : project.origin === 'folder' ? 'From a folder' : 'From a ZIP file'}
          {project.commit && <>, version <code>{project.commit.slice(0, 7)}</code></>}
        </p>
        {project.example && view !== 'reports' && (
          <p className="example">This is an example, so you can look around. An AI read its code and wrote <Link to="?view=reports">its documents</Link>, and nobody corrected them. This copy is yours: you can change or delete anything in it.</p>
        )}
        {map.problems.length > 0 && view !== 'missing' && (
          <p className="warning">{plural(map.problems.length, 'part')} of this code could not be worked out. <Link to="?view=missing">See what's missing</Link></p>
        )}
        <nav className="tabs" aria-label="Parts of the map">
          {views.map(([key, title, count]) => (
            <Link key={key} to={`?view=${key}`} aria-current={view === key ? 'page' : undefined} onClick={() => setSearch('')}>{title}{count !== undefined && <> <span>{count}</span></>}</Link>
          ))}
        </nav>
        {view !== 'missing' && view !== 'overview' && view !== 'reports' && !route && <input type="search" className="search" aria-label="Search this list" placeholder="Search this list" value={search} onChange={(e) => setSearch(e.target.value)} />}
        {view === 'overview' && <DocumentView doc={doc} name={`${project.name}-overview`} open={open} />}
        {view === 'reports' && <Reports project={project} guest={guest} onAnswers={onAnswers} selected={selected} select={(id) => setParams({ view: 'reports', ...(id && { report: id }) })} open={open} />}
        {view === 'explained' && <Explained id={project.id} search={search} open={open} />}
        {route && <Request map={map} route={route} open={open} />}
        {view === 'routes' && !route && <Routes map={map} search={search} open={open} selected={file && lines && `${file}:${lines[0]}`} />}
        {view === 'files' && <Files map={map} search={search} open={open} selected={file} />}
        {view === 'settings' && (
          <List empty="No settings were found. They usually come from process.env." search={search} head={['Setting', 'Read in']}
            rows={settings.filter((s) => matches(search, s.name, ...s.places.map((p) => p.file))).map((s) => ({
              key: s.name, cells: [<code>{s.name}</code>, <Places places={s.places} open={open} />],
            }))} />
        )}
        {view === 'packages' && (
          <List empty="This project uses no packages." search={search} head={['Package', 'Used in']}
            rows={packages.filter((p) => matches(search, p)).map((p) => ({
              key: p, cells: [<code>{p}</code>, <Places places={map.packages[p].map((f) => ({ file: f }))} open={open} />],
            }))} />
        )}
        {view === 'missing' && <Missing project={project} open={open} />}
      </div>
      {file && <FilePanel key={file} project={project} file={file} lines={lines} open={open} onClose={() => setParams(here)} />}
    </main>
  );
}

function Request({ map, route, open }: { map: CodeMap; route: CodeMap['routes'][number]; open: Open }) {
  const blocks = useMemo(() => requestBlocks(map, route), [map, route]);
  return (
    <section className="document request">
      <p><Link to="?view=routes">All routes</Link></p>
      <h2><RouteName route={route} /></h2>
      {blocks.length ? blocks.map((b, i) => <BlockView key={i} block={b} open={open} />) : <p>The function that answers this route could not be found in the code.</p>}
    </section>
  );
}

function RouteName({ route }: { route: CodeMap['routes'][number] }) {
  return <span className="route"><b className={`method ${route.method.toLowerCase()}`}>{route.method}</b> <code>{route.path}</code>{route.conditional && <i> only sometimes</i>}</span>;
}

function Routes({ map, search, open, selected }: { map: CodeMap; search: string; open: Open; selected?: string }) {
  const shared = sharedSteps(map.routes);
  // Maps from before this existed don't have it.
  const steps = map.routes.some((r) => r.step !== undefined);
  const rows = map.routes.map((r, i) => ({ ...r, i })).filter((r) => matches(search, r.method, r.path, r.file, ...r.guards.map((g) => g.name)));
  return (
    <>
    {shared > 0 && <p className="shared">Every route first passes through <Guards guards={map.routes[0].guards.slice(0, shared)} />.</p>}
    <List empty="No routes were found. Only Express routes can be read." search={search} head={['Route', shared ? 'Then passes through' : 'Passes through first', 'Code', ...(steps ? ['Request'] : [])]}
      rows={rows.map((r) => ({
        key: String(r.i), selected: `${r.file}:${r.lines[0]}` === selected,
        cells: [
          <RouteName route={r} />,
          r.guards.length > shared ? <Guards guards={r.guards.slice(shared)} /> : <span className="none">{shared ? 'Nothing else' : 'Nothing'}</span>,
          <Place file={r.file} lines={r.lines} open={open} />,
          ...(steps ? [r.step === undefined ? <span className="none">Unknown</span> : <Link to={`?view=routes&route=${r.i}`} aria-label={`Steps of ${r.method} ${r.path}`}>See steps</Link>] : []),
        ],
      }))} />
    </>
  );
}

function Guards({ guards }: { guards: CodeMap['routes'][number]['guards'] }) {
  return guards.map((g, n) => <span key={n}>{n > 0 && ', '}<code>{g.name}</code>{g.conditional && <i> sometimes</i>}</span>);
}

function Files({ map, search, open, selected }: { map: CodeMap; search: string; open: Open; selected?: string }) {
  const rows = useMemo(() => fileRows(map), [map]).filter((r) => matches(search, r.file));
  return (
    <List empty="No code files." search={search} head={['File', 'Used by', 'Uses', 'Lines']} numbers
      rows={rows.map((r) => ({
        key: r.file, selected: r.file === selected,
        cells: [<><button className="link place" onClick={() => open(r.file)}>{r.file}</button>{r.test && <i> test</i>}</>, r.usedBy, r.uses, r.lines.toLocaleString('en')],
      }))} />
  );
}

function Missing({ project, open }: { project: Project; open: Open }) {
  const { map, skipped, hidden } = project;
  return (
    <div className="missing">
      <h2>Could not be worked out</h2>
      {map.problems.length === 0 ? <p>Nothing. Every route and setting that was noticed could be followed.</p> : (
        <ul>{map.problems.map((p, i) => <li key={i}>{p.message} <Place file={p.file} lines={p.lines} open={open} /></li>)}</ul>
      )}
      <h2>Keys and passwords hidden</h2>
      {hidden.length === 0 ? <p>None were recognised. That isn't a promise that there are none.</p> : (
        <ul>{hidden.map((h) => <li key={`${h.file}:${h.line}`}><Place file={h.file} lines={[h.line, h.line]} open={open} /></li>)}</ul>
      )}
      <h2>Files left out</h2>
      {skipped.length === 0 ? <p>None, apart from installed packages, built files and pictures.</p> : (
        <ul>{skipped.map((s) => <li key={s.file}><code>{s.file}</code>, {s.reason}</li>)}</ul>
      )}
    </div>
  );
}

/** A place in the code. With a `note`, it's shown as that number. */
export function Place({ file, lines, note, open }: { file: string; lines?: Lines; note?: number; open: Target }) {
  const name = `${file}${lines ? `:${lines[0]}` : ''}`;
  const look = note ? { className: 'link note', title: name, 'aria-label': `Source ${note}`, children: note } : { className: 'link place', children: name };
  if (typeof open === 'function') return <button {...look} onClick={() => open(file, lines)} />;
  if ('repo' in open) return <a {...look} href={placeLink({ file, lines }, open)} target="_blank" rel="noreferrer" />;
  return note && open.section ? <a {...look} href={`#${encodeURIComponent(open.section)}`} /> : <span className="place">{name}</span>;
}

/** Up to three places, with the rest behind a button. */
function Places({ places, open }: { places: { file: string; lines?: Lines }[]; open: Open }) {
  const [all, setAll] = useState(false);
  return (
    <span className="places">
      {(all ? places : places.slice(0, 3)).map((p, i) => <Place key={i} {...p} open={open} />)}
      {!all && places.length > 3 && <button className="link" onClick={() => setAll(true)}>{places.length - 3} more</button>}
    </span>
  );
}

interface Row {
  key: string;
  cells: ReactNode[];
  selected?: boolean;
}

function List({ head, rows, empty, search, numbers }: { head: string[]; rows: Row[]; empty: string; search: string; numbers?: boolean }) {
  if (!rows.length) return <p className="none">{search ? `Nothing matches “${search}”.` : empty}</p>;
  return (
    <div className="scroll">
      <table className={numbers ? 'numbers' : undefined}>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.key} className={r.selected ? 'selected' : undefined}>{r.cells.map((c, i) => <td key={i} data-label={head[i]}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
