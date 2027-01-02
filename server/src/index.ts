import { fileURLToPath } from 'node:url';
import { chooseAi } from './ai.ts';
import { createApp } from './app.ts';
import { removeOldGuests } from './auth.ts';
import { migrate, openDb } from './db.ts';
import { startJobs } from './jobs.ts';
import { smtpMailer, terminalMailer } from './mail.ts';

const { env } = process;
const production = env.NODE_ENV === 'production';

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Set the ${name} environment variable.`);
  return value;
}

const github = env.GITHUB_CLIENT_ID || env.GITHUB_CLIENT_SECRET
  ? { clientId: required('GITHUB_CLIENT_ID'), clientSecret: required('GITHUB_CLIENT_SECRET') }
  : undefined;
if (!github) console.log("GitHub sign-in is off. Email accounts and guests work without it.");

const mailer = env.SMTP_URL ? smtpMailer(env.SMTP_URL, required('MAIL_FROM')) : production ? undefined : terminalMailer;
if (!mailer) console.log("No email service is set, so forgotten passwords can't be replaced. See the README.");

// Hosting services usually wipe local files on each deploy, so production must not use them.
const db = await openDb(production ? required('DATABASE_URL') : env.DATABASE_URL, fileURLToPath(new URL('../../data/db', import.meta.url)));
await migrate(db);
const cleanUp = () => removeOldGuests(db).catch((err) => console.error('Old guests could not be deleted:', err));
await cleanUp();
setInterval(cleanUp, 60 * 60_000).unref();
const ai = chooseAi(env.AI_MODEL);
const jobs = ai && await startJobs(db, ai);

const port = Number(production ? required('PORT') : (env.PORT ?? 3001));
const appUrl = (production ? required('APP_URL') : (env.APP_URL ?? `http://localhost:${port}`)).replace(/\/$/, '');
// On your own computer, only that computer can reach it.
const server = createApp({ db, github, mailer, appUrl, production, jobs, webDir: fileURLToPath(new URL('../../web/dist', import.meta.url)) }).listen(port, production ? '0.0.0.0' : '127.0.0.1', (err) => {
  if (err) throw err;
  console.log(`Listening on ${appUrl}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await jobs?.stop();
      await db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
