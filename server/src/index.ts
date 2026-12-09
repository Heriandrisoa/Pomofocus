import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { buildApp } from './app.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const port = Number(process.env.PORT ?? 3000);
// 0.0.0.0 so the Android app can reach the server over the local network.
const host = process.env.HOST ?? '0.0.0.0';

const { app } = await buildApp({
  dbFile: resolve(process.env.DB_FILE ?? resolve(root, 'data/pomofocus.db')),
  webDir: resolve(root, 'web/dist'),
  logger: true,
});

await app.listen({ port, host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void app.close().then(() => process.exit(0));
  });
}
