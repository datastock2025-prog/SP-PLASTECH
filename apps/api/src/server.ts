import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
// Side-effect import: loads .env into process.env before config.ts reads it (B1-013).
import './config.node.js';
import { config, resolveDevSecret } from './config.js';
import { getGlobalPool, initNodeDatabase, closeNodeDatabase } from './database.js';
import { createAuth, getSecurityPolicy } from './modules/identity/auth.js';
import { buildApp } from './app.js';
import { verifySchemaVersion } from './schemaMigrations.js';
import { bootstrap } from './db/firstRunSetup.js';
import { getJobBoss, stopJobBoss } from './jobs/index.js';
import { startChangeListener } from './core/events.js';
import { registerAccountingOutboxConsumers } from './modules/finance/outboxConsumer.js';
import { registerApOutboxConsumers } from './modules/finance/apOutboxConsumer.js';
import { registerInventoryOutboxConsumers } from './modules/finance/inventoryOutboxConsumer.js';
import { registerManufacturingOutboxConsumers } from './modules/finance/manufacturingOutboxConsumer.js';
import { registerQualityOutboxConsumers } from './modules/finance/qualityOutboxConsumer.js';
import { registerAnalyticsOutboxConsumers } from './modules/analytics/analyticsOutboxConsumer.js';
import { registerEinvoiceOutboxConsumers } from './workers/einvoiceOutboxHandler.js';
import { registerProductionSchedulingOutboxConsumers } from './modules/production-scheduling/outboxConsumer.js';
import { startOutboxWorkerAuto, stopOutboxWorker } from './workers/outboxWorker.js';

/**
 * Run a best-effort, non-critical startup task with a hard timeout.
 *
 * A background subsystem (pg-boss queue, change listener, cache warm-up) must
 * NEVER be able to block the HTTP server from listening. If it hangs or throws,
 * we log and continue — the API stays up and the subsystem degrades gracefully.
 */
async function bestEffort(label: string, fn: () => Promise<unknown>, timeoutMs = 8_000): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } catch (err: any) {
    console.warn(`[middleware] ${label} skipped (non-critical): ${err?.message ?? err}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function main() {
  config.root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  config.secret = resolveDevSecret();
  await initNodeDatabase();
  const schemaVersion = await verifySchemaVersion();
  console.log(`[middleware] database schema verified at migration version: ${schemaVersion}`);
  await bootstrap();
  // Pre-warm the security-policy cache so the first authenticated request is a
  // synchronous cache hit instead of paying the async DB round-trip on the hot
  // path. Best-effort: getSecurityPolicy() already falls back to defaults on error.
  await bestEffort('security-policy warm-up', () => getSecurityPolicy());

  const app = buildApp();
  const server = serve({ fetch: app.fetch, port: config.port }, () => console.log(`[middleware] listening on :${config.port}`));

  // §1M Phase 4 (Scale) — Worker/API split.
  //
  // When RUN_WORKERS_IN_API=false the background subsystems (pg-boss queue,
  // transactional-outbox poller, change listener) run in a SEPARATE `worker`
  // container (see src/worker-node.ts). This API container then serves
  // request/response traffic only, so a job backlog (bulk import, async export,
  // report generation) can never compete for the DB pool or event loop and
  // starve request latency.
  //
  // Default is `true` (single-process topology) so local `npm run dev` and any
  // deployment that has not yet added the worker service keep working unchanged.
  const runWorkersInApi = (process.env.RUN_WORKERS_IN_API ?? 'true').toLowerCase() !== 'false';

  let stopListener: (() => void) | undefined;
  if (runWorkersInApi) {
    // Start the background job queue and change listener AFTER the HTTP server
    // is listening, and never await them on the boot path. pg-boss runs DDL
    // against its own schema; if the DB role lacks DDL rights (or the DB is
    // slow) it can retry indefinitely. Previously this blocked serve() and
    // every request — including /health — timed out with HTTP 000. Now the API
    // is always reachable.
    void bestEffort('pg-boss queue', () => getJobBoss());

    // §1P.4 — Transactional Outbox. Register consumers synchronously (pure map
    // writes, zero I/O) and start the poller with `startOutboxWorkerAuto`,
    // which defers its first DB touch to the next macrotask and resolves active
    // tenants lazily. The HTTP server is already listening, so boot latency is
    // unaffected.
    registerAccountingOutboxConsumers();
    registerApOutboxConsumers();
    registerInventoryOutboxConsumers();
    registerManufacturingOutboxConsumers();
    registerQualityOutboxConsumers();
    registerAnalyticsOutboxConsumers();
    // §1V.4 — GST E-Invoice (IRP) consumer. Config is read from the runtime env;
    // registration is a pure map write (zero I/O), so boot latency is unaffected.
    registerEinvoiceOutboxConsumers({
      baseUrl: process.env.IRP_BASE_URL ?? '',
      apiKey: process.env.IRP_API_KEY ?? '',
    });
    // Production Scheduling Control Tower — SSE fan-out consumer (pure map write, zero I/O).
    registerProductionSchedulingOutboxConsumers();
    startOutboxWorkerAuto();

    stopListener = startChangeListener((getGlobalPool() as any).options);
  } else {
    console.log('[middleware] RUN_WORKERS_IN_API=false — background workers run in the separate `worker` container');
  }

  const shutdown = async () => {
    server.close();
    stopListener?.();
    if (runWorkersInApi) {
      stopOutboxWorker();
      await stopJobBoss();
    }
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
