# SP-Plastech ERP — Enterprise Audit Report

> **Method:** `ponytail-audit` skill (whole-repo quality audit — bugs, security
> holes, what breaks under real load, risky code without tests, slow paths, and
> bloat). One-shot report; **changes nothing**. Findings are ranked
> **Must fix / Should fix / Nice to have**, each explained in plain English.
>
> **Scope audited:** `apps/api` (Hono + PostgreSQL), `apps/web` (React + Vite +
> TanStack Router), `packages/shared` (SSOT schemas), `db/migrations`.
> **Date:** 2026-11-18.

---

## What this repo does

A multi-tenant ERP (plastics manufacturing) built as a **pnpm monorepo** whose two
apps are each internally a **modular monolith**:

- **`apps/api`** — Hono on Node/Workers. 22 feature modules mounted as native
  chained sub-apps at `/api/v1`. Every request runs through a session middleware
  that resolves an actor + CASL ability, then a `withTx` wrapper that binds the
  Postgres session to the tenant (`role=erp_app`, `app.tenant_id`, `app.user_id`)
  so **Row-Level Security** enforces tenant isolation at the database, not just in
  application code.
- **`apps/web`** — React + Vite + TanStack Router. ~300 screens across 14 domain
  routes. One canonical HTTP transport (`shared/api/http.ts`), one schema SSOT
  (`@erp/shared/schema/*`), one RBAC registry.
- **`packages/shared`** — the single source of truth for Drizzle tables + derived
  Zod schemas + the RBAC permission catalog.

The security posture is **genuinely strong** for a codebase this size: RLS is
enabled *and forced* on the tenant tables, passwords use PBKDF2-SHA256 (100k
iterations), CSRF is origin-checked, sessions are tenant-scoped with idle timeout
+ IP allowlist, and PG error codes are mapped to safe HTTP responses without
leaking stacks. The findings below are the gaps that remain.

---

## Must fix

### 1. In-memory rate limiter is per-process — it does not limit anything in production

**What this is.** `apps/api/src/middleware/rateLimit.ts` keeps its counters in a
plain `Map` inside the Node process.

**Problem.** The moment you run more than one API instance (or a Worker, or a
container restart), each instance has its own counter. An attacker gets
`limit × instances` attempts, and a restart resets the window to zero. The
sign-in limiter (8/min in prod) is the one protecting against credential
stuffing — and it is the one that silently stops working under horizontal scale.

**Fix.** Move the counter to a shared store. The cheapest correct option is
Postgres (you already have it): a `rate_limit` table with an atomic
`INSERT … ON CONFLICT … RETURNING count` per `(key, window)`, or a Redis/Upstash
counter if you add one. Keep the in-memory map as a fast first-pass cache, but the
authoritative count must be shared.

**If we skip it.** Brute-force protection is decorative in production. This is the
single highest-impact security gap in the repo.

---

### 2. `withIdempotency` has a read-then-insert race — duplicate writes are possible

**What this is.** `apps/api/src/core/query.ts` (`withIdempotency`, ~line 446)
checks for an existing idempotency key, and if none is found, runs the handler and
inserts the key.

**Problem.** Two concurrent requests with the same `Idempotency-Key` both read
"not found", both run the handler, and both try to insert. The second insert
either fails (if there is a unique constraint) or creates a duplicate row (if
there is not). For a POST that creates an order or a payment, that is a
double-charge / double-order bug — exactly the class of bug idempotency exists to
prevent.

**Fix.** Make the key insert the *first* statement, not the last: `INSERT INTO
idempotency_keys (key, …) ON CONFLICT (key) DO NOTHING RETURNING id`. If the
insert returns nothing, a concurrent request already claimed the key — return the
stored response (or 409). Only the request that won the insert runs the handler.
This turns the race into a single atomic claim.

**If we skip it.** Retried POSTs under load can create duplicate financial rows.

---

### 3. `/api/v1/client-errors` is an unauthenticated write surface

**What this is.** `apps/api/src/app.ts` (~line 187) accepts client error reports
with no session, gated only by the rate limiter.

**Problem.** Anyone on the internet can write arbitrary rows into your error
store. Combined with finding #1 (the limiter is per-process), this is an
unbounded, unauthenticated write endpoint — a cheap way to fill a table, poison
your error dashboards, or inject misleading data into incident triage.

**Fix.** Require a session (or at minimum a signed app token), cap the payload
size, and validate the body with a Zod schema before insert. If it must stay
anonymous (to capture pre-login crashes), write to a bounded ring buffer / log
sink rather than a durable table, and add a hard per-IP cap backed by the shared
store from finding #1.

**If we skip it.** An open write endpoint on a public API.

---

### 4. `erp_app` role has no explicit `NOSUPERUSER` / `NOBYPASSRLS`

**What this is.** The migration that creates the `erp_app` role
(`db/migrations/20261108000000_app_user_db_admin_roles.sql`) grants `LOGIN` but
does not explicitly assert `NOSUPERUSER NOBYPASSRLS`. (`app_user` does.)

**Problem.** RLS is only enforced for roles that are *not* superusers and do *not*
have `BYPASSRLS`. If `erp_app` is ever created as a superuser (e.g. by a DBA
running the migration as a superuser, or a managed-Postgres default), **every RLS
policy in the database becomes a no-op** and tenant isolation silently disappears
— with no error, no log, and no failing test.

**Fix.** Add an explicit, idempotent hardening statement to the role migration:
`ALTER ROLE erp_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;`. Add a
startup assertion in `probeDb`/`initNodeDatabase` that fails fast if the connected
role is a superuser or has `BYPASSRLS`.

**If we skip it.** A single DBA action can turn off multi-tenant isolation
database-wide, invisibly.

---

### 5. The legacy navigation engine is still the live spine (Row 11)

**What this is.** `apps/web/src/hooks/useAppNavigation.ts` (200 lines),
`moduleChunks.ts` (653 lines), and `prefetchRegistry.ts` still drive every
un-migrated screen. `useAppNavigation.ts:138` is the single chokepoint that
registers *every* screen into the tab store.

**Problem.** This is not dead code — it is the live navigation spine. It is a
second, parallel routing system running alongside TanStack Router. Every screen
that still routes through it is a screen where the URL is pinned at `/`, deep
links do not work, and the tab bar is a projection of in-memory state rather than
the location. It is also the largest source of "duplicate code" the Objective
forbids.

**Fix.** The per-module strangler already started (Row 11 Step 1 — Master Data
now drives the router directly). Continue one domain at a time: each
`*RouteComponent` mounts its module component directly with a thin
`router.navigate` adapter, then the tab store projects from the router location
alone, then `useAppNavigation` / `moduleChunks` / `prefetchRegistry` are deleted.

**If we skip it.** Two routing systems forever; deep links and tabs stay broken on
un-migrated screens.

---

## Should fix

### 6. `statement_timeout` is set per-transaction but the pool default is the only backstop

**What this is.** `database.ts` sets a pool-wide `statement_timeout` (30s) and
`withTx` narrows it per transaction.

**Problem.** A query that runs *outside* `withTx` (a stray `pool.query`, a
migration, a health probe) only has the pool default. If that default is ever
raised or removed, a single slow query can pin a connection indefinitely.

**Fix.** Keep the pool default as a hard ceiling and add a lint/CI check that
every `pool.query` call site is either inside `withTx` or explicitly sets a
timeout. (Low urgency — the current default is correct.)

**If we skip it.** A future refactor can quietly remove the only backstop.

---

### 7. Slow-query logging threshold (500ms) is not configurable and has no alerting

**What this is.** `database.ts` logs queries slower than 500ms.

**Problem.** 500ms is a reasonable dev threshold but too high for a production
p99 target, and the log line is not wired to any alert. Slow queries are visible
only if someone reads the logs.

**Fix.** Make the threshold env-driven (`SLOW_QUERY_MS`) and emit a metric
counter (not just a log line) so it can be alerted on.

**If we skip it.** Performance regressions are discovered by users, not by you.

---

### 8. No automated test asserts RLS actually blocks cross-tenant reads

**What this is.** RLS policies exist and are forced, but the test suite
(`e2e/security/auth-rbac.spec.ts`) exercises RBAC, not tenant isolation at the DB
layer.

**Problem.** RLS is the load-bearing wall of multi-tenancy, and it is verified by
*reading the migration*, not by *running a query as tenant B against tenant A's
row*. A policy typo (`USING (true)`, a missing `FORCE`) would pass every existing
test.

**Fix.** Add one integration test per tenant table: connect as `erp_app`, set
`app.tenant_id` to tenant A, attempt to `SELECT` a row owned by tenant B, assert
zero rows. This is the single most valuable test you can add.

**If we skip it.** The most important security control in the system is untested.

---

### 9. `X-Request-Id` is echoed but not propagated to the database or downstream

**What this is.** `app.ts` generates/echoes `X-Request-Id` and includes it in the
error envelope.

**Problem.** The id stops at the HTTP boundary. When a slow query or a deadlock
happens, the DB log line has no request id, so correlating "user saw error X" to
"query Y" requires timestamp guessing.

**Fix.** Set `app.request_id` (or `application_name`) in the `withTx` session
setup so PG logs carry the same id. One line in the existing `set_config` block.

**If we skip it.** Incident triage stays manual.

---

### 10. `client-errors` and `setup` bypass CSRF by path prefix

**What this is.** `csrf.ts` exempts `/api/setup`, `/api/v1/client-errors`, and
`/api/auth*` by prefix.

**Problem.** Prefix exemptions are easy to over-match. `/api/auth*` also exempts
any future `/api/authorization*` route. The exemption list is a security boundary
expressed as a string prefix.

**Fix.** Match exact paths (or a small explicit allowlist array) rather than
prefixes, and add a test that a non-exempt route without an origin header is
rejected.

**If we skip it.** A future route can be accidentally CSRF-exempt.

---

## Nice to have

### 11. `LruMap` ETag cache is per-client-instance and unbounded across tabs

**What this is.** `shared/api/http.ts` `LruMap` (max 200) caches ETags per client
instance.

**Problem.** Fine for a single tab; across many tabs each has its own cache, so
the effective memory is `200 × tabs`. Not a bug, just a ceiling worth knowing.

**Fix.** If memory ever matters, move the cache to a shared module-level store
keyed by URL. Low priority.

---

### 12. `moduleChunks.ts` (653 lines) is a hand-maintained registry

**What this is.** A manual map of view → dynamic import.

**Problem.** It duplicates information the router already has (route → component)
and must be edited by hand for every new screen. It is also part of the legacy
spine (finding #5), so it disappears with Row 11 — but until then it is a
maintenance tax.

**Fix.** No action beyond Row 11; noted so it is not "fixed" twice.

---

### 13. Diagnostic Playwright specs were deleted (Row 13) — keep the gate

**What this is.** Six `_diag*` / `_verify*` specs were removed.

**Problem.** None now — but the pattern (committing throwaway debug specs) will
recur unless gated.

**Fix.** Add a CI check that fails if any spec matching `_diag*` / `_verify*` is
committed. Cheap insurance.

---

## Verdict

**Lean.** For a codebase of this size the security foundation is unusually solid:
RLS forced at the DB, PBKDF2 hashing, tenant-scoped sessions, safe error mapping,
and a real SSOT for schemas and RBAC. The five **Must fix** items are all
*concentrated* — three are in the request/security middleware
(`rateLimit.ts`, `withIdempotency`, `client-errors`), one is a one-line role
hardening, and one is the known Row 11 migration. None require a rewrite; each is
a small, targeted change. Fix the rate limiter and the idempotency race first —
those are the two that bite under real production load.

## Not checked

- Runtime behaviour under a real multi-instance deployment (no load test run).
- The Cloudflare Worker entry (`worker/index.ts`) beyond its env wiring.
- Third-party dependency CVEs (no `pnpm audit` run in this pass).
- Frontend bundle size / render performance (covered by the nav-perf Playwright
  suite, not re-measured here).
