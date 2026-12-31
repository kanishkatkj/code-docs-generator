import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { migrate, openDb } from './db.ts';

const { env } = process;
const production = env.NODE_ENV === 'production';

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Set the ${name} environment variable.`);
  return value;
}

const github = production || env.GITHUB_CLIENT_ID
  ? { clientId: required('GITHUB_CLIENT_ID'), clientSecret: required('GITHUB_CLIENT_SECRET') }
  : undefined;
if (!github) console.log("GitHub sign-in isn't set up. See .env.example.");

// Hosting services usually wipe local files on each deploy, so production must not use them.
const db = await openDb(production ? required('DATABASE_URL') : env.DATABASE_URL, fileURLToPath(new URL('../../data/db', import.meta.url)));
await migrate(db);

const port = Number(production ? required('PORT') : (env.PORT ?? 3001));
const appUrl = (production ? required('APP_URL') : (env.APP_URL ?? `http://localhost:${port}`)).replace(/\/$/, '');
// On your own computer, only that computer can reach it.
const server = createApp({ db, github, appUrl, production, webDir: fileURLToPath(new URL('../../web/dist', import.meta.url)) }).listen(port, production ? '0.0.0.0' : '127.0.0.1', (err) => {
  if (err) throw err;
  console.log(`Listening on ${appUrl}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
