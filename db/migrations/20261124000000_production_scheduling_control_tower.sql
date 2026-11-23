-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Production Scheduling Control Tower (PSC)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The shop floor (200 machines, 3 shifts, 3 converging departments: Production /
-- Sales / RM Store) has no single source of truth for "what is each machine
-- doing this shift, and what is stopping it". This migration creates the 16
-- tables that back the Production Scheduling Control Tower.
--
-- Design rules honoured:
--   §1G Rule #15 — the pgTable SSOT lives in
--                  packages/shared/src/schema/productionScheduling.ts; this
--                  migration is the physical twin and must match it exactly.
--   §1O.1        — every table carries tenant_id and gets RLS ENABLE + FORCE +
--                  a tenant-isolation POLICY + GRANT to erp_app.
--   §1R.2        — tenant-first composite indexes; cursor pagination.
--   §1R.3        — quantities are numeric(18,4); the material ledger is
--                  append-only and current_stock is a cached projection.
--   §1L Rule #36 — expand-only, idempotent (IF NOT EXISTS / DROP POLICY IF
--                  EXISTS), safe to re-run and safe on a fresh DB.
--
-- All tables are prefixed `ps_` to avoid colliding with the existing
-- business.ts tables (machines / sales_orders / shifts already exist there).

-- ============================================================================
-- 1. Shifts — drives auto-carry + auto-confirm crons
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_shifts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name              text NOT NULL,
  start_time        text NOT NULL,
  end_time          text NOT NULL,
  input_cutoff_time text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_shifts_tenant_name_uq
  ON public.ps_shifts (tenant_id, name);

-- ============================================================================
-- 2. Machine groups (lines / cells) — physical floor grid position
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_machine_groups (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name               text NOT NULL,
  floor_position_row integer NOT NULL DEFAULT 0,
  floor_position_col integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_machine_groups_tenant_name_uq
  ON public.ps_machine_groups (tenant_id, name);

-- ============================================================================
-- 3. Machines — 200 rows, each with a QR token
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_machines (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code               text NOT NULL,
  name               text NOT NULL,
  group_id           uuid NOT NULL REFERENCES public.ps_machine_groups(id) ON DELETE RESTRICT,
  capacity_per_shift integer NOT NULL DEFAULT 0,
  qr_token           text NOT NULL,
  product_capability jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_machines_tenant_code_uq
  ON public.ps_machines (tenant_id, code);
CREATE UNIQUE INDEX IF NOT EXISTS ps_machines_qr_token_uq
  ON public.ps_machines (qr_token);
CREATE INDEX IF NOT EXISTS ps_machines_tenant_group_idx
  ON public.ps_machines (tenant_id, group_id);

-- ============================================================================
-- 4. Machine-day status — ONE row per machine per shift (the state machine)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_machine_day_status (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  machine_id   uuid NOT NULL REFERENCES public.ps_machines(id) ON DELETE CASCADE,
  date         date NOT NULL,
  shift        text NOT NULL,
  status       text NOT NULL DEFAULT 'assumed',
  confirmed_by text,
  confirmed_at timestamptz,
  source       text NOT NULL DEFAULT 'auto_carry',
  issue_id     uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_machine_day_status_uq
  ON public.ps_machine_day_status (machine_id, date, shift);
CREATE INDEX IF NOT EXISTS ps_machine_day_status_tenant_date_shift_idx
  ON public.ps_machine_day_status (tenant_id, date, shift);

-- ============================================================================
-- 5. Products
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_products (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sku                 text NOT NULL,
  name                text NOT NULL,
  unit                text NOT NULL DEFAULT 'NOS',
  standard_batch_size integer NOT NULL DEFAULT 1,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_products_tenant_sku_uq
  ON public.ps_products (tenant_id, sku);

-- ============================================================================
-- 6. Raw materials — current_stock is a CACHED projection of the ledger (§1R.3)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_raw_materials (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  code            text NOT NULL,
  name            text NOT NULL,
  unit            text NOT NULL DEFAULT 'KG',
  current_stock   numeric(18,4) NOT NULL DEFAULT 0,
  min_stock       numeric(18,4) NOT NULL DEFAULT 0,
  last_counted_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_raw_materials_tenant_code_uq
  ON public.ps_raw_materials (tenant_id, code);

-- ============================================================================
-- 7. BOM — product → material consumption
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_bom (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  product_id   uuid NOT NULL REFERENCES public.ps_products(id) ON DELETE CASCADE,
  material_id  uuid NOT NULL REFERENCES public.ps_raw_materials(id) ON DELETE RESTRICT,
  qty_per_unit numeric(18,4) NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_bom_product_material_uq
  ON public.ps_bom (product_id, material_id);

-- ============================================================================
-- 8. Material transactions — APPEND-ONLY ledger (§1R.3)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_material_transactions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  material_id uuid NOT NULL REFERENCES public.ps_raw_materials(id) ON DELETE RESTRICT,
  type        text NOT NULL,
  qty         numeric(18,4) NOT NULL,
  machine_id  uuid REFERENCES public.ps_machines(id) ON DELETE SET NULL,
  schedule_id uuid,
  ref_doc     text,
  photo_url   text,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ps_material_txn_tenant_material_idx
  ON public.ps_material_transactions (tenant_id, material_id);
CREATE INDEX IF NOT EXISTS ps_material_txn_tenant_created_idx
  ON public.ps_material_transactions (tenant_id, created_at);

-- ============================================================================
-- 9. Sales orders — demand pool
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_sales_orders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_no    text NOT NULL,
  customer    text NOT NULL,
  product_id  uuid NOT NULL REFERENCES public.ps_products(id) ON DELETE RESTRICT,
  qty_ordered numeric(18,4) NOT NULL DEFAULT 0,
  qty_produced numeric(18,4) NOT NULL DEFAULT 0,
  priority    text NOT NULL DEFAULT 'normal',
  due_date    date NOT NULL,
  status      text NOT NULL DEFAULT 'open',
  created_by  text,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_sales_orders_tenant_order_no_uq
  ON public.ps_sales_orders (tenant_id, order_no);
CREATE INDEX IF NOT EXISTS ps_sales_orders_tenant_due_idx
  ON public.ps_sales_orders (tenant_id, due_date);

-- ============================================================================
-- 10. Published plans — publishing creates an IMMUTABLE version
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_published_plans (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  date         date NOT NULL,
  shift        text NOT NULL,
  published_by text,
  published_at timestamptz NOT NULL DEFAULT now(),
  version      integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_published_plans_uq
  ON public.ps_published_plans (tenant_id, date, shift, version);

-- ============================================================================
-- 11. Schedule entries — the unit of the schedule
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_schedule_entries (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  date              date NOT NULL,
  shift             text NOT NULL,
  machine_id        uuid NOT NULL REFERENCES public.ps_machines(id) ON DELETE CASCADE,
  product_id        uuid NOT NULL REFERENCES public.ps_products(id) ON DELETE RESTRICT,
  order_id          uuid REFERENCES public.ps_sales_orders(id) ON DELETE SET NULL,
  planned_qty       numeric(18,4) NOT NULL DEFAULT 0,
  produced_qty      numeric(18,4) NOT NULL DEFAULT 0,
  rejected_qty      numeric(18,4) NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'draft',
  published_plan_id uuid REFERENCES public.ps_published_plans(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ps_schedule_entries_tenant_date_shift_idx
  ON public.ps_schedule_entries (tenant_id, date, shift);
CREATE INDEX IF NOT EXISTS ps_schedule_entries_tenant_machine_idx
  ON public.ps_schedule_entries (tenant_id, machine_id);
CREATE INDEX IF NOT EXISTS ps_schedule_entries_tenant_order_idx
  ON public.ps_schedule_entries (tenant_id, order_id);

-- ============================================================================
-- 12. Issues — the issue spine
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_issues (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  dept        text NOT NULL,
  category    text NOT NULL,
  title       text NOT NULL,
  severity    text NOT NULL,
  status      text NOT NULL DEFAULT 'reported',
  reported_by text,
  assigned_to text,
  machine_id  uuid REFERENCES public.ps_machines(id) ON DELETE SET NULL,
  order_id    uuid REFERENCES public.ps_sales_orders(id) ON DELETE SET NULL,
  material_id uuid REFERENCES public.ps_raw_materials(id) ON DELETE SET NULL,
  eta         timestamptz,
  resolved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ps_issues_tenant_status_idx
  ON public.ps_issues (tenant_id, status);
CREATE INDEX IF NOT EXISTS ps_issues_tenant_severity_idx
  ON public.ps_issues (tenant_id, severity);
CREATE INDEX IF NOT EXISTS ps_issues_tenant_machine_idx
  ON public.ps_issues (tenant_id, machine_id);

-- ============================================================================
-- 13. Issue impacts — auto-computed server-side
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_issue_impacts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  issue_id          uuid NOT NULL REFERENCES public.ps_issues(id) ON DELETE CASCADE,
  schedule_entry_id uuid REFERENCES public.ps_schedule_entries(id) ON DELETE SET NULL,
  order_id          uuid REFERENCES public.ps_sales_orders(id) ON DELETE SET NULL,
  impact_type       text NOT NULL,
  affected_qty      numeric(18,4) NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ps_issue_impacts_tenant_issue_idx
  ON public.ps_issue_impacts (tenant_id, issue_id);

-- ============================================================================
-- 14. Issue updates — comment thread (text / photo / voice)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_issue_updates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  issue_id   uuid NOT NULL REFERENCES public.ps_issues(id) ON DELETE CASCADE,
  user_id    text,
  text       text,
  photo_url  text,
  voice_url  text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ps_issue_updates_tenant_issue_idx
  ON public.ps_issue_updates (tenant_id, issue_id);

-- ============================================================================
-- 15. Escalation rules — drives the escalation timer
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_escalation_rules (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  severity           text NOT NULL,
  ack_within_min     integer NOT NULL DEFAULT 15,
  resolve_within_min integer NOT NULL DEFAULT 120,
  escalate_to_role   text NOT NULL DEFAULT 'production_manager',
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ps_escalation_rules_tenant_severity_uq
  ON public.ps_escalation_rules (tenant_id, severity);

-- ============================================================================
-- 16. Audit log — powers provenance tags
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ps_audit_log (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  entity     text NOT NULL,
  entity_id  text NOT NULL,
  field      text NOT NULL,
  old_value  text,
  new_value  text,
  user_id    text,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ps_audit_log_tenant_entity_idx
  ON public.ps_audit_log (tenant_id, entity, entity_id);

-- ============================================================================
-- 17. CHECK constraints — the enum vocabulary (§1R.5 expand-only)
-- ============================================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_machine_day_status_status_chk') THEN
    ALTER TABLE public.ps_machine_day_status
      ADD CONSTRAINT ps_machine_day_status_status_chk
      CHECK (status IN ('assumed', 'confirmed', 'down', 'maintenance', 'idle'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_machine_day_status_source_chk') THEN
    ALTER TABLE public.ps_machine_day_status
      ADD CONSTRAINT ps_machine_day_status_source_chk
      CHECK (source IN ('manual', 'auto_carry', 'auto_cutoff', 'qty_heartbeat'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_schedule_entries_status_chk') THEN
    ALTER TABLE public.ps_schedule_entries
      ADD CONSTRAINT ps_schedule_entries_status_chk
      CHECK (status IN ('draft', 'published', 'running', 'blocked', 'completed', 'carried_forward'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_sales_orders_priority_chk') THEN
    ALTER TABLE public.ps_sales_orders
      ADD CONSTRAINT ps_sales_orders_priority_chk
      CHECK (priority IN ('urgent', 'high', 'normal', 'low'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_issues_dept_chk') THEN
    ALTER TABLE public.ps_issues
      ADD CONSTRAINT ps_issues_dept_chk
      CHECK (dept IN ('production', 'sales', 'rm_store'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_issues_category_chk') THEN
    ALTER TABLE public.ps_issues
      ADD CONSTRAINT ps_issues_category_chk
      CHECK (category IN ('machine_down', 'material_short', 'quality', 'manpower', 'power', 'order_change', 'other'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_issues_severity_chk') THEN
    ALTER TABLE public.ps_issues
      ADD CONSTRAINT ps_issues_severity_chk
      CHECK (severity IN ('stops_production', 'at_risk', 'fyi'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_issues_status_chk') THEN
    ALTER TABLE public.ps_issues
      ADD CONSTRAINT ps_issues_status_chk
      CHECK (status IN ('reported', 'acknowledged', 'in_progress', 'resolved', 'closed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_material_txn_type_chk') THEN
    ALTER TABLE public.ps_material_transactions
      ADD CONSTRAINT ps_material_txn_type_chk
      CHECK (type IN ('receipt', 'issue', 'adjustment', 'count'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_issue_impacts_type_chk') THEN
    ALTER TABLE public.ps_issue_impacts
      ADD CONSTRAINT ps_issue_impacts_type_chk
      CHECK (impact_type IN ('blocked', 'delayed', 'reduced'));
  END IF;
END $$;

-- ============================================================================
-- 18. Tenant isolation (RLS) + grants — EXACT sibling pattern (§1O.1)
-- ============================================================================
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'ps_shifts', 'ps_machine_groups', 'ps_machines', 'ps_machine_day_status',
    'ps_products', 'ps_raw_materials', 'ps_bom', 'ps_material_transactions',
    'ps_sales_orders', 'ps_published_plans', 'ps_schedule_entries', 'ps_issues',
    'ps_issue_impacts', 'ps_issue_updates', 'ps_escalation_rules', 'ps_audit_log'
  ];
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
  tables text[] := ARRAY[
    'ps_audit_log', 'ps_escalation_rules', 'ps_issue_updates', 'ps_issue_impacts',
    'ps_issues', 'ps_schedule_entries', 'ps_published_plans', 'ps_sales_orders',
    'ps_material_transactions', 'ps_bom', 'ps_raw_materials', 'ps_products',
    'ps_machine_day_status', 'ps_machines', 'ps_machine_groups', 'ps_shifts'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_isolation', t);
    EXECUTE format('DROP TABLE IF EXISTS public.%I', t);
  END LOOP;
END $$;
