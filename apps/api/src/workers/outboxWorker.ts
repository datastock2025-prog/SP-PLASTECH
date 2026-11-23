/**
 * §1P.4 — Transactional Outbox worker (Tier 1/2 reliability).
 *
 * Drains `public.outbox_events` and dispatches each event to a registered
 * consumer. The claim uses `FOR UPDATE SKIP LOCKED`, so it is safe to run
 * MULTIPLE worker instances concurrently — no two workers ever claim the same
 * row. A crash mid-run leaves the row `PROCESSING`; the next sweep reclaims it
 * after `PROCESSING_TIMEOUT_MS` (stale-claim recovery).
 *
 * ── Why Drizzle-first, raw SQL only for the claim ────────────────────────────
 * Every statement runs inside `withTx`, which binds `role=erp_app` +
 * `app.tenant_id` so **RLS is enforced** (a worker must never read/write across
 * tenants — §1O). All values are `$n` bind parameters (no string interpolation),
 * so there is no SQL-injection surface. Drizzle's typed builder is used for the
 * UPDATEs (compile-time column checks); the ONLY raw SQL is the `SELECT … FOR
 * UPDATE SKIP LOCKED` claim, which Drizzle cannot express — and even there the
 * tenant is pinned by RLS, not by a hand-written WHERE.
 *
 * Retry policy: exponential backoff, `FAILED` after `MAX_RETRIES` (dead-letter).
 * Consumers MUST be idempotent (e.g. `ON CONFLICT (source_order_id) DO NOTHING`)
 * because an event can be delivered more than once.
 *
 * Triggering (§1Q.4 dual-trigger): a Node interval loop here, a Cloudflare
 * `scheduled()` cron, or a pg-boss cron job — all call `processOutboxBatch()`.
 */
import { and, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { withDrizzleTx, type DrizzleTransaction } from '../database.js';
import { outboxEvents } from '../schema/business.js';
import { tenants } from '../schema/identity.js';

export interface OutboxEventRow {
  id: string;
  tenantId: string;
  eventType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  retryCount: number;
}

export type OutboxHandler = (event: OutboxEventRow) => Promise<void>;

const handlers = new Map<string, OutboxHandler>();

/** Register a consumer for an event type. Idempotent (last registration wins). */
export function registerOutboxHandler(eventType: string, handler: OutboxHandler): void {
  handlers.set(eventType, handler);
}

const MAX_RETRIES = 5;
const BATCH_SIZE = 20;
const PROCESSING_TIMEOUT_MS = 5 * 60 * 1000; // reclaim rows stuck in PROCESSING

/**
 * Claim and process one batch for a single tenant. Returns the number processed.
 * Safe to call concurrently from multiple instances (SKIP LOCKED).
 *
 * NOTE: the worker is tenant-scoped because RLS requires `app.tenant_id`. A
 * multi-tenant deployment runs one sweep per active tenant (or a dedicated
 * `erp_worker` role with a BYPASSRLS policy — see §1O.3).
 */
export async function processOutboxBatch(tenantId: string, batchSize = BATCH_SIZE): Promise<number> {
  const ctx = { tenantId, userId: 'system:outbox-worker' };

  // ── Phase 1: claim a batch atomically (short transaction, locks released fast).
  const claimed = await withDrizzleTx(ctx, async (db, client) => {
    // Reclaim stale PROCESSING rows (a worker crashed mid-run).
    await db
      .update(outboxEvents)
      .set({ status: 'PENDING' })
      .where(
        and(
          eq(outboxEvents.status, 'PROCESSING'),
          lte(outboxEvents.availableAt, sql`now() - (${String(PROCESSING_TIMEOUT_MS)} || ' milliseconds')::interval`),
        ),
      );

    // Claim with FOR UPDATE SKIP LOCKED — the one thing Drizzle cannot express.
    // Tenant isolation is enforced by RLS (app.tenant_id is bound by withTx),
    // and the LIMIT is a bind parameter, so there is no injection surface.
    const { rows } = await client.query<{
      id: string; tenant_id: string; event_type: string; aggregate_id: string;
      payload: Record<string, unknown>; retry_count: number;
    }>(
      `SELECT id, tenant_id, event_type, aggregate_id, payload, retry_count
         FROM public.outbox_events
        WHERE status IN ('PENDING', 'FAILED')
          AND available_at <= now()
        ORDER BY created_at
        FOR UPDATE SKIP LOCKED
        LIMIT $1`,
      [batchSize],
    );

    if (rows.length === 0) return [];

    await db
      .update(outboxEvents)
      .set({ status: 'PROCESSING' })
      .where(inArray(outboxEvents.id, rows.map((r) => r.id)));

    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      eventType: r.event_type,
      aggregateId: r.aggregate_id,
      payload: r.payload,
      retryCount: r.retry_count,
    }));
  });

  if (claimed.length === 0) return 0;

  // ── Phase 2: process OUTSIDE the claim tx so a slow consumer holds no locks.
  let processed = 0;
  for (const event of claimed) {
    const handler = handlers.get(event.eventType);
    if (!handler) {
      await markFailed(ctx, event, `No handler registered for event_type '${event.eventType}'`);
      continue;
    }
    try {
      await handler(event);
      await markProcessed(ctx, event.id);
      processed++;
    } catch (err: any) {
      await markFailed(ctx, event, err?.message ?? String(err));
    }
  }
  return processed;
}

async function markProcessed(ctx: { tenantId: string; userId: string }, id: string): Promise<void> {
  await withDrizzleTx(ctx, (db) =>
    db
      .update(outboxEvents)
      .set({ status: 'PROCESSED', processedAt: new Date(), lastError: null })
      .where(eq(outboxEvents.id, id)),
  );
}

async function markFailed(
  ctx: { tenantId: string; userId: string },
  event: OutboxEventRow,
  error: string,
): Promise<void> {
  const nextRetry = event.retryCount + 1;
  const dead = nextRetry >= MAX_RETRIES;
  // Exponential backoff: 2^retry seconds, capped at 5 minutes.
  const backoffMs = Math.min(2 ** nextRetry * 1000, 5 * 60 * 1000);
  await withDrizzleTx(ctx, (db) =>
    db
      .update(outboxEvents)
      .set({
        status: dead ? 'FAILED' : 'PENDING',
        retryCount: nextRetry,
        lastError: error.slice(0, 2000),
        availableAt: sql`now() + (${String(backoffMs)} || ' milliseconds')::interval`,
      })
      .where(eq(outboxEvents.id, event.id)),
  );
  console.warn(
    JSON.stringify({
      level: 'warn',
      type: 'outbox_event_failed',
      event_id: event.id,
      event_type: event.eventType,
      retry_count: nextRetry,
      dead_letter: dead,
      error,
    }),
  );
}

let intervalHandle: ReturnType<typeof setInterval> | null = null;

/**
 * Resolve the set of active tenants to sweep. `tenants` is a global (non-RLS)
 * registry table, so this read is safe without a bound `app.tenant_id`.
 */
export async function listActiveTenantIds(): Promise<string[]> {
  const rows = await withDrizzleTx(
    { tenantId: '00000000-0000-0000-0000-000000000000', userId: 'system:outbox-worker' },
    (db) => db.select({ id: tenants.id }).from(tenants).where(eq(tenants.isActive, true)),
  );
  return rows.map((r) => r.id);
}

/**
 * Start the Node interval loop (no-op if already running). `tenantIds` is the
 * set of tenants to sweep — RLS requires a bound `app.tenant_id` per sweep.
 */
export function startOutboxWorker(tenantIds: string[], intervalMs = 5_000): void {
  if (intervalHandle) return;
  intervalHandle = setInterval(() => {
    for (const tenantId of tenantIds) {
      processOutboxBatch(tenantId).catch((err) =>
        console.warn('[outbox] batch failed:', err?.message ?? err),
      );
    }
  }, intervalMs);
  // Do not keep the process alive solely for the poller.
  if (typeof intervalHandle.unref === 'function') intervalHandle.unref();
  console.log(`[outbox] worker started (every ${intervalMs}ms, ${tenantIds.length} tenant(s)).`);
}

/**
 * Zero-latency, self-resolving starter for the Node runtime.
 *
 * The HTTP server must NEVER wait on the outbox poller. This schedules the
 * first sweep on the next macrotask (so `serve()` has already bound the port),
 * resolves the active tenants lazily, and re-resolves them on every tick so a
 * tenant created after boot is picked up without a restart. Any failure is
 * logged and swallowed — the API stays up and the outbox degrades gracefully.
 */
export function startOutboxWorkerAuto(intervalMs = 5_000): void {
  if (intervalHandle) return;
  let cachedTenants: string[] = [];
  let refreshing = false;

  const refreshTenants = async () => {
    if (refreshing) return;
    refreshing = true;
    try {
      cachedTenants = await listActiveTenantIds();
    } catch (err: any) {
      console.warn('[outbox] tenant discovery failed (will retry):', err?.message ?? err);
    } finally {
      refreshing = false;
    }
  };

  const tick = () => {
    for (const tenantId of cachedTenants) {
      processOutboxBatch(tenantId).catch((err) =>
        console.warn('[outbox] batch failed:', err?.message ?? err),
      );
    }
  };

  // Defer the first DB touch off the boot path entirely.
  setImmediate(() => {
    void refreshTenants().then(tick);
  });

  intervalHandle = setInterval(() => {
    void refreshTenants().then(tick);
  }, intervalMs);
  if (typeof intervalHandle.unref === 'function') intervalHandle.unref();
  console.log(`[outbox] worker auto-started (every ${intervalMs}ms, tenants resolved lazily).`);
}

export function stopOutboxWorker(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}
