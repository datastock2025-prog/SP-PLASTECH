import type { MiddlewareHandler } from 'hono';
import { extractClientIp } from '../core/ip.js';
import { pool } from '../database.js';
import { config } from '../config.js';

// ============================================================================
// Shared-store rate limiter (Enterprise Audit Must-fix #1)
// ============================================================================
// The in-memory `Map` is a FAST FIRST-PASS cache: it rejects an obvious flood
// without a DB round-trip. The AUTHORITATIVE count lives in `public.rate_limit`
// and is incremented with ONE atomic statement, so N API instances (or a Worker,
// or a container restart) share a single window. Without this, the sign-in
// limiter silently stops working under horizontal scale.
//
// Fail-open: if the shared store is unreachable we log and allow the request
// (the in-memory pass still applies). A rate limiter must never take the API
// down — availability beats a decorative limit.
// ============================================================================

const hits = new Map<string, { n: number; reset: number }>();

/** In-memory first pass. Returns true when the local counter already exceeds the limit. */
function limitedLocal(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) {
    if (hits.size > 5000) {
      for (const [k, v] of hits) {
        if (v.reset < now) hits.delete(k);
      }
      if (hits.size > 5000) {
        let toRemove = hits.size - 4000;
        for (const k of hits.keys()) {
          hits.delete(k);
          if (--toRemove <= 0) break;
        }
      }
    }
    hits.set(key, { n: 1, reset: now + windowMs });
    return false;
  }
  return ++h.n > limit;
}

/**
 * Authoritative shared counter. Fixed-window: the window is aligned to
 * `windowMs` boundaries so every instance computes the SAME `window_start` for
 * a given instant, and the atomic upsert returns the post-increment count.
 * Returns the current count, or `null` if the store is unavailable (fail-open).
 */
async function incrementShared(key: string, windowMs: number): Promise<number | null> {
  const now = Date.now();
  const windowStart = new Date(Math.floor(now / windowMs) * windowMs);
  const expiresAt = new Date(windowStart.getTime() + windowMs * 2);
  try {
    const res = await pool.query<{ count: number }>(
      `INSERT INTO public.rate_limit (key, window_start, count, expires_at)
       VALUES ($1, $2, 1, $3)
       ON CONFLICT (key, window_start)
       DO UPDATE SET count = public.rate_limit.count + 1
       RETURNING count`,
      [key, windowStart, expiresAt],
    );
    return res.rows[0]?.count ?? null;
  } catch (err) {
    console.warn(`[rate-limit] shared store unavailable (fail-open): ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

/**
 * @deprecated Prefer the async `limitedShared`. Kept for any synchronous caller;
 * it only consults the in-memory first pass.
 */
export function limited(key: string, limit = 300, windowMs = 60_000): boolean {
  return limitedLocal(key, limit, windowMs);
}

/** Combined check: fast local pass, then the authoritative shared count. */
export async function limitedShared(key: string, limit = 300, windowMs = 60_000): Promise<boolean> {
  if (limitedLocal(key, limit, windowMs)) return true;
  const shared = await incrementShared(key, windowMs);
  return shared !== null && shared > limit;
}

export function rateLimitMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    const ip = extractClientIp(
      { header: (n) => c.req.header(n), raw: c.req.raw, env: c.env as Record<string, unknown> | undefined },
      { TRUST_PROXY: String(config.trustProxy) },
    );

    const path = c.req.path;
    const isAuthRoute = path.includes('/auth/sign-in') || path.includes('/auth/sign-up');

    const rateKey = isAuthRoute ? `auth:${ip}` : `ip:${ip}`;
    const maxLimit = isAuthRoute ? 20 : 300;

    if (await limitedShared(rateKey, maxLimit)) {
      return c.json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' } }, 429);
    }
    await next();
  };
}
