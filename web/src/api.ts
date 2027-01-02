import type { Edits } from '../../server/src/documents/edits.ts';
import type { Answers } from '../../server/src/documents/questions.ts';
import type { Kind, Reader, Written } from '../../server/src/documents/readers.ts';
import type { Redo } from '../../server/src/documents/redo.ts';
import type { SharedDocument } from '../../server/src/shared.ts';
import type { CodeMap } from '../../server/src/map/types.ts';

export type { CodeMap, SharedDocument };

export interface Options {
  github: boolean;
  /** Where the link for a new password goes. */
  reset: 'email' | 'terminal' | 'off';
}

export interface Account {
  /** False for people who use GitHub. */
  password: boolean;
  projects: number;
}

export interface User {
  name: string;
  /** Without an account. Their projects are deleted after a day. */
  guest: boolean;
}

export interface ProjectInfo {
  id: string;
  name: string;
  origin: 'github' | 'zip' | 'folder';
  repo: string | null;
  /** The ready-made one. */
  example: boolean;
  createdAt: string;
}

export interface Project extends ProjectInfo {
  commit: string | null;
  skipped: { file: string; reason: string }[];
  hidden: { file: string; line: number }[];
  map: CodeMap;
  /** To questions the code can't answer. */
  answers: Answers;
}

/** How many files the AI has read. */
export interface Progress {
  available: boolean;
  new: number;
  waiting: number;
  done: number;
  failed: number;
  leftOut: number;
}

export interface Explained {
  file: string;
  summary: string;
  tags: string[];
  facts: { id: string; statement: string; lines: [number, number]; quote: string }[];
}

/** A summary or report. */
export interface SavedDocument {
  id: string;
  kind: Kind;
  reader: Reader;
  about: string;
  status: 'waiting' | 'done' | 'failed';
  content: Written | null;
  /** What the person changed in it. */
  edits: Edits | null;
  /** The section that was written again last, until the person keeps it or takes it back. */
  redo: Redo | null;
  /** The sentences of that section from before, for comparing. */
  old: string[] | null;
  /** The secret part of its link, if it is shared. */
  share: string | null;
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

const send = (method: string) => <T>(path: string, body: unknown) => call<T>(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const post = send('POST');
const put = send('PUT');

export const api = {
  /** Nobody when not signed in. */
  me: () => call<User>('/auth/me').catch((err) => {
    if (err.status === 401) return undefined;
    throw err;
  }),
  options: () => call<Options>('/auth/options'),
  guest: () => post<User>('/auth/guest', {}),
  signup: (email: string, password: string) => post<User>('/auth/signup', { email, password }),
  login: (email: string, password: string) => post<User>('/auth/login', { email, password }),
  forgot: (email: string) => post<object>('/auth/forgot', { email }),
  reset: (token: string, password: string) => post<User>('/auth/reset', { token, password }),
  account: () => call<Account>('/auth/account'),
  /** The proof is the password, or the name of someone who uses GitHub. */
  deleteAccount: (proof: string) => post<void>('/auth/delete-account', { proof }),
  logout: () => call<void>('/auth/logout', { method: 'POST' }),
  /** Gives the person their own copy, or the one they have. */
  example: () => post<{ id: string }>('/projects/example', {}),
  projects: () => call<ProjectInfo[]>('/projects'),
  project: (id: string) => call<Project>(`/projects/${id}`),
  file: (id: string, path: string) => call<{ content: string }>(`/projects/${id}/file?${new URLSearchParams({ path })}`),
  progress: (id: string) => call<Progress>(`/projects/${id}/progress`),
  explain: (id: string) => call<Progress>(`/projects/${id}/read`, { method: 'POST' }),
  facts: (id: string) => call<Explained[]>(`/projects/${id}/facts`),
  documents: (id: string) => call<SavedDocument[]>(`/projects/${id}/documents`),
  write: (id: string, { kind, reader, about }: Pick<SavedDocument, 'kind' | 'reader' | 'about'>) => post<{ id: string }>(`/projects/${id}/documents`, { kind, reader, about }),
  edit: (id: string, document: string, edits: Edits | null) => put<void>(`/projects/${id}/documents/${document}`, { edits }),
  redo: (id: string, document: string, order: { section: number; title: string; about: string }) => post<void>(`/projects/${id}/documents/${document}/redo`, order),
  /** Keeps the new section, or brings back the old one. */
  keep: (id: string, document: string, keep: boolean) => put<void>(`/projects/${id}/documents/${document}/redo`, { keep }),
  answer: (id: string, answers: Answers) => put<Answers>(`/projects/${id}/answers`, { answers }),
  removeDocument: (id: string, document: string) => call<void>(`/projects/${id}/documents/${document}`, { method: 'DELETE' }),
  share: (id: string, document: string, on: boolean) => call<void>(`/projects/${id}/documents/${document}/share`, { method: on ? 'POST' : 'DELETE' }),
  /** For someone with a link. */
  shared: (token: string) => call<SharedDocument>(`/shared/${encodeURIComponent(token)}`),
  addLink: (link: string) => post<Project>('/projects/github', { link }),
  /** A folder is packed into a ZIP first. */
  addFile: (kind: 'zip' | 'folder', file: Blob, name: string) => {
    const form = new FormData();
    form.append('file', file, name);
    return call<Project>(`/projects/${kind}`, { method: 'POST', body: form });
  },
  remove: (id: string) => call<void>(`/projects/${id}`, { method: 'DELETE' }),
};

/** The text of an error, for showing to the person. */
export const messageOf = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
