import { isCode } from './files.ts';

/** Something the author wrote down in the code to do later. */
export interface Note {
  text: string;
  file: string;
  lines: [number, number];
}

const MAX_NOTES = 30;
/** Only capital letters right after the start of a comment, because "todo" is also a normal word in many apps. */
const NOTE = /(?:^|\s)(?:\/\/+|\/?\*+|--)\s*@?((?:TODO|FIXME)\b.*)$/;

/** TODO and FIXME comments, word for word. They are the only plans that code can prove. */
export function notesIn(files: { path: string; content: string }[]): Note[] {
  return files.filter((f) => isCode(f.path) || f.path.endsWith('.sql')).flatMap(({ path, content }) => content.split('\n').flatMap((line, i): Note[] => {
    const text = NOTE.exec(line.trimEnd().slice(0, 1000))?.[1].replace(/\*\/.*$/, '').trim();
    return text ? [{ text: text.length > 200 ? `${text.slice(0, 200)}…` : text, file: path, lines: [i + 1, i + 1] }] : [];
  })).slice(0, MAX_NOTES);
}
