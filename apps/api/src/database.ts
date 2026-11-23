import pg from 'pg';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { config } from './config.js';
import { createAsyncLocalStorage } from './core/runtime.js';
import * as schema from './schema/index.js';

export * as schema from './schema/index.js';

const APP_ROLE = 'erp_app';
let globalPool: pg.Pool | undefined;

// Per-request SQL statement counter. Each HTTP request runs inside its own
// AsyncLocalStorage scope; every query executed through withTx increments the
// store. The logging middleware reads it to emit X-Db-Query-Count, which makes
// N+1 regressions observable in production and in the E2E audit harness.
interface QueryCounter { count: number }
const queryCounterStore = createAsyncLocalStorage<QueryCounter>();

export function runWithQueryCounter<T>(fn: () => Promise<T>): Promise<T> {
  return queryCounterStore.run({ count: 0 }, fn);
}
export function incrementQueryCount(): void {
  const store = queryCounterStore.getStore();
  if (store) store.count++;
}
export function getRequestQueryCount(): number {
  return queryCounterStore.getStore()?.count ?? 0;
}

// Audit Should-fix #7 — process-wide slow-query metric counter. Every query
// slower than `config.slowQueryMs` increments this (in addition to the
// structured `slow_query` log line), so the rate is scrapeable from a metrics
// endpoint / health probe instead of only being visible in log aggregation.
let slowQueryCount = 0;
export function incrementSlowQueryCount(): void {
  slowQueryCount++;
}
export function getSlowQueryCount(): number {
  return slowQueryCount;
}

export const createPool = (connectionString: string) => {
  // §1G Rule #19 — provider-agnostic: decide TLS from the standard `sslmode`
  // parameter in the connection string, never from a vendor hostname. Works
  // identically for local Docker Postgres, RDS, Neon, Supabase, or self-hosted.
  const isCloud = /[?&]sslmode=(require|verify-ca|verify-full)/.test(connectionString);
  const p = new pg.Pool({
    connectionString,
    max: 20,
    // Fail fast instead of hanging forever when every pooled connection is busy.
    // Without this, a request that cannot acquire a connection waits indefinitely
    // (observed: a single /me request blocked for 209s under concurrent load).
    connectionTimeoutMillis: 10_000,
    // Recycle idle clients so a stale/half-open socket is never handed to a request.
    idleTimeoutMillis: 30_000,
    // §1I Rule #25 (P0): a server-side statement timeout on EVERY connection, so a
    // runaway query can never hold a pooled connection (or a lock) indefinitely.
    // This is the pool-wide CEILING for queries that run OUTSIDE `withTx` (e.g. the
    // health probe, ad-hoc reads). It is deliberately generous (30s) so legitimate
    // non-transactional analytical reads are not strangled; `withTx` overrides it
    // per-transaction via `set_config(..., true)` — 15s default, 60s for exports —
    // so long-running work should go through `withTx` to get its own budget.
    statement_timeout: 30_000,
    ssl: isCloud ? { rejectUnauthorized: false } : undefined,
  });
  p.on('error', (err) => {
    console.error('[pg:pool error]', err?.message);
  });
  return p;
};
export const setGlobalPool = (p: pg.Pool) => { globalPool = p; };
export const getGlobalPool = () => {
  if (!globalPool && config.databaseUrl) {
    globalPool = createPool(config.databaseUrl);
  }
  return globalPool;
};
export const runWithPool = async <T>(p: pg.Pool, fn: () => Promise<T>): Promise<T> => {
  setGlobalPool(p);
  return fn();
};

/**
 * §1I Rule #26 (P1): deep DB-readiness probe with a SERVER-SIDE timeout.
 *
 * A client-side `Promise.race` timeout only abandons the promise — the query keeps
 * running on the server and holds its pooled connection until the pool-wide
 * `statement_timeout` (30s) fires. This helper instead grabs a dedicated connection
 * and sets `statement_timeout` to `timeoutMs` for the probe, so Postgres itself
 * cancels the query at the deadline and the connection is freed immediately.
 */
export async function probeDb(timeoutMs = 3000): Promise<void> {
  const client = await current().connect();
  try {
    await client.query(`SET statement_timeout = ${Math.max(1, Math.floor(timeoutMs))}`);
    await client.query('SELECT 1');
  } finally {
    client.release();
  }
}

/**
 * §1O.1 / Enterprise Audit Must-fix #4 — fail fast if the connected role can
 * bypass Row-Level Security. RLS is only enforced for roles that are NOT
 * superusers and do NOT have BYPASSRLS. If the runtime role is either, EVERY
 * tenant-isolation policy becomes a silent no-op. In production this is fatal;
 * in dev (embedded Postgres connects as the `postgres` superuser) it is a loud
 * warning so local work is not blocked.
 */
export async function assertRlsEnforcingRole(): Promise<void> {
  const client = await current().connect();
  try {
    const res = await client.query<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolname, rolsuper, rolbypassrls
         FROM pg_roles
        WHERE rolname = current_user`,
    );
    const row = res.rows[0];
    if (!row) return;
    if (row.rolsuper || row.rolbypassrls) {
      const msg =
        `[security] connected role "${row.rolname}" is ` +
        `${row.rolsuper ? 'SUPERUSER' : ''}${row.rolsuper && row.rolbypassrls ? ' + ' : ''}` +
        `${row.rolbypassrls ? 'BYPASSRLS' : ''} — Row-Level Security is NOT enforced. ` +
        `Tenant isolation is disabled database-wide.`;
      if (config.isProd) throw new Error(msg);
      console.warn(msg);
    }
  } finally {
    client.release();
  }
}

const current = () => {
  const p = getGlobalPool();
  if (!p) throw new Error('Database is not initialised');
  return p;
};

export const pool: pg.Pool = new Proxy({} as pg.Pool, {
  get(_t, key) {
    const p = current() as any;
    const v = p[key];
    return typeof v === 'function' ? v.bind(p) : v;
  },
  has: (_t, key) => key in (getGlobalPool() ?? pg.Pool.prototype),
});

export interface RequestContext {
  tenantId: string;
  userId: string;
  // Audit Should-fix #9: the per-request trace id, bound into the DB session as
  // `app.request_id` so DB-side logs/triggers can correlate with the HTTP request.
  requestId?: string;
}

export interface TxOptions {
  readOnly?: boolean;
  timeoutMs?: number; // default 15000ms (15s); 60000ms (60s) for exports
}

// Runs fn in ONE transaction as the non-owner role so Row-Level Security is
// enforced, with role, tenant, user, and statement timeouts bound in ONE round trip.
/** pg query overloads, kept loose on purpose: the wrapper is transparent. */
type PgQueryArgs = [queryTextOrConfig: unknown, values?: unknown[]];
type PgQueryResult = ReturnType<pg.PoolClient['query']>;

export async function withTx<T>(
  ctx: RequestContext,
  fn: (c: pg.PoolClient) => Promise<T>,
  options?: TxOptions,
): Promise<T> {
  const client = await current().connect();
  let queryCount = 0;
  const originalQuery = client.query.bind(client);
  (client as { query: (...args: PgQueryArgs) => PgQueryResult }).query = async (...args: PgQueryArgs) => {
    queryCount++;
    incrementQueryCount();
    const t0 = performance.now();
    try {
      const res = await (originalQuery as (...a: PgQueryArgs) => PgQueryResult)(...args);
      const dur = Math.round((performance.now() - t0) * 10) / 10;
      if (dur > config.slowQueryMs) {
        incrementSlowQueryCount();
        const queryText = typeof args[0] === 'string' ? args[0] : ((args[0] as { text?: string })?.text || 'unknown');
        const snippet = queryText.replace(/\s+/g, ' ').slice(0, 200);
        console.warn(JSON.stringify({
          level: 'warn',
          type: 'slow_query',
          timestamp: new Date().toISOString(),
          duration_ms: dur,
          threshold_ms: config.slowQueryMs,
          query_snippet: snippet,
          param_count: Array.isArray(args[1]) ? args[1].length : 0,
          tenant_id: ctx.tenantId,
          user_id: ctx.userId,
        }));
      }
      return res;
    } catch (err) {
      const dur = Math.round((performance.now() - t0) * 10) / 10;
      if (dur > config.slowQueryMs) {
        incrementSlowQueryCount();
        const queryText = typeof args[0] === 'string' ? args[0] : ((args[0] as { text?: string })?.text || 'unknown');
        console.warn(JSON.stringify({
          level: 'warn',
          type: 'slow_query_error',
          timestamp: new Date().toISOString(),
          duration_ms: dur,
          threshold_ms: config.slowQueryMs,
          query_snippet: queryText.replace(/\s+/g, ' ').slice(0, 200),
          error: err instanceof Error ? err.message : String(err),
          tenant_id: ctx.tenantId,
          user_id: ctx.userId,
        }));
      }
      throw err;
    }
  };
  (client as { getQueryCount?: () => number }).getQueryCount = () => queryCount;

  try {
    await originalQuery(options?.readOnly ? 'BEGIN READ ONLY' : 'BEGIN');
    await originalQuery(
      `SELECT set_config('role', $1, true),
              set_config('app.tenant_id', $2, true),
              set_config('app.current_tenant_id', $2, true),
              set_config('app.user_id', $3, true),
              set_config('app.current_user_id', $3, true),
              set_config('app.request_id', $4, true),
              set_config('statement_timeout', $5, true),
              set_config('lock_timeout', '3000', true),
              set_config('idle_in_transaction_session_timeout', '30000', true)`,
      [APP_ROLE, ctx.tenantId, ctx.userId, ctx.requestId ?? '', String(options?.timeoutMs ?? 15000)],
    );
    const result = await fn(client);
    await originalQuery('COMMIT');
    return result;
  } catch (err) {
    await originalQuery('ROLLBACK').catch(() => { });
    throw err;
  } finally {
    client.query = originalQuery;
    client.release();
  }
}

export type DrizzleTransaction = NodePgDatabase<any>;

// Drizzle ORM transaction wrapper binding RLS settings via withTx
export async function withDrizzleTx<T>(
  ctx: RequestContext,
  fn: (tx: DrizzleTransaction, client: pg.PoolClient) => Promise<T>,
  options?: TxOptions,
): Promise<T> {
  return withTx(ctx, (client) => {
    const tx = drizzle(client, { schema });
    return fn(tx, client);
  }, options);
}

let globalDrizzle: NodePgDatabase<typeof schema> | undefined;

export const getDrizzle = (): NodePgDatabase<typeof schema> => {
  if (!globalDrizzle) {
    globalDrizzle = drizzle(pool, { schema });
  }
  return globalDrizzle;
};

export async function initNodeDatabase(): Promise<void> {
  // This workspace is pinned to ONE database: the Podman container
  // `sp-plastech-dev-db-1` (db `sp_plastech`). The old embedded-Postgres
  // fallback silently created a *different* database (`reboot_auth`) whenever
  // DATABASE_URL was unset, so the app appeared to "switch databases" between
  // runs, lost all data, and — critically — hid real DB performance behind a
  // throwaway local instance. It is removed: dev MUST use the real Podman DB so
  // query plans, indexes, and latency are measured against the production
  // engine. Refuse to start instead of silently diverging.
  const connectionString: string | undefined = config.databaseUrl || undefined;
  if (!connectionString) {
    throw new Error(
      'DATABASE_URL is not set. This workspace must use the single Podman database ' +
        '(postgresql://app_user:app_local_only@localhost:5432/sp_plastech). ' +
        'Set DATABASE_URL/AUTH_DATABASE_URL in .env.',
    );
  }

  const p = new pg.Pool({
    connectionString,
    max: 10,
    // Fail fast instead of hanging forever when the database is unreachable.
    // Without this, a boot-time `SELECT 1` against a dead/slow DB blocks the
    // whole server from ever listening (observed: every request, including
    // /health, timed out with HTTP 000).
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  // Idle pooled clients can have their socket reset by the DB. pg emits 'error'
  // on the pool for such a client; without a listener Node raises an
  // uncaughtException and the process dies. Log and swallow so a dropped idle
  // connection is never fatal.
  p.on('error', (err) => console.error('[pg:pool error]', err?.message));
  // Hard-cap the boot connectivity probe so a hung DB surfaces as a clear,
  // actionable error instead of an indefinite hang.
  await Promise.race([
    p.query('SELECT 1'),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Database connectivity probe timed out after 10s')), 10_000),
    ),
  ]);
  setGlobalPool(p);
  // §1O.1 / Must-fix #4 — refuse to run in prod if the role can bypass RLS.
  await assertRlsEnforcingRole();
}

export async function closeNodeDatabase(pool: pg.Pool): Promise<void> {
  await pool.end();
}

