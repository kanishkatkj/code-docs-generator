import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { skipFolder, wantFile } from './files.ts';

/** Reads the text files of a project on this computer. Doesn't follow links out of the folder. */
export async function readFolder(root: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  async function read(dir: string): Promise<void> {
    for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
      const name = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipFolder(entry.name)) await read(name);
      } else if (entry.isFile() && wantFile(entry.name)) {
        files.set(name, await readFile(path.join(root, name), 'utf8'));
      }
    }
  }
  await read('');
  return files;
}
