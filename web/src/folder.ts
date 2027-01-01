import { strToU8, zipSync } from 'fflate';
import { mayHoldSecrets, skipFolder, wantFile } from '../../server/src/files.ts';

const MB = 1024 * 1024;
/** The server leaves out files over this size, so their content isn't sent. */
const FILE_BYTES = MB / 2;
const TEXT_BYTES = 10 * MB;

export interface Found {
  /** The path inside the project, without the project's own folder. */
  path: string;
  file: File;
}

/** What the person can read when a folder can't be used. */
export class FolderError extends Error {}

const wanted = (path: string) => {
  const parts = path.split('/');
  const name = parts.pop()!;
  return !parts.some(skipFolder) && (wantFile(name) || mayHoldSecrets(name));
};

/** The files of a folder chosen with the browser's own window. */
export function fromPicker(list: Iterable<File>): { name: string; found: Found[] } {
  const all = [...list];
  const name = all[0]?.webkitRelativePath.split('/')[0] ?? '';
  return { name, found: all.map((file) => ({ path: file.webkitRelativePath.slice(name.length + 1), file })).filter((f) => wanted(f.path)) };
}

/** The files of a folder that was dropped on the page. Folders like node_modules aren't even opened. */
export async function fromDrop(root: FileSystemDirectoryEntry): Promise<{ name: string; found: Found[] }> {
  const found: Found[] = [];
  async function read(dir: FileSystemDirectoryEntry, before: string): Promise<void> {
    const reader = dir.createReader();
    // The browser gives the list in parts, and an empty part at the end.
    for (;;) {
      const entries = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail));
      if (!entries.length) return;
      for (const entry of entries) {
        const path = before + entry.name;
        if (entry.isDirectory) {
          if (!skipFolder(entry.name)) await read(entry as FileSystemDirectoryEntry, `${path}/`);
        } else if (wanted(path)) {
          found.push({ path, file: await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail)) });
        }
      }
    }
  }
  await read(root, '');
  return { name: root.name, found };
}

/**
 * Packs the text files of a folder into a ZIP. Files that may hold secrets go in empty and very big ones
 * as zeros, so the server can list them as left out without ever getting their content.
 */
export async function packFolder(found: Found[]): Promise<Uint8Array<ArrayBuffer>> {
  if (!found.length) throw new FolderError('No JavaScript or TypeScript files were found in this folder.');
  const readable = ({ path, file }: Found) => !mayHoldSecrets(path) && file.size <= FILE_BYTES;
  if (found.filter(readable).reduce((sum, f) => sum + f.file.size, 0) > TEXT_BYTES) throw new FolderError('This folder has over 10 MB of text files. Choose a smaller part of the project.');
  const files: [string, Uint8Array][] = [];
  for (const f of found) {
    const content = readable(f) ? new Uint8Array(await f.file.arrayBuffer()) : mayHoldSecrets(f.path) ? strToU8('') : new Uint8Array(FILE_BYTES + 1);
    files.push([f.path, content]);
  }
  return zipSync(Object.fromEntries(files));
}
