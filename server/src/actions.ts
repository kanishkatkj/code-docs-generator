/** What people can do, for a text. `from` has the numbers of the lists of requests behind it. */
export interface Action {
  text: string;
  from: number[];
}

const VERBS = ['see', 'add', 'change', 'delete'] as const;
type Verb = (typeof VERBS)[number];

/** Only names that are surely several things, like notes. From /search or /auth, no sentence can be made by rule. */
const several = (s?: string): s is string => !!s && /^[a-z][a-z_-]*[a-z]s$/i.test(s) && !/(ss|us|is)$/i.test(s);
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').toLowerCase();
const list = (all: string[]) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);

/**
 * Turns requests like "PUT /api/notes/:id" into "People can change notes." The meaning of these requests is a convention,
 * so this needs no AI, and can't make anything up. Requests that don't follow it are left for the AI.
 */
export function actions(requests: string[][]): Action[] {
  const things = new Map<string, { verbs: Set<Verb>; adds: Set<string>; from: Set<number> }>();
  for (const [n, own] of requests.entries()) {
    for (const request of own) {
      const [method, path] = request.split(' ');
      const parts = path.split('/').filter((p) => p && !/^(api|rest|v\d+)$/i.test(p));
      // In /articles/:id/comments, it's about comments.
      const at = Math.max(0, parts.findLastIndex((p, i) => i > 0 && !p.startsWith(':') && parts[i - 1].startsWith(':')));
      const [name, last, ...more] = parts.slice(at);
      if (!several(name) || more.length) continue;
      const one = last?.startsWith(':');
      const verb = last && !one ? undefined : method === 'GET' ? 'see' : method === 'POST' && !one ? 'add' : method === 'PUT' || method === 'PATCH' ? 'change' : method === 'DELETE' ? 'delete' : undefined;
      const added = method === 'POST' && !one && several(last) ? words(last) : undefined;
      if (!verb && !added) continue;
      const owner = at > 1 && several(parts[at - 2]) ? ` for ${words(parts[at - 2])}` : '';
      const key = words(name) + owner;
      const thing = things.get(key) ?? { verbs: new Set(), adds: new Set(), from: new Set() };
      things.set(key, thing);
      if (verb) thing.verbs.add(verb);
      if (added) thing.adds.add(added);
      thing.from.add(n);
    }
  }
  // Things people can do the same with are told together.
  const groups = Map.groupBy(things, ([name, t]) => `${VERBS.filter((v) => t.verbs.has(v))}|${t.adds.size ? name : ''}`);
  // What people can do the most with comes first. "Comments for articles" goes last in a sentence, or the next thing would seem to be for articles too.
  const does = ([, { verbs, adds }]: [string, { verbs: Set<Verb>; adds: Set<string> }]) => verbs.size + Math.min(1, adds.size);
  const sorted = [...groups.values()].sort((a, b) => does(b[0]) - does(a[0])).map((all) => all.sort(([a], [b]) => Number(a.includes(' for ')) - Number(b.includes(' for '))));
  return sorted.flatMap((all) => Array.from({ length: Math.ceil(all.length / 4) }, (_, i) => {
    const own = all.slice(i * 4, i * 4 + 4);
    const [, { verbs, adds }] = own[0];
    const first = verbs.size ? `${list(VERBS.filter((v) => verbs.has(v)))} ${list(own.map(([name]) => name))}` : '';
    return { text: `People can ${[first, adds.size ? `add ${list([...adds])}` : ''].filter(Boolean).join(', and ')}.`, from: [...new Set(own.flatMap(([, t]) => [...t.from]))].sort((a, b) => a - b) };
  }));
}
