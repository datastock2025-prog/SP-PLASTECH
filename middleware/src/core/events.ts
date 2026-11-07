/**
 * Realtime change hub (G3). One dedicated Postgres connection LISTENs on `erp_changes` (fed by the
 * `erp_notify` trigger) and fans events out to SSE subscribers of the same tenant.
 *
 * Scalability Architecture:
 * - 1 to 10 instances: Native PostgreSQL LISTEN/NOTIFY. Each replica maintains a single dedicated LISTEN
 *   connection, which fans out to local SSE clients without external dependencies.
 * - 20+ instances (Redis Pub/Sub Bridge): Set REDIS_URL or register a custom external broadcaster.
 *   One primary worker acts as the PG-to-Redis bridge; all API replicas subscribe to Redis rather than
 *   consuming database connection pool slots.
 */
import pg from 'pg';

export interface ChangeEvent {
  tenant_id: string;
  table: string;
  id: string;
  op: 'CREATE' | 'UPDATE' | 'DELETE';
}

type Sub = { tenantId: string; send: (e: ChangeEvent) => void };

// Indexed by tenantId so a change fans out only to that tenant's subscribers
// (O(subscribers-of-tenant) instead of O(all-subscribers)).
const subsByTenant = new Map<string, Set<Sub>>();

export function subscribe(tenantId: string, send: Sub['send']): () => void {
  const s = { tenantId, send };
  let set = subsByTenant.get(tenantId);
  if (!set) {
    set = new Set();
    subsByTenant.set(tenantId, set);
  }
  set.add(s);
  return () => {
    const current = subsByTenant.get(tenantId);
    if (!current) return;
    current.delete(s);
    if (current.size === 0) subsByTenant.delete(tenantId);
  };
}

export type EventBroadcaster = (payload: string) => void | Promise<void>;
let externalBroadcaster: EventBroadcaster | undefined;

/** Pluggable broadcaster hook for distributed scale (e.g. Redis Pub/Sub, NATS, Kafka). */
export function setExternalBroadcaster(broadcaster?: EventBroadcaster): void {
  externalBroadcaster = broadcaster;
}

/** Parse one NOTIFY payload and deliver it to that tenant's subscribers. Bad payloads are dropped. */
export function dispatchChange(payload: string | undefined, fromExternal = false): void {
  let e: ChangeEvent;
  try {
    e = JSON.parse(payload ?? '');
  } catch {
    return;
  }
  if (!e?.tenant_id || !e.table) return;

  // Deliver to local SSE connections for the target tenant only
  const tenantSubs = subsByTenant.get(e.tenant_id);
  if (tenantSubs) {
    for (const s of tenantSubs) s.send(e);
  }

  // Forward to distributed bus if incoming from local Postgres and broadcaster is registered
  if (!fromExternal && externalBroadcaster && payload) {
    try {
      void externalBroadcaster(payload);
    } catch (err) {
      console.error('[events] external broadcast error:', err);
    }
  }
}

let stopped = false;
let client: pg.Client | undefined;

/** Starts the LISTEN connection; reconnects with backoff. Returns a stop function. */
export function startChangeListener(options: pg.ClientConfig): () => void {
  stopped = false;
  let delay = 1000;
  const connect = async () => {
    if (stopped) return;
    const c = new pg.Client(options);
    client = c;
    const retry = () => {
      if (client === c) {
        client = undefined;
        if (!stopped) setTimeout(connect, (delay = Math.min(delay * 2, 30_000)));
      }
    };
    c.on('error', (err) => {
      console.error('[events] listener error', err.message);
      c.end().catch(() => {});
      retry();
    });
    c.on('end', retry);
    c.on('notification', (m) => dispatchChange(m.payload, false));
    try {
      await c.connect();
      await c.query('LISTEN erp_changes');
      delay = 1000;
    } catch (err) {
      console.error('[events] listen failed', (err as Error).message);
      c.end().catch(() => {});
      retry();
    }
  };
  void connect();
  return () => {
    stopped = true;
    const c = client;
    client = undefined;
    c?.end().catch(() => {});
  };
}
