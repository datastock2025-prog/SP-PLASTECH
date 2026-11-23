-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1P.8 PAYMENT_RECEIVED event (Finance → Analytics)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The §1P.8 cross-module event catalogue lists `PAYMENT_RECEIVED` (Finance →
-- Analytics). The Finance payments/receipts resource already inserts the
-- `finance_payments_receipts` row in-transaction. The Analytics side — a
-- denormalized cash-in fact projection the reporting engine reads without
-- re-aggregating the receipts ledger — is the missing consumer.
--
-- A retried `PAYMENT_RECEIVED` event must never double-count a receipt. The
-- consumer upserts with `ON CONFLICT (tenant_id, receipt_id) DO NOTHING`,
-- which needs a UNIQUE constraint on the source key. This mirrors the exact
-- `journal_entries.source_ref` idempotency pattern from 20261119000000.
--
-- Idempotent: guarded with IF NOT EXISTS so it is safe to re-run and safe on a
-- fresh DB. Expand-only (§1L Rule #36) — no drops of existing columns/data.

-- ============================================================================
-- 1. Analytics payment fact projection (§1R.4 — sub-10ms reporting)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.analytics_payment_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  plant_id uuid,
  receipt_id uuid NOT NULL,
  doc_number text,
  doc_type text,
  party_type text,
  party_id text,
  party_name text,
  amount numeric(18,4) NOT NULL DEFAULT 0,
  charges numeric(18,4) NOT NULL DEFAULT 0,
  tds_amount numeric(18,4) NOT NULL DEFAULT 0,
  payment_mode text,
  ref_number text,
  doc_date date,
  allocation_count integer NOT NULL DEFAULT 0,
  received_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Consumer-side idempotency: a retried event is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS analytics_payment_facts_receipt_uq
  ON public.analytics_payment_facts (tenant_id, receipt_id);

-- Tenant-first composite index for the reporting reads (§1R.2).
CREATE INDEX IF NOT EXISTS analytics_payment_facts_tenant_date_idx
  ON public.analytics_payment_facts (tenant_id, doc_date);

-- migrate:down
DROP INDEX IF EXISTS public.analytics_payment_facts_tenant_date_idx;
DROP INDEX IF EXISTS public.analytics_payment_facts_receipt_uq;
DROP TABLE IF EXISTS public.analytics_payment_facts;
