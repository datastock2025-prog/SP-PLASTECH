/**
 * §1P.2 — Incoming request idempotency middleware (Tier 1 reliability).
 *
 * Intercepts mutating requests (`POST`/`PUT`/`PATCH`) that carry an
 * `Idempotency-Key` header and guarantees the handler runs AT MOST ONCE per key:
 *
 *   - first request  → runs the handler, caches the JSON response, returns it.
 *   - duplicate      → replays the exact cached JSON (no second side effect).
 *   - in-flight      → 409 (a concurrent identical request owns the key).
 *   - key reuse with a different body → 422.
 *
 * The atomic claim lives in `withIdempotency` (core/query.ts) — this file is only
 * the HTTP adapter. Requests WITHOUT the header pass straight through (Tier 3
 * CRUD stays overhead-free, per §1P.9).
 *
 * Usage (native chained Hono sub-app):
 *   app.use('/sales-orders/*', idempotencyMiddleware());
 *   // or per-route: app.post('/orders/:id/confirm', idempotencyMiddleware(), handler)
 */
import type { MiddlewareHandler } from 'hono';
import { withDrizzleTx } from '../database.js';
import { withIdempotency } from '../core/query.js';
import { AppError } from '../core/errors.js';
import type { Actor } from './auth.js';

const MUTATING = new Set(['POST', 'PUT', 'PATCH']);

export function idempotencyMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    if (!MUTATING.has(c.req.method)) return next();

    const key = c.req.header('idempotency-key')?.trim();
    if (!key) return next(); // no key → no idempotency overhead

    const actor = c.get('actor') as Actor | undefined;
    if (!actor) {
      throw new AppError(401, 'UNAUTHENTICATED', 'Idempotent requests require an authenticated actor');
    }

    // Read the body once (Hono caches it, so the downstream handler can re-read).
    const body = await c.req.json().catch(() => ({}));

    const out = await withDrizzleTx(
      { tenantId: actor.tenantId, userId: actor.userId },
      (db) =>
        withIdempotency(db, actor, key, body, async () => {
          // Run the downstream handler and capture its JSON response.
          await next();
          const res = c.res;
          const payload = await res.clone().json().catch(() => ({}));
          return { status: res.status, body: payload };
        }),
    );

    if (out.replay) {
      const cached = out.data as { status: number; body: unknown };
      c.header('X-Cache', 'IDEMPOTENT-HIT');
      return c.json(cached.body, (cached.status ?? 200) as 200);
    }
    // First run: `next()` already wrote c.res; nothing more to do.
  };
}
