import ts from 'typescript';
import { isCode } from './files.ts';

export type QuoteProblem = 'not in the file' | 'in several places' | 'too short' | 'too long' | 'only a comment';

const MAX_LINES = 40;
/** Letters and digits a quote needs, so that something like `});` can't prove anything. */
const MIN_LETTERS = 6;

/**
 * Finds a quote in a file, character for character. A quote that isn't there was made up.
 * Returns its exact lines, or what is wrong with it.
 */
export function findQuote(file: string, content: string, quote: string): { lines: [number, number]; quote: string } | QuoteProblem {
  // Windows and other computers end lines differently, which says nothing about the code.
  const text = content.replaceAll('\r\n', '\n');
  const wanted = quote.replaceAll('\r\n', '\n').trim();
  if ((wanted.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < MIN_LETTERS) return 'too short';
  if (wanted.split('\n').length > MAX_LINES) return 'too long';
  const start = text.indexOf(wanted);
  if (start < 0) return 'not in the file';
  // With two places, the lines shown to people could be the wrong ones.
  if (text.indexOf(wanted, start + 1) >= 0) return 'in several places';
  const end = start + wanted.length;
  // A comment says what someone meant, or used to mean. Only code proves what happens.
  if (!hasCode(file, text, start, end)) return 'only a comment';
  const first = lineAt(text, start);
  return { lines: [first, first + wanted.split('\n').length - 1], quote: wanted };
}

const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length;

function hasCode(file: string, text: string, start: number, end: number): boolean {
  if (!isCode(file)) {
    // Whole lines, because a quote can start in the middle of a comment.
    const lines = text.slice(text.lastIndexOf('\n', start - 1) + 1, end).split('\n');
    return !lines.every((line) => /^\s*(--|\/\/|#|$)/.test(line));
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, false);
  const waiting: ts.Node[] = [source];
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) continue;
    const from = node.getStart(source);
    if (from >= end || node.end <= start) continue;
    const children = node.getChildren(source);
    if (children.length) waiting.push(...children);
    else if (node.kind !== ts.SyntaxKind.EndOfFileToken && node.end > from) return true;
  }
  return false;
}
