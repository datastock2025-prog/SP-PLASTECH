-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Shared-store rate limiter (Enterprise Audit Must-fix #1)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- `apps/api/src/middleware/rateLimit.ts` kept its counters in a plain in-process
-- `Map`. The moment the API runs more than one instance (or a Worker, or a
-- container restart), each instance has its own counter, so an attacker gets
-- `limit × instances` attempts and a restart resets the window to zero. The
-- sign-in limiter (the one protecting against credential stuffing) silently
-- stops working under horizontal scale.
--
-- This table is the AUTHORITATIVE shared counter. The middleware keeps the
-- in-memory map as a fast first-pass cache, but the durable count lives here and
-- is incremented with a single atomic `INSERT … ON CONFLICT … DO UPDATE …
-- RETURNING count`, so N instances share one window.
--
-- NOTE ON RLS: this is a GLOBAL, cross-tenant control keyed by client IP — it is
-- deliberately NOT tenant-scoped (a tenant_id column would be meaningless and
-- would let one tenant's traffic hide behind another's). It therefore has NO
-- row-level security; access is restricted to the `erp_app` role by GRANT only.
-- This is the one intentional exception to the §1O.1 "every table is RLS-forced"
-- rule, and it is safe because the table holds no tenant data.
--
-- Idempotent: guarded with IF NOT EXISTS / DROP POLICY IF EXISTS so it is safe
-- to re-run and safe on a fresh DB. Expand-only (§1L Rule #36).

-- ============================================================================
-- 1. Create public.rate_limit (shared fixed-window counter)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.rate_limit (
  key           text        NOT NULL,
  window_start  timestamptz NOT NULL,
  count         integer     NOT NULL DEFAULT 0,
  expires_at    timestamptz NOT NULL,
  PRIMARY KEY (key, window_start)
);

-- Sweep index: the periodic cleanup deletes rows whose window has expired.
CREATE INDEX IF NOT EXISTS idx_rate_limit_expires_at
  ON public.rate_limit (expires_at);

-- ============================================================================
-- 2. Grants — the app role owns the counter; no RLS (global control)
-- ============================================================================
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rate_limit TO erp_app;

-- migrate:down
DROP TABLE IF EXISTS public.rate_limit;
