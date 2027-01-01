import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hideSecrets } from '../src/secrets.ts';

const hide = (text: string) => {
  const { files, hidden } = hideSecrets(new Map([['a.ts', text]]));
  return { text: files.get('a.ts')!, lines: hidden.map((h) => h.line) };
};
// Put together here, so that no real-looking key is written in this file.
const x = (n: number) => 'aB3dE6gH'.repeat(40).slice(0, n);
const PEM = ['-----BEGIN RSA PRIVATE', 'KEY-----\nabc123\nxyz\n-----END RSA PRIVATE', 'KEY-----'].join(' ');

test('hides keys wherever they are, without moving anything', () => {
  const keys = [`AKIA${'ABCD1234'.repeat(2)}`, `ghp_${x(36)}`, `github_pat_${x(60)}`, `sk-ant-api03-${x(60)}`, `sk_live_${x(24)}`, `xoxb-${x(30)}`, `AIza${x(35)}`, `npm_${x(36)}`, `eyJ${x(20)}.eyJ${x(30)}.${x(43)}`, `SG.${x(22)}.${x(43)}`];
  for (const key of keys) {
    const before = `// one\nconst a = call("${key}"); // end`;
    const { text, lines } = hide(before);
    assert.equal(text, before.replace(key, '*'.repeat(key.length)), key);
    assert.deepEqual(lines, [2]);
  }
});

test('hides private keys over several lines', () => {
  const { text, lines } = hide(`a\nconst k = \`${PEM}\`;\nb`);
  assert.deepEqual(text.split('\n').length, `a\n${PEM}\nb`.split('\n').length);
  assert.ok(!text.includes('abc123') && text.endsWith('`;\nb'));
  assert.deepEqual(lines, [2]);
});

test('hides passwords in addresses and in names that say so', () => {
  assert.equal(hide(`open('postgres://admin:hunter22@db.example.com/app')`).text, `open('postgres://admin:********@db.example.com/app')`);
  for (const name of ['const JWT_SECRET =', 'apiKey:', '"password":', 'process.env.ACCESS_KEY_ID =', "config['token'] ="]) {
    const { text, lines } = hide(`${name} '${x(20)}'`);
    assert.equal(text, `${name} '${'*'.repeat(20)}'`);
    assert.deepEqual(lines, [1]);
  }
});

test('leaves ordinary code alone', () => {
  const code = [
    `const password = req.body.password;`, `label: 'password', hint: "At least 12 characters long"`, `passwordError: 'Use 8 or more letters'`,
    `const tokenUrl = 'https://github.com/login/oauth2/access'`, `secretPath: './secrets/file1234567.ts'`, "const token = `${prefix}-1234567890123`",
    `'postgres://user:\${PASSWORD}@host/db'`, `url = 'http://localhost:3000/@user'`, `.sk-chasing-dot-before-and-after {}`, `const tokenName = 'refreshTokenCookieName'`,
    `import x from '@scope/secret-token-1'`,
  ].join('\n');
  assert.deepEqual(hide(code), { text: code, lines: [] });
});

test('text made to be slow stays fast', () => {
  const start = performance.now();
  for (const part of ['-----BEGIN PRIVATE KEY-----', 'eyJ', 'sk-', 'secret', 'a://', 'password="', 'a:', 'SG.', 'secret_']) hide(part.repeat(500_000 / part.length));
  // It takes about 2 seconds, or more on a busy computer. Text that is really slow would take minutes.
  assert.ok(performance.now() - start < 20_000);
});
