-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Production Staging Queue (§3.1)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- Operators report production by scanning a QR code on the machine (no login).
-- The Golden Rule is that an unapproved operator submission must NEVER directly
-- alter live inventory, Work Order completion, or accounting records. This
-- migration creates the isolated Pending Staging Queue that operator input lands
-- in FIRST; a supervisor reviews and batch-approves before anything hits the
-- live ledger.
--
-- Design rules honoured:
--   §1G Rule #15 — the pgTable SSOT lives in
--                  packages/shared/src/schema/productionScheduling.ts; this
--                  migration is the physical twin and must match it exactly.
--   §1O.1        — the table carries tenant_id and gets RLS ENABLE + FORCE +
--                  a tenant-isolation POLICY + GRANT to erp_app.
--   §1R.2        — tenant-first composite indexes; cursor pagination.
--   §1R.3        — quantities are numeric(18,4); never floats.
--   §1L Rule #36 — expand-only, idempotent (IF NOT EXISTS / DROP POLICY IF
--                  EXISTS), safe to re-run and safe on a fresh DB.
--
-- The table is prefixed `ps_` to match the rest of the Production Scheduling
-- Control Tower tables.

-- ============================================================================
-- 1. Production staging queue — operator QR submissions land here FIRST
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_production_staging (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  work_order_id         uuid,
  machine_id            uuid NOT NULL REFERENCES public.ps_machines(id) ON DELETE CASCADE,
  product_id            uuid REFERENCES public.ps_products(id) ON DELETE SET NULL,
  schedule_entry_id     uuid,
  date                  date NOT NULL,
  shift                 text NOT NULL,
  good_qty              numeric(18,4) NOT NULL DEFAULT 0,
  rejected_qty          numeric(18,4) NOT NULL DEFAULT 0,
  operator_name         text NOT NULL,
  operator_id           text,
  submitted_at          timestamptz NOT NULL DEFAULT now(),
  device_meta           jsonb,
  anomaly_flags         jsonb NOT NULL DEFAULT '[]'::jsonb,
  status                text NOT NULL DEFAULT 'pending',
  -- Original submitted qty is preserved above; these hold the FINAL approved qty (audit).
  approved_good_qty     numeric(18,4),
  approved_rejected_qty numeric(18,4),
  approved_by           text,
  approved_at           timestamptz,
  rejected_by           text,
  rejected_at           timestamptz,
  rejection_reason      text,
  idempotency_key       text NOT NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- Duplicate-submission protection (§3.1 Phase B): a retried form session with
-- the same transaction reference records exactly once.
CREATE UNIQUE INDEX IF NOT EXISTS ps_production_staging_tenant_idem_uq
  ON public.ps_production_staging (tenant_id, idempotency_key);

-- Supervisor review queue: pending rows for a date + shift, tenant-scoped.
CREATE INDEX IF NOT EXISTS ps_production_staging_tenant_status_date_shift_idx
  ON public.ps_production_staging (tenant_id, status, date, shift);

-- Anomaly checks (rapid repeat / impossible rate) scan by machine + date + shift.
CREATE INDEX IF NOT EXISTS ps_production_staging_machine_date_shift_idx
  ON public.ps_production_staging (machine_id, date, shift);

-- ============================================================================
-- 2. CHECK constraints — the enum vocabulary (§1R.5 expand-only)
-- ============================================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_production_staging_status_chk') THEN
    ALTER TABLE public.ps_production_staging
      ADD CONSTRAINT ps_production_staging_status_chk
      CHECK (status IN ('pending', 'approved', 'rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_production_staging_good_qty_chk') THEN
    ALTER TABLE public.ps_production_staging
      ADD CONSTRAINT ps_production_staging_good_qty_chk
      CHECK (good_qty >= 0 AND rejected_qty >= 0);
  END IF;
END $$;

-- ============================================================================
-- 3. Tenant isolation (RLS) + grants — EXACT sibling pattern (§1O.1)
-- ============================================================================
DO $$
DECLARE
  t text;
  tables text[] := ARRAY['ps_production_staging'];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t || '_tenant_isolation', t
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO erp_app', t);
  END LOOP;
END $$;

-- migrate:down
DO $$
DECLARE
  t text;
  tables text[] := ARRAY['ps_production_staging'];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_isolation', t);
    EXECUTE format('DROP TABLE IF EXISTS public.%I', t);
  END LOOP;
END $$;
