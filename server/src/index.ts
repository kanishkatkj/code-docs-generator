import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 3001);
// Only this computer can reach it until there is a sign-in.
createApp().listen(port, '127.0.0.1', (err) => {
  if (err) throw err;
  console.log(`Listening on http://localhost:${port}`);
});
