import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findQuote } from '../src/quotes.ts';

const CODE = `import { scryptSync } from 'node:crypto';

/** Hashes with bcrypt, says this old comment. */
export function hash(password: string, salt: string) {
  // the length is 64 bytes
  return scryptSync(password, salt, 64);
}

export const a = clean(input);
export const b = clean(input);
`;
const find = (quote: string, content = CODE, file = 'a.ts') => findQuote(file, content, quote);

test('finds a quote and its exact lines', () => {
  assert.deepEqual(find('scryptSync(password, salt, 64)'), { lines: [6, 6], quote: 'scryptSync(password, salt, 64)' });
  const several = `export function hash(password: string, salt: string) {\n  // the length is 64 bytes\n  return scryptSync(password, salt, 64);\n}`;
  assert.deepEqual(find(`\n  ${several}\n`), { lines: [4, 7], quote: several });
});

test('refuses quotes that were changed in any way', () => {
  for (const quote of ['scryptSync(password, salt, 32)', 'scryptsync(password, salt, 64)', 'scryptSync(password, … 64)', 'scryptSync(password, salt, 64); // safe']) assert.equal(find(quote), 'not in the file', quote);
});

test('refuses quotes that prove nothing or could be anywhere', () => {
  assert.equal(find('clean(input);'), 'in several places');
  assert.equal(find('});'), 'too short');
  assert.equal(find(''), 'too short');
  assert.equal(find('const x = 1;\n'.repeat(41), 'const x = 1;\n'.repeat(41)), 'too long');
});

test('a comment alone proves nothing, even next to code', () => {
  assert.equal(find('Hashes with bcrypt'), 'only a comment');
  assert.equal(find('// the length is 64 bytes'), 'only a comment');
  assert.notEqual(find('const x = 1; // sends an email', 'const x = 1; // sends an email'), 'only a comment');
  assert.equal(find('sends an email', 'const x = 1; // sends an email'), 'only a comment');
  assert.equal(find('deleted rows stay', '-- deleted rows stay\nCREATE TABLE a (b int);', 'a.sql'), 'only a comment');
  assert.deepEqual(find('CREATE TABLE a', '-- deleted rows stay\nCREATE TABLE a (b int);', 'a.sql'), { lines: [2, 2], quote: 'CREATE TABLE a' });
});

test('text that looks like a comment but is code', () => {
  assert.notEqual(find('https://example.com/api', `const url = 'https://example.com/api';`), 'only a comment');
  assert.notEqual(find('/* not a comment */', 'const t = `/* not a comment */`;'), 'only a comment');
  assert.notEqual(find('Hello // world', 'const x = <p>Hello // world</p>;', 'a.tsx'), 'only a comment');
});

test('Windows line endings make no difference', () => {
  const windows = CODE.replaceAll('\n', '\r\n');
  assert.deepEqual((find('scryptSync(password, salt, 64);\n}', windows) as any).lines, [6, 7]);
  assert.deepEqual((find('scryptSync(password, salt, 64);\r\n}') as any).lines, [6, 7]);
});

test('a name is not a proof, but what stands behind it is', () => {
  const code = `import { a } from './a.ts';
import './styles.css';
export async function save(user: User, tries = 3): Promise<void> {
  await db.insert(user);
}
export const remove = async (id: string) => {
  await db.delete(id);
};
const double = (n: number) => n * 2;
export const LIMIT = 20;
export class Queue extends Base {
  private waiting = 0;
  next(): Job { return this.jobs.shift()!; }
}
export interface Person {
  name?: string;
}
type Id = string | number;
`;
  const shows = (quote: string) => {
    const found = findQuote('x.ts', code, quote);
    return typeof found === 'string' ? found : 'fine';
  };
  for (const name of ["import { a } from './a.ts';", "import './styles.css';", 'export async function save(user: User', 'export const remove = async (id: string) => {', 'export class Queue', 'next(): Job {', 'export interface Person {']) {
    assert.equal(shows(name), 'only a name', name);
  }
  for (const real of ['tries = 3', 'await db.insert(user);', 'remove = async (id: string) => {\n  await db.delete(id);', 'double = (n: number) => n * 2', 'LIMIT = 20', 'Queue extends Base', 'private waiting = 0', 'next(): Job { return this.jobs', 'name?: string;', 'type Id = string | number']) {
    assert.equal(shows(real), 'fine', real);
  }
});

test('in SQL, a comment behind the code proves nothing either', () => {
  const sql = "CREATE TABLE notes (\n  page integer, -- empty for short notes\n  kind text DEFAULT '-- none yet'\n);\n";
  assert.equal(findQuote('a.sql', sql, '-- empty for short notes'), 'only a comment');
  assert.equal(findQuote('a.sql', sql, 'empty for short'), 'only a comment');
  assert.equal(typeof findQuote('a.sql', sql, 'page integer, -- empty for short notes'), 'object');
  assert.equal(typeof findQuote('a.sql', sql, 'none yet'), 'object');
});

test('other spacing is fine, and gives the real text back', () => {
  const code = 'let a = 1;\nfunction stop() {\n\tif (busy) return;\n\n\tfree.resolve();\n}\nconst x = { one: 1 };\n';
  assert.deepEqual(findQuote('a.ts', code, 'if (busy) return; free.resolve();'), { lines: [3, 5], quote: 'if (busy) return;\n\n\tfree.resolve();' });
  assert.deepEqual(findQuote('a.ts', code, 'const x = {one: 1}'), { lines: [7, 7], quote: 'const x = { one: 1 }' });
  assert.equal(findQuote('a.ts', code, 'if (busy) return; free.reject();'), 'not in the file');
  assert.equal(findQuote('a.ts', 'go(first, second);\ngo(first,second);', 'go( first, second );'), 'in several places');
});
