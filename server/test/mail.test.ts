import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { test } from 'node:test';
import { smtpMailer } from '../src/mail.ts';

test('sends an email through an SMTP server, with the whole link', async (t) => {
  const got: string[] = [];
  let reading = false;
  // The few words of SMTP that a mail server needs to accept one email.
  const server = createServer((socket) => {
    let rest = '';
    socket.write('220 ready\r\n');
    socket.on('data', (data) => {
      const lines = (rest + data).split('\r\n');
      rest = lines.pop()!;
      for (const line of lines) {
        got.push(line);
        if (reading && line !== '.') continue;
        socket.write(line === 'DATA' ? '354 go on\r\n' : '250 ok\r\n');
        reading = line === 'DATA';
      }
    });
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const link = `https://docs.example/reset#${'aB-_'.repeat(11)}`;
  await smtpMailer(`smtp://127.0.0.1:${(server.address() as AddressInfo).port}`, 'Code docs <docs@example.com>')
    .send({ to: 'maya@example.com', subject: 'Choose a new password', text: `Here:\n${link}\n\nIt's for you.` });
  assert.ok(got.includes('MAIL FROM:<docs@example.com>') && got.includes('RCPT TO:<maya@example.com>'));
  assert.ok(got.includes('Subject: Choose a new password'));
  // Long lines may be folded with "=" at the end, which mail programs undo.
  assert.ok(got.join('\n').replaceAll('=\n', '').includes(link));
});
