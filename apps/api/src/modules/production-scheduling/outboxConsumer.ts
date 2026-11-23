/**
 * §1P.4 — Production Scheduling Control Tower outbox consumer (Tier 2).
 *
 * Consumes the PSC domain events emitted inside the caller's transaction
 * (`ISSUE_CREATED`, `ISSUE_UPDATED`, and — from later phases — `MACHINE_STATUS_CHANGED`,
 * `PRODUCTION_UPDATED`, `PLAN_PUBLISHED`, `ESCALATION_TRIGGERED`) and fans them
 * out to the realtime change hub so connected clients update their TanStack Query
 * caches surgically (§7 — no full refetch storms).
 *
 * The consumer is IDEMPOTENT by construction: it performs no domain write, only a
 * broadcast. A retried event (at-least-once delivery) simply re-broadcasts the
 * same change notification, which the client de-dupes by (table, id, op).
 *
 * Registered once at boot via `registerProductionSchedulingOutboxConsumers()`.
 */
import { dispatchChange } from '../../core/events.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';

/**
 * Map a PSC outbox event type → the change-feed table name the client listens on.
 * `op` is the change-feed operation the client de-dupes on. Audit finding
 * P8.1-M3: `PRODUCTION_APPROVED` and `PLAN_BULK_UPDATED` were missing, so those
 * events were silently dropped (no SSE fan-out) — the staging queue and the bulk
 * grid never live-refreshed. Both are UPDATEs of an existing row.
 */
const EVENT_TABLE: Record<string, { table: string; op: 'CREATE' | 'UPDATE' }> = {
  ISSUE_CREATED: { table: 'ps_issues', op: 'CREATE' },
  ISSUE_UPDATED: { table: 'ps_issues', op: 'UPDATE' },
  MACHINE_STATUS_CHANGED: { table: 'ps_machine_day_status', op: 'UPDATE' },
  PRODUCTION_UPDATED: { table: 'ps_schedule_entries', op: 'UPDATE' },
  PRODUCTION_APPROVED: { table: 'ps_schedule_entries', op: 'UPDATE' },
  PLAN_PUBLISHED: { table: 'ps_published_plans', op: 'CREATE' },
  PLAN_BULK_UPDATED: { table: 'ps_schedule_entries', op: 'UPDATE' },
  ESCALATION_TRIGGERED: { table: 'ps_issues', op: 'UPDATE' },
};

/**
 * Broadcast a PSC event to the tenant's SSE subscribers. The payload shape
 * matches `ChangeEvent` (tenant_id, table, id, op) so the existing
 * `GET /api/v1/events` stream forwards it unchanged.
 */
function broadcastPscEvent(event: OutboxEventRow): void {
  const entry = EVENT_TABLE[event.eventType];
  if (!entry) return; // not a PSC event we fan out
  dispatchChange(
    JSON.stringify({
      tenant_id: event.tenantId,
      table: entry.table,
      id: event.aggregateId,
      op: entry.op,
    }),
  );
}

let registered = false;

/** Register all PSC outbox consumers. Idempotent (safe to call twice). */
export function registerProductionSchedulingOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  for (const eventType of Object.keys(EVENT_TABLE)) {
    registerOutboxHandler(eventType, async (event) => broadcastPscEvent(event));
  }
  console.log(
    `[outbox] production-scheduling consumer registered: ${Object.keys(EVENT_TABLE).join(', ')} → SSE fan-out`,
  );
}

// Re-export for tests / manual replay tooling.
export { broadcastPscEvent };
