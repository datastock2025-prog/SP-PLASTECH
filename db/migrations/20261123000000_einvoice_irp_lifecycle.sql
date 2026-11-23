-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — §1V GST E-Invoice (IRP) Lifecycle & Post-Posting Correction
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The AR invoice table (`public.ar_invoices`) already carries `irn` + `qr_code`,
-- but has no lifecycle state machine, no acknowledgement metadata, and no
-- post-posting correction links. §1V requires:
--
--   1. Strict immutability after posting (§1V.1) — a `status` state machine
--      (DRAFT → POSTING → POSTED → CANCEL_PENDING → CANCELLED | FAILED) plus a
--      `document_type` (INV | CRN | DBN) so a credit/debit note is a first-class
--      document, not a mutation of the original.
--   2. The 24h cancel window (§1V.2) — `irn_generated_at` is the clock the
--      server re-validates; `cancel_reason_code` / `cancel_remarks` record why.
--   3. Post-24h corrections (§1V.3) — `original_invoice_id` /
--      `original_invoice_number` / `original_invoice_date` link a CRN/DBN to the
--      posted invoice it amends; `amended_from_invoice_id` links a re-issued
--      clone to the cancelled original.
--   4. Exact precision (§1V.5) — `public.einvoice_lines` stores every money
--      figure in bigint PAISE (never floats).
--
-- Idempotent: guarded with IF NOT EXISTS / DROP POLICY IF EXISTS so it is safe to
-- re-run and safe on a fresh DB. Expand-only (§1L Rule #36) — no drops of
-- existing columns/data.

-- ============================================================================
-- 1. Extend public.ar_invoices with the IRP lifecycle columns (§1V.1–§1V.3)
-- ============================================================================
ALTER TABLE public.ar_invoices
  ADD COLUMN IF NOT EXISTS document_type text NOT NULL DEFAULT 'INV',
  ADD COLUMN IF NOT EXISTS ack_no text,
  ADD COLUMN IF NOT EXISTS ack_date timestamptz,
  ADD COLUMN IF NOT EXISTS irn_generated_at timestamptz,
  ADD COLUMN IF NOT EXISTS signed_qr_code text,
  ADD COLUMN IF NOT EXISTS cancel_reason_code text,
  ADD COLUMN IF NOT EXISTS cancel_remarks text,
  ADD COLUMN IF NOT EXISTS original_invoice_id uuid,
  ADD COLUMN IF NOT EXISTS original_invoice_number text,
  ADD COLUMN IF NOT EXISTS original_invoice_date timestamptz,
  ADD COLUMN IF NOT EXISTS amended_from_invoice_id uuid;

-- Constrain the document type + lifecycle state machine (§1V.1).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'ar_invoices_document_type_chk'
  ) THEN
    ALTER TABLE public.ar_invoices
      ADD CONSTRAINT ar_invoices_document_type_chk
      CHECK (document_type IN ('INV', 'CRN', 'DBN'));
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'ar_invoices_einvoice_status_chk'
  ) THEN
    ALTER TABLE public.ar_invoices
      ADD CONSTRAINT ar_invoices_einvoice_status_chk
      CHECK (status IN ('DRAFT', 'POSTING', 'POSTED', 'CANCEL_PENDING', 'CANCELLED', 'FAILED'));
  END IF;
END $$;

-- §1V.1 — an IRN is globally unique; a partial unique index prevents two rows
-- ever claiming the same government reference number.
CREATE UNIQUE INDEX IF NOT EXISTS ar_invoices_irn_uq
  ON public.ar_invoices (irn)
  WHERE irn IS NOT NULL;

-- §1V.1 — the invoice_number of a cancelled invoice is permanently locked and
-- can never be reused. Tenant-first composite unique index.
CREATE UNIQUE INDEX IF NOT EXISTS ar_invoices_tenant_number_uq
  ON public.ar_invoices (tenant_id, invoice_number);

-- §1V.3 — fast lookup of the correction notes that amend a given invoice.
CREATE INDEX IF NOT EXISTS ar_invoices_original_invoice_idx
  ON public.ar_invoices (tenant_id, original_invoice_id)
  WHERE original_invoice_id IS NOT NULL;

-- ============================================================================
-- 2. Create public.einvoice_lines (bigint paise, §1V.5)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.einvoice_lines (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  invoice_id            uuid NOT NULL REFERENCES public.ar_invoices(id) ON DELETE CASCADE,
  line_no               integer NOT NULL DEFAULT 1,
  hsn_sac_code          text NOT NULL,
  description           text,
  quantity              numeric(18,4) NOT NULL DEFAULT 0,
  unit                  text DEFAULT 'NOS',
  unit_rate_paise       bigint NOT NULL DEFAULT 0,
  taxable_amount_paise  bigint NOT NULL DEFAULT 0,
  cgst_paise            bigint NOT NULL DEFAULT 0,
  sgst_paise            bigint NOT NULL DEFAULT 0,
  igst_paise            bigint NOT NULL DEFAULT 0,
  cess_paise            bigint NOT NULL DEFAULT 0,
  total_paise           bigint NOT NULL DEFAULT 0,
  version               integer NOT NULL DEFAULT 1,
  created_by            text,
  updated_by            text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  deleted_at            timestamptz
);

-- Tenant-first composite index for the per-invoice line fetch (§1R.2).
CREATE INDEX IF NOT EXISTS einvoice_lines_tenant_invoice_idx
  ON public.einvoice_lines (tenant_id, invoice_id);

-- ============================================================================
-- 3. Tenant isolation (RLS) + grants — EXACT sibling pattern (§1O.1)
-- ============================================================================
ALTER TABLE public.einvoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.einvoice_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS einvoice_lines_tenant_isolation ON public.einvoice_lines;
CREATE POLICY einvoice_lines_tenant_isolation ON public.einvoice_lines
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.einvoice_lines TO erp_app;

-- ar_invoices predates the RLS sweep in some environments; re-assert it so the
-- new lifecycle columns are covered by the same tenant guarantee.
ALTER TABLE public.ar_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ar_invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ar_invoices_tenant_isolation ON public.ar_invoices;
CREATE POLICY ar_invoices_tenant_isolation ON public.ar_invoices
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ar_invoices TO erp_app;

-- migrate:down
DROP POLICY IF EXISTS einvoice_lines_tenant_isolation ON public.einvoice_lines;
DROP TABLE IF EXISTS public.einvoice_lines;

DROP INDEX IF EXISTS public.ar_invoices_original_invoice_idx;
DROP INDEX IF EXISTS public.ar_invoices_tenant_number_uq;
DROP INDEX IF EXISTS public.ar_invoices_irn_uq;

ALTER TABLE public.ar_invoices DROP CONSTRAINT IF EXISTS ar_invoices_einvoice_status_chk;
ALTER TABLE public.ar_invoices DROP CONSTRAINT IF EXISTS ar_invoices_document_type_chk;

ALTER TABLE public.ar_invoices
  DROP COLUMN IF EXISTS amended_from_invoice_id,
  DROP COLUMN IF EXISTS original_invoice_date,
  DROP COLUMN IF EXISTS original_invoice_number,
  DROP COLUMN IF EXISTS original_invoice_id,
  DROP COLUMN IF EXISTS cancel_remarks,
  DROP COLUMN IF EXISTS cancel_reason_code,
  DROP COLUMN IF EXISTS signed_qr_code,
  DROP COLUMN IF EXISTS irn_generated_at,
  DROP COLUMN IF EXISTS ack_date,
  DROP COLUMN IF EXISTS ack_no,
  DROP COLUMN IF EXISTS document_type;
