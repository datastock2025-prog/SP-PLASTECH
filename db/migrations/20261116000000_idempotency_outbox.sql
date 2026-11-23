-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1P Idempotency & Transactional Outbox (Tier 1 reliability)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- 1. `public.idempotency_keys` already exists (20261024000000_a1_schema_standard.sql)
--    but only stores COMPLETED responses. The read-then-insert helper in
--    `core/query.ts` has a race: two concurrent identical POSTs both miss the
--    SELECT and both run the handler. We add a `status` column so the first
--    statement can be an ATOMIC CLAIM (`INSERT … ON CONFLICT DO NOTHING
--    RETURNING id`) — the unique index `(tenant_id, key)` becomes the lock.
--
-- 2. There is no transactional outbox. Domain events (ORDER_CONFIRMED,
--    GRN_POSTED, …) must be written in the SAME transaction as the business row
--    so a crash can never lose an event, and a rolled-back row can never emit
--    one. `public.outbox_events` is that durable queue, drained by a
--    `FOR UPDATE SKIP LOCKED` worker.
--
-- Idempotent: guarded with IF NOT EXISTS / DROP POLICY IF EXISTS so it is safe
-- to re-run and safe on a fresh DB. Expand-only (§1L Rule #36) — no drops of
-- existing columns/data.

-- ============================================================================
-- 1. Extend public.idempotency_keys with the atomic-claim state machine
-- ============================================================================
ALTER TABLE public.idempotency_keys
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'COMPLETED',
  ADD COLUMN IF NOT EXISTS response_status integer;

-- Constrain the state machine (PROCESSING = claimed, in flight; COMPLETED = done).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'idempotency_keys_status_chk'
  ) THEN
    ALTER TABLE public.idempotency_keys
      ADD CONSTRAINT idempotency_keys_status_chk
      CHECK (status IN ('PROCESSING', 'COMPLETED'));
  END IF;
END $$;

-- The unique index (tenant_id, key) already exists from the a1 migration and is
-- the atomic lock for `ON CONFLICT (tenant_id, key) DO NOTHING`. Re-assert it
-- defensively in case a fresh DB skipped that migration.
CREATE UNIQUE INDEX IF NOT EXISTS idx_idempotency_keys_tenant_key
  ON public.idempotency_keys (tenant_id, key);

-- ============================================================================
-- 2. Create public.outbox_events (durable transactional outbox)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.outbox_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  event_type    text NOT NULL,
  aggregate_id  text NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text NOT NULL DEFAULT 'PENDING',
  retry_count   integer NOT NULL DEFAULT 0,
  last_error    text,
  available_at  timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz
);

-- State machine: PENDING → PROCESSING → PROCESSED | FAILED (retryable).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'outbox_events_status_chk'
  ) THEN
    ALTER TABLE public.outbox_events
      ADD CONSTRAINT outbox_events_status_chk
      CHECK (status IN ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED'));
  END IF;
END $$;

-- Covering index for the poller: only the claimable rows, ordered by readiness.
-- Partial index keeps it tiny and makes the `FOR UPDATE SKIP LOCKED` claim
-- sub-10ms even at millions of PROCESSED rows.
CREATE INDEX IF NOT EXISTS idx_outbox_events_claimable
  ON public.outbox_events (status, available_at)
  WHERE status IN ('PENDING', 'FAILED');

-- Per-aggregate lookup (debugging / replay tooling).
CREATE INDEX IF NOT EXISTS idx_outbox_events_aggregate
  ON public.outbox_events (tenant_id, aggregate_id);

-- ============================================================================
-- 2b. Consumer-side idempotency for AR invoices (§1P.4)
-- ============================================================================
-- A retried DELIVERY_CHALLAN_DISPATCHED event must never create a second
-- invoice. The consumer inserts with `ON CONFLICT (source_dispatch_id) DO
-- NOTHING`, which needs a UNIQUE constraint on the source key.
ALTER TABLE public.ar_invoices
  ADD COLUMN IF NOT EXISTS source_dispatch_id text;

CREATE UNIQUE INDEX IF NOT EXISTS ar_invoices_source_dispatch_uq
  ON public.ar_invoices (tenant_id, source_dispatch_id)
  WHERE source_dispatch_id IS NOT NULL;

-- ============================================================================
-- 3. Tenant isolation (RLS) + grants — EXACT sibling pattern (§1O.1)
-- ============================================================================
ALTER TABLE public.outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbox_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS outbox_events_tenant_isolation ON public.outbox_events;
CREATE POLICY outbox_events_tenant_isolation ON public.outbox_events
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.outbox_events TO erp_app;

-- idempotency_keys predates the RLS sweep; bring it under the same guarantee.
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS idempotency_keys_tenant_isolation ON public.idempotency_keys;
CREATE POLICY idempotency_keys_tenant_isolation ON public.idempotency_keys
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.idempotency_keys TO erp_app;

-- migrate:down
DROP POLICY IF EXISTS idempotency_keys_tenant_isolation ON public.idempotency_keys;
DROP POLICY IF EXISTS outbox_events_tenant_isolation ON public.outbox_events;
DROP TABLE IF EXISTS public.outbox_events;
DROP INDEX IF EXISTS public.ar_invoices_source_dispatch_uq;
ALTER TABLE public.ar_invoices DROP COLUMN IF EXISTS source_dispatch_id;
ALTER TABLE public.idempotency_keys
  DROP CONSTRAINT IF EXISTS idempotency_keys_status_chk,
  DROP COLUMN IF EXISTS response_status,
  DROP COLUMN IF EXISTS status;
