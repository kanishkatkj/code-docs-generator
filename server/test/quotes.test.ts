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
  for (const quote of ['scryptSync(password, salt, 32)', 'scryptsync(password, salt, 64)', 'scryptSync(password,salt,64)', 'scryptSync(password, … 64)', 'scryptSync(password, salt, 64); // safe']) assert.equal(find(quote), 'not in the file', quote);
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
