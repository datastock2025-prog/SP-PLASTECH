-- migrate:up
-- CRM domain (leads, opportunities, contacts, activities).
-- Replaces the empty `crmRoutes` stub so the CRM screens read real DB rows
-- instead of returning [] (Rule #14: SSOT is the real API/DB).

-- 1. Leads
CREATE TABLE IF NOT EXISTS public.crm_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  lead_number text NOT NULL,
  lead_name text NOT NULL,
  company_name text,
  contact_person text,
  designation text,
  email text,
  phone text,
  city text,
  state text,
  country text DEFAULT 'India',
  source text DEFAULT 'Website Inquiry',
  status text NOT NULL DEFAULT 'New',
  priority text DEFAULT 'Medium',
  assigned_salesperson text,
  expected_value numeric(14, 2) NOT NULL DEFAULT 0,
  expected_quantity numeric(14, 2) NOT NULL DEFAULT 0,
  lead_score integer NOT NULL DEFAULT 0,
  industry text,
  notes text,
  next_follow_up_date text,
  requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_leads_tenant_number_uq ON public.crm_leads (tenant_id, lead_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_leads_tenant_status ON public.crm_leads (tenant_id, status) WHERE deleted_at IS NULL;

ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_leads FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_leads_tenant_isolation ON public.crm_leads;
CREATE POLICY crm_leads_tenant_isolation ON public.crm_leads
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_leads TO erp_app;

-- 2. Opportunities
CREATE TABLE IF NOT EXISTS public.crm_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  opportunity_number text NOT NULL,
  opportunity_name text NOT NULL,
  account_id text,
  account_name text,
  contact_person text,
  stage text NOT NULL DEFAULT 'Qualification',
  probability integer NOT NULL DEFAULT 0,
  expected_value numeric(14, 2) NOT NULL DEFAULT 0,
  expected_close_date text,
  owner text,
  source text,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_opportunities_tenant_number_uq ON public.crm_opportunities (tenant_id, opportunity_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_crm_opportunities_tenant_stage ON public.crm_opportunities (tenant_id, stage) WHERE deleted_at IS NULL;

ALTER TABLE public.crm_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_opportunities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_opportunities_tenant_isolation ON public.crm_opportunities;
CREATE POLICY crm_opportunities_tenant_isolation ON public.crm_opportunities
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_opportunities TO erp_app;

-- 3. Contacts
CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  account_id text,
  account_name text,
  full_name text NOT NULL,
  designation text,
  email text,
  phone text,
  city text,
  is_primary boolean NOT NULL DEFAULT false,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_tenant_account ON public.crm_contacts (tenant_id, account_id) WHERE deleted_at IS NULL;

ALTER TABLE public.crm_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_contacts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_contacts_tenant_isolation ON public.crm_contacts;
CREATE POLICY crm_contacts_tenant_isolation ON public.crm_contacts
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_contacts TO erp_app;

-- 4. Activities
CREATE TABLE IF NOT EXISTS public.crm_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  activity_type text NOT NULL DEFAULT 'Call',
  subject text NOT NULL,
  related_to text,
  related_id text,
  due_date text,
  status text NOT NULL DEFAULT 'Planned',
  owner text,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_crm_activities_tenant_status ON public.crm_activities (tenant_id, status) WHERE deleted_at IS NULL;

ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS crm_activities_tenant_isolation ON public.crm_activities;
CREATE POLICY crm_activities_tenant_isolation ON public.crm_activities
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_activities TO erp_app;

-- migrate:down
DROP TABLE IF EXISTS public.crm_activities;
DROP TABLE IF EXISTS public.crm_contacts;
DROP TABLE IF EXISTS public.crm_opportunities;
DROP TABLE IF EXISTS public.crm_leads;
