-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1P.8 JOURNAL_POSTED event (Finance → Analytics)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The §1P.8 cross-module event catalogue lists `JOURNAL_POSTED` (Finance →
-- Analytics). The Finance journal-posting handler already flips the JE status to
-- POSTED and updates the GL account balances in-transaction. The Analytics side
-- — a denormalized GL fact projection the reporting engine reads without
-- re-aggregating the ledger — is the missing consumer.
--
-- A retried `JOURNAL_POSTED` event must never double-count a posting. The
-- consumer upserts with `ON CONFLICT (tenant_id, journal_entry_id) DO NOTHING`,
-- which needs a UNIQUE constraint on the source key. This mirrors the exact
-- `journal_entries.source_ref` idempotency pattern from 20261119000000.
--
-- Idempotent: guarded with IF NOT EXISTS so it is safe to re-run and safe on a
-- fresh DB. Expand-only (§1L Rule #36) — no drops of existing columns/data.

-- ============================================================================
-- 1. Analytics GL fact projection (§1R.4 — sub-10ms reporting)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.analytics_gl_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  plant_id uuid,
  journal_entry_id uuid NOT NULL,
  je_number text,
  je_type text,
  je_date date,
  period text,
  fiscal_year integer,
  total_debit numeric(18,4) NOT NULL DEFAULT 0,
  total_credit numeric(18,4) NOT NULL DEFAULT 0,
  line_count integer NOT NULL DEFAULT 0,
  posted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Consumer-side idempotency: a retried event is a no-op.
CREATE UNIQUE INDEX IF NOT EXISTS analytics_gl_facts_je_uq
  ON public.analytics_gl_facts (tenant_id, journal_entry_id);

-- Tenant-first composite index for the reporting reads (§1R.2).
CREATE INDEX IF NOT EXISTS analytics_gl_facts_tenant_period_idx
  ON public.analytics_gl_facts (tenant_id, fiscal_year, period);

-- migrate:down
DROP INDEX IF EXISTS public.analytics_gl_facts_tenant_period_idx;
DROP INDEX IF EXISTS public.analytics_gl_facts_je_uq;
DROP TABLE IF EXISTS public.analytics_gl_facts;
