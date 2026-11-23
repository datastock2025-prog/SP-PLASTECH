-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1P.8 GRN_POSTED event (Procurement → Finance)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The §1P.8 cross-module event catalogue lists `GRN_POSTED` (Procurement →
-- Warehouse + Finance). The Procurement GRN inward handler already moves stock
-- (Warehouse side, in-transaction). The Finance side — an AP invoice for the
-- received goods — is the missing consumer.
--
-- A retried `GRN_POSTED` event must never create a second AP invoice. The
-- consumer inserts with `ON CONFLICT (tenant_id, source_grn_id) DO NOTHING`,
-- which needs a UNIQUE constraint on the source key. This mirrors the exact
-- `ar_invoices.source_dispatch_id` pattern from 20261116000000.
--
-- Idempotent: guarded with IF NOT EXISTS so it is safe to re-run and safe on a
-- fresh DB. Expand-only (§1L Rule #36) — no drops of existing columns/data.

-- ============================================================================
-- 1. Consumer-side idempotency for AP invoices (§1P.4)
-- ============================================================================
ALTER TABLE public.ap_invoices
  ADD COLUMN IF NOT EXISTS source_grn_id text;

CREATE UNIQUE INDEX IF NOT EXISTS ap_invoices_source_grn_uq
  ON public.ap_invoices (tenant_id, source_grn_id)
  WHERE source_grn_id IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS public.ap_invoices_source_grn_uq;
ALTER TABLE public.ap_invoices DROP COLUMN IF EXISTS source_grn_id;
