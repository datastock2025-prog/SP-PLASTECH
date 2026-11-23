-- migrate:up
-- Quality auxiliary registries (CAPA, COA, Inspection Plans).
-- The frontend quality hooks call /qc-capas, /qc-coas and /qc-inspection-plans,
-- but no backing tables existed (Rule #14: SSOT is the real API/DB — build the
-- endpoint rather than returning a hardcoded fallback).

-- 1. CAPA (Corrective & Preventive Actions)
CREATE TABLE IF NOT EXISTS public.qc_capas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  capa_number text NOT NULL,
  source text,
  source_ref text,
  type text NOT NULL DEFAULT 'Corrective',
  problem text NOT NULL,
  owner text,
  priority text NOT NULL DEFAULT 'Medium',
  due_date text,
  stage text NOT NULL DEFAULT 'define',
  actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  effectiveness jsonb NOT NULL DEFAULT '{}'::jsonb,
  history jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS qc_capas_tenant_number_uq ON public.qc_capas (tenant_id, capa_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS qc_capas_tenant_stage_idx ON public.qc_capas (tenant_id, stage) WHERE deleted_at IS NULL;

ALTER TABLE public.qc_capas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qc_capas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS qc_capas_tenant_isolation ON public.qc_capas;
CREATE POLICY qc_capas_tenant_isolation ON public.qc_capas
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.qc_capas TO erp_app;

-- 2. COA (Certificates of Analysis)
CREATE TABLE IF NOT EXISTS public.qc_coas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  coa_number text NOT NULL,
  product text,
  item_code text,
  lot text,
  mfg_date text,
  expiry_date text,
  qty text,
  source text,
  status text NOT NULL DEFAULT 'Draft',
  approved_by text,
  date text,
  tests jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS qc_coas_tenant_number_uq ON public.qc_coas (tenant_id, coa_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS qc_coas_tenant_item_idx ON public.qc_coas (tenant_id, item_code) WHERE deleted_at IS NULL;

ALTER TABLE public.qc_coas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qc_coas FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS qc_coas_tenant_isolation ON public.qc_coas;
CREATE POLICY qc_coas_tenant_isolation ON public.qc_coas
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.qc_coas TO erp_app;

-- 3. Inspection Plans
CREATE TABLE IF NOT EXISTS public.inspection_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  plan_number text NOT NULL,
  name text NOT NULL,
  type text NOT NULL DEFAULT 'In-Process',
  item text,
  rev text,
  status text NOT NULL DEFAULT 'Draft',
  effective_date text,
  last_used text,
  sampling text,
  params jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS inspection_plans_tenant_number_uq ON public.inspection_plans (tenant_id, plan_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS inspection_plans_tenant_item_idx ON public.inspection_plans (tenant_id, item) WHERE deleted_at IS NULL;

ALTER TABLE public.inspection_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inspection_plans FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inspection_plans_tenant_isolation ON public.inspection_plans;
CREATE POLICY inspection_plans_tenant_isolation ON public.inspection_plans
  FOR ALL
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inspection_plans TO erp_app;

-- migrate:down
DROP TABLE IF EXISTS public.inspection_plans;
DROP TABLE IF EXISTS public.qc_coas;
DROP TABLE IF EXISTS public.qc_capas;
