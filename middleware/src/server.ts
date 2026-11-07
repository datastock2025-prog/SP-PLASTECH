import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { config, resolveDevSecret } from './config.js';
import { getGlobalPool, initNodeDatabase, closeNodeDatabase } from './database.js';
import { createAuth } from './modules/identity/auth.js';
import { buildApp } from './app.js';
import { verifySchemaVersion } from './schemaMigrations.js';
import { bootstrap } from './db/firstRunSetup.js';
import { getJobBoss, stopJobBoss } from './jobs/index.js';
import { startChangeListener } from './core/events.js';

async function main() {
  config.root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  config.secret = resolveDevSecret();
  await initNodeDatabase();
  const schemaVersion = await verifySchemaVersion();
  console.log(`[middleware] database schema verified at migration version: ${schemaVersion}`);
  await bootstrap();
  await getJobBoss();
  const stopListener = startChangeListener((getGlobalPool() as any).options);

  const app = buildApp();
  const server = serve({ fetch: app.fetch, port: config.port }, () => console.log(`[middleware] listening on :${config.port}`));
  const shutdown = async () => {
    server.close();
    stopListener();
    await stopJobBoss();
    await closeNodeDatabase(getGlobalPool()!);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('uncaughtException', (err) => {
    console.error('[middleware uncaughtException]', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[middleware unhandledRejection]', reason);
  });
}

main().catch((e) => {
  console.error('[fatal]', e);
  process.exit(1);
});
