import type { CodeMap } from '../../server/src/map/types.ts';

export type { CodeMap };

export interface User {
  name: string;
}

export interface ProjectInfo {
  id: string;
  name: string;
  origin: 'github' | 'zip';
  repo: string | null;
  createdAt: string;
}

export interface Project extends ProjectInfo {
  commit: string | null;
  skipped: { file: string; reason: string }[];
  hidden: { file: string; line: number }[];
  map: CodeMap;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, 'The server could not be reached. Check your connection and try again.');
  }
  const body = res.headers.get('content-type')?.includes('json') ? await res.json() : undefined;
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'Something went wrong. Try again.');
  return body as T;
}

export const api = {
  /** Nobody when not signed in. */
  me: () => call<User>('/auth/me').catch((err) => {
    if (err.status === 401) return undefined;
    throw err;
  }),
  logout: () => call<void>('/auth/logout', { method: 'POST' }),
  projects: () => call<ProjectInfo[]>('/projects'),
  project: (id: string) => call<Project>(`/projects/${id}`),
  file: (id: string, path: string) => call<{ content: string }>(`/projects/${id}/file?${new URLSearchParams({ path })}`),
  addLink: (link: string) => call<Project>('/projects/github', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ link }) }),
  addZip: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return call<Project>('/projects/zip', { method: 'POST', body: form });
  },
  remove: (id: string) => call<void>(`/projects/${id}`, { method: 'DELETE' }),
};

/** The text of an error, for showing to the person. */
export const messageOf = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
