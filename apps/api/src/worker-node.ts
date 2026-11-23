// ============================================================================
// §1M Phase 4 (Scale) — Standalone Worker Entrypoint
// ============================================================================
// Runs ONLY the background subsystems (pg-boss queue + transactional-outbox
// poller + Postgres change listener). It does NOT start an HTTP server.
//
// Why this exists: in the single-process topology the API container also ran
// the job queue and outbox poller. A job backlog (bulk import, async export,
// report generation) could then compete for the same DB connection pool and
// event loop as request/response traffic, starving request latency. Splitting
// the worker into its own container means a backlog can never starve the API.
//
// Topology:
//   api    container → HTTP request/response only (RUN_WORKERS_IN_API=false)
//   worker container → this file (pg-boss jobs + outbox + change listener)
//
// The worker is horizontally scalable: run N replicas; pg-boss and the outbox
// poller both use `FOR UPDATE SKIP LOCKED`, so replicas never double-process.
// ============================================================================

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// Side-effect import: loads .env into process.env before config.ts reads it (B1-013).
import './config.node.js';
import { config, resolveDevSecret } from './config.js';
import { getGlobalPool, initNodeDatabase, closeNodeDatabase } from './database.js';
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
 * Mirrors the helper in server.ts: a background subsystem must never be able
 * to block the worker from reaching its steady state. If it hangs or throws,
 * we log and continue — the worker degrades gracefully.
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
    console.warn(`[worker] ${label} skipped (non-critical): ${err?.message ?? err}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function main() {
  config.root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  config.secret = resolveDevSecret();

  await initNodeDatabase();
  const schemaVersion = await verifySchemaVersion();
  console.log(`[worker] database schema verified at migration version: ${schemaVersion}`);
  await bootstrap();

  // pg-boss runs DDL against its own schema; if the DB role lacks DDL rights
  // (or the DB is slow) it can retry indefinitely. Best-effort so the worker
  // still starts its outbox poller and change listener.
  void bestEffort('pg-boss queue', () => getJobBoss());

  // §1P.4 — Transactional Outbox. Register consumers synchronously (pure map
  // writes, zero I/O) and start the poller with `startOutboxWorkerAuto`, which
  // defers its first DB touch to the next macrotask and resolves active tenants
  // lazily.
  registerAccountingOutboxConsumers();
  registerApOutboxConsumers();
  registerInventoryOutboxConsumers();
  registerManufacturingOutboxConsumers();
  registerQualityOutboxConsumers();
  registerAnalyticsOutboxConsumers();
  // §1V.4 — GST E-Invoice (IRP) consumer. Config is read from the runtime env;
  // registration is a pure map write (zero I/O), so worker boot is unaffected.
  registerEinvoiceOutboxConsumers({
    baseUrl: process.env.IRP_BASE_URL ?? '',
    apiKey: process.env.IRP_API_KEY ?? '',
  });
  // Production Scheduling Control Tower — SSE fan-out consumer (pure map write, zero I/O).
  registerProductionSchedulingOutboxConsumers();
  startOutboxWorkerAuto();

  const stopListener = startChangeListener((getGlobalPool() as any).options);

  console.log('[worker] background subsystems online (pg-boss + outbox + change listener)');

  const shutdown = async () => {
    console.log('[worker] shutting down…');
    stopListener();
    stopOutboxWorker();
    await stopJobBoss();
    await closeNodeDatabase(getGlobalPool()!);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('uncaughtException', (err) => {
    console.error('[worker uncaughtException]', err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[worker unhandledRejection]', reason);
  });
}

main().catch((e) => {
  console.error('[worker fatal]', e);
  process.exit(1);
});
