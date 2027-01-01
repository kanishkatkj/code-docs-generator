import ts from 'typescript';
import { isCode } from './files.ts';

export type QuoteProblem = 'not in the file' | 'in several places' | 'too short' | 'too long' | 'only a comment' | 'only a name';

const MAX_LINES = 40;
/** Letters and digits a quote needs, so that something like `});` can't prove anything. */
const MIN_LETTERS = 6;

/**
 * Finds a quote in a file, character for character. A quote that isn't there was made up.
 * Only spaces and line breaks may differ, because models change those when they copy code.
 * Returns the real text from the file with its lines, or what is wrong with the quote.
 */
export function findQuote(file: string, content: string, quote: string): { lines: [number, number]; quote: string } | QuoteProblem {
  // Windows and other computers end lines differently, which says nothing about the code.
  const text = content.replaceAll('\r\n', '\n');
  const wanted = quote.replaceAll('\r\n', '\n').trim();
  if ((wanted.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < MIN_LETTERS) return 'too short';
  if (wanted.split('\n').length > MAX_LINES) return 'too long';
  const places = text.includes(wanted) ? exactPlaces(text, wanted) : placesWithoutSpaces(text, wanted);
  if (!places.length) return 'not in the file';
  // With two places, the lines shown to people could be the wrong ones.
  if (places.length > 1) return 'in several places';
  const [start, end] = places[0];
  const real = text.slice(start, end);
  if (real.split('\n').length > MAX_LINES) return 'too long';
  // A comment says what someone meant, or used to mean. Only code proves what happens.
  const shows = whatItShows(file, text, start, end);
  if (shows !== 'code') return shows;
  const first = lineAt(text, start);
  return { lines: [first, first + real.split('\n').length - 1], quote: real };
}

/** Up to two places, because more doesn't change anything. */
function exactPlaces(text: string, wanted: string): [number, number][] {
  const first = text.indexOf(wanted);
  const second = text.indexOf(wanted, first + 1);
  return [first, second].filter((at) => at >= 0).map((at) => [at, at + wanted.length]);
}

function placesWithoutSpaces(text: string, wanted: string): [number, number][] {
  const positions: number[] = [];
  let packed = '';
  for (const { 0: part, index } of text.matchAll(/\S+/g)) {
    packed += part;
    for (let i = 0; i < part.length; i++) positions.push(index + i);
  }
  const short = wanted.replace(/\s+/g, '');
  return packed.includes(short) ? exactPlaces(packed, short).map(([from, to]) => [positions[from], positions[to - 1] + 1]) : [];
}

const lineAt = (text: string, at: number) => text.slice(0, at).split('\n').length;

/**
 * An import, or the first line of a function or class, only proves that something with that name exists.
 * What it does is in its body, and a name can promise anything.
 */
function whatItShows(file: string, text: string, start: number, end: number): 'code' | 'only a comment' | 'only a name' {
  if (!isCode(file)) {
    // From the start of the line, because a quote can begin in the middle of a comment.
    const first = text.lastIndexOf('\n', start - 1) + 1;
    const last = text.indexOf('\n', end);
    const code = text.slice(first, last < 0 ? undefined : last).replace(/'[^'\n]*'|(--|\/\/|#).*/g, (all, comment) => (comment ? ' '.repeat(all.length) : all));
    return /[\p{L}\p{N}]/u.test(code.slice(start - first, end - first)) ? 'code' : 'only a comment';
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, false);
  let named = false;
  const waiting: { node: ts.Node; inName: boolean }[] = [{ node: source, inName: false }];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { node, inName } = next;
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) continue;
    const from = node.getStart(source);
    if (from >= end || node.end <= start) continue;
    const parts = inName ? undefined : behindTheName(node);
    const children = node.getChildren(source);
    if (parts) waiting.push(...parts.map((part) => ({ node: part, inName: false })));
    if (children.length) waiting.push(...children.map((child) => ({ node: child, inName: inName || !!parts })));
    else if (node.kind !== ts.SyntaxKind.EndOfFileToken && node.end > from) {
      if (!inName) return 'code';
      named = true;
    }
  }
  return named ? 'only a name' : 'only a comment';
}

/** The parts that say more than a name, for imports and for things that have a name and a body. */
function behindTheName(node: ts.Node): ts.Node[] | undefined {
  if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node)) return [];
  if (ts.isFunctionLike(node) && 'body' in node && node.body) {
    const body = node.body as ts.Node;
    const defaults = node.parameters.flatMap((p) => [...(ts.isObjectBindingPattern(p.name) ? p.name.elements.map((e) => e.initializer) : []), p.initializer]).filter((d) => d !== undefined);
    return [...defaults, ...(ts.isBlock(body) ? body.statements : [body])];
  }
  if (ts.isClassLike(node)) return [...(node.heritageClauses ?? []), ...node.members];
  if (ts.isInterfaceDeclaration(node)) return [...(node.heritageClauses ?? []), ...node.members];
  if (ts.isEnumDeclaration(node)) return [...node.members];
  if (ts.isVariableStatement(node) && node.declarationList.declarations.every(holdsFunction)) return node.declarationList.declarations.map((d) => d.initializer!);
  return undefined;
}

const holdsFunction = (d: ts.VariableDeclaration) => !!d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer));
