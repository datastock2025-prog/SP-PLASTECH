-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1N Finance audit fix: AP-approve idempotency
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The §1N per-module audit of the Finance module (tracker row 38) found that
-- `handleApproveApInvoice` (apps/api/src/modules/finance/finance.hono.ts) was
-- NOT idempotent: it flipped the AP invoice status to APPROVED and then did a
-- read-then-insert of the auto-posted journal entry, keyed on
-- `journal_entries.reference_number`. With no UNIQUE constraint on that key,
-- two concurrent approvals of the same invoice could both pass the read and
-- both insert a JE → DOUBLE PAYABLES.
--
-- The handler now (a) checks for an existing JE BEFORE flipping the status,
-- (b) inserts with `ON CONFLICT (tenant_id, reference_number) DO NOTHING`, and
-- (c) bumps `gl_accounts.version` on every balance update. This migration adds
-- the UNIQUE constraint that (b) depends on.
--
-- Idempotent: guarded with IF NOT EXISTS so it is safe to re-run and safe on a
-- fresh DB. Expand-only (§1L Rule #36) — no drops of existing columns/data.
--
-- NOTE: the index is PARTIAL (`WHERE reference_number IS NOT NULL`) so the many
-- journal entries that carry no reference number are unaffected. If a legacy
-- DB already contains duplicate (tenant_id, reference_number) pairs, the
-- CREATE UNIQUE INDEX will fail loudly — that is intentional (it surfaces the
-- pre-existing double-posting bug rather than silently masking it). Resolve
-- duplicates before applying.

-- ============================================================================
-- 1. Idempotency key for auto-posted AP journal entries (§1N Finance fix)
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS journal_entries_reference_number_uq
  ON public.journal_entries (tenant_id, reference_number)
  WHERE reference_number IS NOT NULL;

-- migrate:down
DROP INDEX IF EXISTS public.journal_entries_reference_number_uq;
