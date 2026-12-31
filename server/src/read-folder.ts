import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor']);
const WANTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|css|scss|sql|md|html|ya?ml|prisma)$/;
const UNWANTED = /\.min\.|(^|-)lock\.|^\.env/;

/** Reads the text files of a project on this computer. Doesn't follow links out of the folder. */
export async function readFolder(root: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  async function read(dir: string): Promise<void> {
    for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
      const name = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) await read(name);
      } else if (entry.isFile() && WANTED.test(entry.name) && !UNWANTED.test(entry.name)) {
        files.set(name, await readFile(path.join(root, name), 'utf8'));
      }
    }
  }
  await read('');
  return files;
}
