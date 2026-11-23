/**
 * §1G Rule #16.1 — Hono-native session bridge.
 *
 * The legacy `requireSession(auth)` middleware (middleware/auth.ts) resolves the
 * actor from the session cookie and assigns it to `req.actor` on the custom
 * Express-style `Req` object. Native chained Hono sub-apps (Rule #16.1) need the
 * SAME actor on the Hono context (`c.set('actor', ...)`).
 *
 * Rather than duplicate the 130-line resolution logic, this adapter builds a
 * minimal `Req`/`Res` shim, runs the existing `requireSession` middleware against
 * it, and copies the resolved actor onto the Hono context. One source of truth
 * for session resolution; two transports.
 */
import type { Context, Next } from 'hono';
import type { Auth } from '../modules/identity/auth.js';
import { requireSession } from './auth.js';
import { extractClientIp } from '../core/ip.js';
import type { Actor } from './auth.js';
import type { Req, Res, Next as ExpressNext } from '../router.js';

export function honoSession(auth: Auth) {
  const resolve = requireSession(auth);
  return async (c: Context, next: Next) => {
    let failure: unknown;
    let advanced = false;

    // Minimal Express-style shim so the existing middleware runs unchanged.
    const req = {
      body: {},
      params: {},
      query: Object.fromEntries(new URL(c.req.url).searchParams),
      path: new URL(c.req.url).pathname,
      method: c.req.method,
      ip: extractClientIp({ header: (n) => c.req.header(n), raw: c.req.raw, env: c.env as any }),
      headers: c.req.raw.headers,
      c,
    } as unknown as Req;

    const res = {
      status() { return res; },
      setHeader() { return res; },
      json() {},
      send() {},
      raw() {},
      end() {},
    } as unknown as Res;

    const expressNext: ExpressNext = (err) => {
      advanced = true;
      if (err !== undefined) failure = err;
    };

    await resolve(req, res, expressNext);

    if (failure) throw failure;
    if (!advanced) throw new Error('honoSession: requireSession did not call next()');

    const actor = (req as any).actor as Actor | undefined;
    if (actor) c.set('actor', actor);
    await next();
  };
}
