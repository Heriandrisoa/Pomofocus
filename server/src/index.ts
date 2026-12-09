import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildApp } from './app.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
// 47615: unassigned by IANA and rarely used, so it doesn't clash with dev servers.
const port = Number(process.env.PORT ?? 47615);
// 0.0.0.0 so the Android app can reach the server over the local network.
const host = process.env.HOST ?? '0.0.0.0';

const { app } = await buildApp({
  dbFile: resolve(process.env.DB_FILE ?? resolve(root, 'data/pomofocus.db')),
  webDir: resolve(root, 'web/dist'),
  // The autostart launcher sets LOG_FILE (data/server.log); otherwise log to the console.
  logger: process.env.LOG_FILE ? { file: resolve(process.env.LOG_FILE) } : true,
});

await app.listen({ port, host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void app.close().then(() => process.exit(0));
  });
}
