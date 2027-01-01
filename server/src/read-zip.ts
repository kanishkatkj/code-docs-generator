import yauzl, { type Entry, type ZipFile } from 'yauzl';
import { baseName, isCode, mayHoldSecrets, skipFolder, wantFile } from './files.ts';
import { UserError } from './user-error.ts';

const MB = 1024 * 1024;
export const LIMITS = { entries: 100_000, codeFiles: 500, codeBytes: 2 * MB, fileBytes: MB / 2, textBytes: 10 * MB };

export interface Skipped {
  file: string;
  reason: 'may hold secrets' | 'too big' | 'link' | 'not text';
}

export interface Unpacked {
  /** The folder everything in the ZIP was in, if there was one. */
  folder?: string;
  files: Map<string, string>;
  /** Files left out that someone might expect to see. Installed packages and built files aren't listed. */
  skipped: Skipped[];
  /** GitHub puts the commit here. */
  comment: string;
}

/**
 * Reads the text files in a ZIP, in memory. Nothing is written to disk. Sizes are checked before
 * unpacking, and yauzl stops when a file turns out bigger than the ZIP said, so a small ZIP can't fill the memory.
 * `isRoot` means the top of the ZIP is the project itself, so an only folder in it isn't taken off.
 */
export async function readZip(zip: Buffer, isRoot = false): Promise<Unpacked> {
  try {
    const archive = await yauzl.fromBufferPromise(zip, { lazyEntries: true });
    if (archive.entryCount > LIMITS.entries) throw new UserError(413, 'This ZIP has too many files. Leave out node_modules and try again.');
    return await unpack(archive, isRoot);
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError(400, 'This ZIP could not be read. It may be damaged or unsafe.');
  }
}

async function unpack(archive: ZipFile, isRoot: boolean): Promise<Unpacked> {
  const entries: Entry[] = [];
  for await (const entry of archive.eachEntry()) {
    if (entry.fileName.includes('\0')) throw new Error('Unsafe name');
    if (!entry.fileName.endsWith('/') && !entry.fileName.startsWith('__MACOSX/')) entries.push(entry);
  }
  const folder = isRoot ? undefined : sharedFolder(entries.map((e) => e.fileName));
  const chosen: { file: string; entry: Entry }[] = [];
  const skipped: Skipped[] = [];
  for (const entry of entries) {
    const file = folder ? entry.fileName.slice(folder.length + 1) : entry.fileName;
    if (file.split('/').slice(0, -1).some(skipFolder)) continue;
    const reason = mayHoldSecrets(file) ? 'may hold secrets' : isLink(entry) ? 'link' : undefined;
    if (reason) skipped.push({ file, reason });
    else if (!wantFile(baseName(file))) continue;
    else if (entry.uncompressedSize > LIMITS.fileBytes) skipped.push({ file, reason: 'too big' });
    else chosen.push({ file, entry });
  }
  checkSize(chosen);

  const files = new Map<string, string>();
  for (const { file, entry } of chosen) {
    if (entry.isEncrypted()) throw new UserError(400, 'This ZIP has a password. Make one without a password and try again.');
    const text = decode(await read(archive, entry));
    if (text === undefined) skipped.push({ file, reason: 'not text' });
    else files.set(file, text);
  }
  return { folder, files, skipped, comment: archive.comment };
}

function checkSize(chosen: { file: string; entry: Entry }[]): void {
  const bytes = (list: typeof chosen) => list.reduce((sum, c) => sum + c.entry.uncompressedSize, 0);
  const code = chosen.filter((c) => isCode(c.file));
  if (!code.length) throw new UserError(422, 'No JavaScript or TypeScript files were found.');
  if (code.length > LIMITS.codeFiles) throw new UserError(413, `This project has ${code.length} code files. The limit is ${LIMITS.codeFiles}.`);
  if (bytes(code) > LIMITS.codeBytes) throw new UserError(413, `This project has ${(bytes(code) / MB).toFixed(1)} MB of code. The limit is ${LIMITS.codeBytes / MB} MB.`);
  if (bytes(chosen) > LIMITS.textBytes) throw new UserError(413, `This project has over ${LIMITS.textBytes / MB} MB of text files.`);
}

async function read(archive: ZipFile, entry: Entry): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of await archive.openReadStreamPromise(entry)) parts.push(part);
  return Buffer.concat(parts);
}

function decode(bytes: Buffer): string | undefined {
  // Windows tools sometimes save text as UTF-16, which starts with these two bytes.
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  const text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(bytes);
  return text.includes('\0') ? undefined : text;
}

const isLink = (entry: Entry) => ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;

/** The outer folder of a zipped project. A lone folder like `src` is part of the project, so it stays. */
function sharedFolder(names: string[]): string | undefined {
  const top = names[0]?.split('/')[0];
  if (!top || !names.every((n) => n.startsWith(`${top}/`))) return undefined;
  return names.some((n) => n === `${top}/package.json` || /^readme(\.|$)/i.test(n.slice(top.length + 1))) ? top : undefined;
}
