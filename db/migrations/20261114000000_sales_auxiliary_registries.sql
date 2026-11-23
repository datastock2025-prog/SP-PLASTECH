-- migrate:up
-- Sales auxiliary registries (quotations, RMAs, monthly plan orders).
-- Replaces the former static/empty stub endpoints with real DB-backed tables.

-- 1. Quotations
CREATE TABLE IF NOT EXISTS public.quotations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  quote_number text NOT NULL,
  customer_id text,
  customer_name text,
  quote_date text,
  valid_until text,
  currency text NOT NULL DEFAULT 'INR',
  subtotal numeric(14, 2) NOT NULL DEFAULT 0,
  tax_amount numeric(14, 2) NOT NULL DEFAULT 0,
  total_amount numeric(14, 2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft',
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS quotations_tenant_number_uq ON public.quotations (tenant_id, quote_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_quotations_tenant_status ON public.quotations (tenant_id, status) WHERE deleted_at IS NULL;

ALTER TABLE public.quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quotations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quotations_tenant_isolation ON public.quotations;
CREATE POLICY quotations_tenant_isolation ON public.quotations
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quotations TO erp_app;

-- 2. Return Merchandise Authorizations (RMA)
CREATE TABLE IF NOT EXISTS public.rmas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  rma_number text NOT NULL,
  customer_id text,
  customer_name text,
  so_id text,
  item_code text,
  item_name text,
  return_qty numeric(14, 4) NOT NULL DEFAULT 0,
  reason text,
  disposition text,
  status text NOT NULL DEFAULT 'open',
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS rmas_tenant_number_uq ON public.rmas (tenant_id, rma_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_rmas_tenant_status ON public.rmas (tenant_id, status) WHERE deleted_at IS NULL;

ALTER TABLE public.rmas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rmas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rmas_tenant_isolation ON public.rmas;
CREATE POLICY rmas_tenant_isolation ON public.rmas
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rmas TO erp_app;

-- 3. Monthly Plan Orders
CREATE TABLE IF NOT EXISTS public.monthly_plan_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  plan_number text NOT NULL,
  plan_month text,
  customer_id text,
  customer_name text,
  item_code text,
  item_name text,
  planned_qty numeric(14, 4) NOT NULL DEFAULT 0,
  confirmed_qty numeric(14, 4) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS monthly_plan_orders_tenant_number_uq ON public.monthly_plan_orders (tenant_id, plan_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_monthly_plan_orders_tenant_status ON public.monthly_plan_orders (tenant_id, status) WHERE deleted_at IS NULL;

ALTER TABLE public.monthly_plan_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monthly_plan_orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS monthly_plan_orders_tenant_isolation ON public.monthly_plan_orders;
CREATE POLICY monthly_plan_orders_tenant_isolation ON public.monthly_plan_orders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.monthly_plan_orders TO erp_app;

-- migrate:down
DROP TABLE IF EXISTS public.monthly_plan_orders;
DROP TABLE IF EXISTS public.rmas;
DROP TABLE IF EXISTS public.quotations;
