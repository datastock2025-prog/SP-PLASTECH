-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1P.8 STOCK_MOVED event (Warehouse → Finance)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The §1P.8 cross-module event catalogue lists `STOCK_MOVED` (Warehouse →
-- Finance). The Warehouse inter-store transfer handlers already post the OUT/IN
-- stock-movement-ledger rows in-transaction. The Finance side — the inventory
-- valuation journal entry (Dr Inventory / Cr Inventory-in-transit) — is the
-- missing consumer.
--
-- A retried `STOCK_MOVED` event must never create a second journal entry. The
-- consumer inserts with `ON CONFLICT (tenant_id, source_ref) DO NOTHING`, which
-- needs a UNIQUE constraint on the source key. This mirrors the exact
-- `ar_invoices.source_dispatch_id` / `ap_invoices.source_grn_id` pattern.
--
-- Idempotent: guarded with IF NOT EXISTS so it is safe to re-run and safe on a
-- fresh DB. Expand-only (§1L Rule #36) — no drops of existing columns/data.

-- ============================================================================
-- 1. Consumer-side idempotency for auto-posted journal entries (§1P.4)
-- ============================================================================
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS source_ref text;

CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_source_ref_uq
  ON public.journal_entries (tenant_id, source_ref)
  WHERE source_ref IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS public.journal_entries_source_ref_uq;
ALTER TABLE public.journal_entries DROP COLUMN IF EXISTS source_ref;
