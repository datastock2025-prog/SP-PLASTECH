-- migrate:up
-- Supplier Price Lists & Contract Formulas (commodity price schedules)
-- Backs the "Supplier Price Lists & Contract Formulas" screen and the
-- "Create Commodity Price Schedule & Formula" flow. PO unit price is sourced
-- from the active row here (price data handoff).

CREATE TABLE IF NOT EXISTS public.supplier_price_lists (
  id text PRIMARY KEY,
  price_list_id text NOT NULL,
  supplier_id text NOT NULL,
  supplier_name text,
  group_category text,
  item_code text NOT NULL,
  item_name text,
  uom text DEFAULT 'KG',
  currency text DEFAULT 'INR (₹)',
  unit_price numeric(14, 4) NOT NULL DEFAULT 0,
  effective_from date,
  effective_to date,
  moq numeric(14, 2) DEFAULT 0,
  lead_time_days integer DEFAULT 0,
  price_type text DEFAULT 'Fixed',
  index_reference text,
  base_index_value numeric(14, 4) DEFAULT 0,
  adjustment_formula text,
  freight_included boolean DEFAULT false,
  packing_included boolean DEFAULT false,
  tax_pct numeric(6, 2) DEFAULT 0,
  status text NOT NULL DEFAULT 'active',
  tiers jsonb NOT NULL DEFAULT '[]'::jsonb,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  created_by text,
  updated_by text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS spl_tenant_number_uq ON public.supplier_price_lists (tenant_id, price_list_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_spl_tenant_supplier ON public.supplier_price_lists (tenant_id, supplier_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_spl_tenant_item ON public.supplier_price_lists (tenant_id, item_code) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_spl_tenant_status ON public.supplier_price_lists (tenant_id, status) WHERE deleted_at IS NULL;

-- Enable and enforce Row Level Security
ALTER TABLE public.supplier_price_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_price_lists FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS spl_tenant_isolation ON public.supplier_price_lists;
CREATE POLICY spl_tenant_isolation ON public.supplier_price_lists
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.supplier_price_lists TO erp_app;

-- migrate:down
DROP TABLE IF EXISTS public.supplier_price_lists;
