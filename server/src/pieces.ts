import ts from 'typescript';
import { isCode } from './files.ts';

/** Part of a file, with the number of its first line. */
export interface FilePiece {
  text: string;
  line: number;
}

/** In lines. In longer texts, a small model finds nothing or copies badly. */
const SIZE = 60;
const MAX_PIECES = 16;

/** Cuts a long file between its functions, so each piece makes sense. A file that isn't long stays whole. */
export function piecesOf(file: string, content: string): FilePiece[] {
  const text = content.replaceAll('\r\n', '\n');
  const lines = text.split('\n');
  if (lines.length <= SIZE * 1.5) return [{ text, line: 1 }];
  // A very long file gets bigger pieces instead of more of them.
  const size = Math.max(SIZE, Math.ceil(lines.length / (MAX_PIECES / 2)));
  const cuts = isCode(file) ? codeCuts(file, text, size) : lines.flatMap((l, i) => (!l.trim() ? [i + 1] : []));
  const pieces: FilePiece[] = [];
  let start = 0;
  let last = 0;
  const add = (end: number) => {
    const part = lines.slice(start, end).join('\n');
    if (part.trim()) pieces.push({ text: part, line: start + 1 });
    start = end;
  };
  for (const cut of [...new Set([...cuts, lines.length])].sort((a, b) => a - b)) {
    if (cut - start > size && last > start) add(last);
    last = cut;
  }
  add(lines.length);
  return pieces;
}

/** Lines where something new starts: functions and the like, and inside ones that are too long, their own parts. */
function codeCuts(file: string, text: string, size: number): number[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true);
  const lineOf = (at: number) => source.getLineAndCharacterOfPosition(at).line;
  const cuts: number[] = [];
  const waiting: ts.Node[] = [...source.statements];
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    // Comments stay with what comes after them.
    const comment = ts.getLeadingCommentRanges(text, node.getFullStart())?.find((c) => lineOf(c.pos) > lineOf(node!.getFullStart()) || node!.getFullStart() === 0);
    const isPart = ts.isStatement(node) || ts.isClassElement(node);
    if (isPart) cuts.push(lineOf(comment?.pos ?? node.getStart(source)));
    if (lineOf(node.end) - lineOf(node.getStart(source)) > size) node.forEachChild((child) => { waiting.push(child); });
  }
  return cuts;
}
