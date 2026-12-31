import { UserError } from './user-error.ts';

const HOSTS = new Set(['github.com', 'codeload.github.com']);
const MAX_MB = 50;

export interface Repo {
  owner: string;
  name: string;
  /** A branch, tag or commit. The main branch when left out. */
  ref?: string;
}

/** Understands links like github.com/owner/name, with .git at the end or /tree/branch after it. */
export function parseLink(link: string): Repo {
  const text = link.trim();
  const url = URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  if (!url || !['github.com', 'www.github.com'].includes(url.hostname) || url.port || url.username) {
    throw new UserError(400, 'Paste a GitHub link, like https://github.com/owner/project.');
  }
  const [owner, repo = '', kind, ...rest] = url.pathname.split('/').filter(Boolean);
  const name = repo.replace(/\.git$/, '');
  if (!/^[\w-]+$/.test(owner ?? '') || !/^[\w.-]+$/.test(name) || /^\.+$/.test(name)) {
    throw new UserError(400, 'This link has no project in it. It should look like https://github.com/owner/project.');
  }
  if (!kind) return { owner, name };
  if ((kind !== 'tree' && kind !== 'commit') || !rest.length) throw new UserError(400, "Use the link to the project's main page or to a branch.");
  let ref: string;
  try {
    ref = decodeURIComponent(rest.join('/'));
  } catch {
    throw new UserError(400, 'This link could not be read.');
  }
  // Git doesn't allow ".." in names, and here it could lead to a different address.
  if (ref.includes('..')) throw new UserError(400, 'This link could not be read.');
  return { owner, name, ref };
}

/** Downloads a public project as a ZIP. Only ever talks to GitHub. */
export async function downloadRepo({ owner, name, ref = 'HEAD' }: Repo, get: typeof fetch, signal: AbortSignal): Promise<Buffer> {
  let url = `https://github.com/${owner}/${name}/archive/${ref.split('/').map(encodeURIComponent).join('/')}.zip`;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  try {
    // GitHub sends us on to its download server, and renamed projects to their new address.
    for (let hop = 0; hop < 5; hop++) {
      const res = await get(url, { redirect: 'manual', signal: limit });
      const next = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && next) {
        await res.body?.cancel();
        const to = new URL(next, url);
        if (to.protocol !== 'https:' || !HOSTS.has(to.host)) throw new Error(`Unexpected redirect to ${to.host}`);
        url = to.href;
        continue;
      }
      if (res.ok && res.body) return await readLimited(res.body);
      await res.body?.cancel();
      if (res.status === 404) throw new UserError(404, ref === 'HEAD' ? 'GitHub has no public project at this link. It may be private or misspelled.' : 'GitHub has no public project or branch at this link.');
      if (res.status === 429) throw new UserError(503, 'GitHub is limiting downloads right now. Try again in a few minutes.');
      throw new Error(`GitHub answered ${res.status}`);
    }
    throw new Error('Too many redirects');
  } catch (err) {
    if (err instanceof UserError || signal.aborted) throw err;
    if (limit.aborted) throw new UserError(504, 'The download from GitHub took too long.');
    console.error('Download failed:', err);
    throw new UserError(502, 'The project could not be downloaded from GitHub. Try again.');
  }
}

async function readLimited(body: ReadableStream<Uint8Array>): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of body) {
    size += part.length;
    if (size > MAX_MB * 1024 * 1024) throw new UserError(413, `This project is over ${MAX_MB} MB.`);
    parts.push(part);
  }
  return Buffer.concat(parts);
}
