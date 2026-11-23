-- migrate:up
-- Stock Transfer & Movement System domain tables (end-to-end live data)

-- 1. Stock Transfer header
CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  transfer_number text NOT NULL,
  transfer_type text NOT NULL DEFAULT 'INTRA_PLANT',
  status text NOT NULL DEFAULT 'DRAFT',
  from_plant_id text,
  from_plant_name text,
  from_store_id text,
  from_store_name text,
  to_plant_id text,
  to_plant_name text,
  to_store_id text,
  to_store_name text,
  vehicle_number text,
  eway_bill_number text,
  eway_bill_valid_until text,
  distance_km numeric(10, 2) DEFAULT 0,
  assessable_value numeric(14, 2) DEFAULT 0,
  tax_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  logistics jsonb,
  audit_trail jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS stock_transfers_tenant_number_uq ON public.stock_transfers (tenant_id, transfer_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_stock_transfers_tenant_status ON public.stock_transfers (tenant_id, status) WHERE deleted_at IS NULL;

ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_transfers_tenant_isolation ON public.stock_transfers;
CREATE POLICY stock_transfers_tenant_isolation ON public.stock_transfers
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_transfers TO erp_app;

-- 2. Stock Transfer lines
CREATE TABLE IF NOT EXISTS public.stock_transfer_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  transfer_id uuid REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
  item_code text NOT NULL,
  item_name text NOT NULL DEFAULT '',
  uom text NOT NULL DEFAULT 'KG',
  quantity numeric(14, 4) NOT NULL DEFAULT 0,
  batch_lot text,
  requisition_ref_number text,
  source_type text,
  unit_cost_inr numeric(12, 4) DEFAULT 0,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_stock_transfer_lines_tenant_transfer ON public.stock_transfer_lines (tenant_id, transfer_id) WHERE deleted_at IS NULL;

ALTER TABLE public.stock_transfer_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfer_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_transfer_lines_tenant_isolation ON public.stock_transfer_lines;
CREATE POLICY stock_transfer_lines_tenant_isolation ON public.stock_transfer_lines
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_transfer_lines TO erp_app;

-- 3. Returnable Delivery Challans
CREATE TABLE IF NOT EXISTS public.returnable_dcs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  dc_number text NOT NULL,
  transfer_id text,
  party_name text,
  item_code text NOT NULL DEFAULT '',
  item_name text NOT NULL DEFAULT '',
  issued_qty numeric(14, 4) NOT NULL DEFAULT 0,
  returned_qty numeric(14, 4) NOT NULL DEFAULT 0,
  pending_return_qty numeric(14, 4) NOT NULL DEFAULT 0,
  aging_status text DEFAULT 'Open',
  converted_to_tax_invoice boolean NOT NULL DEFAULT false,
  tax_invoice_number text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS returnable_dcs_tenant_number_uq ON public.returnable_dcs (tenant_id, dc_number) WHERE deleted_at IS NULL;

ALTER TABLE public.returnable_dcs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.returnable_dcs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS returnable_dcs_tenant_isolation ON public.returnable_dcs;
CREATE POLICY returnable_dcs_tenant_isolation ON public.returnable_dcs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.returnable_dcs TO erp_app;

-- 4. Asset / Mold Registry
CREATE TABLE IF NOT EXISTS public.asset_mold_registry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  asset_code text NOT NULL,
  asset_name text NOT NULL DEFAULT '',
  asset_type text NOT NULL DEFAULT 'MOLD',
  status text NOT NULL DEFAULT 'Available',
  current_plant_id text,
  current_plant_name text,
  current_store_id text,
  current_store_name text,
  cavity_count integer DEFAULT 0,
  tonnage numeric(10, 2) DEFAULT 0,
  last_transfer_date text,
  passport jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS asset_mold_registry_tenant_code_uq ON public.asset_mold_registry (tenant_id, asset_code) WHERE deleted_at IS NULL;

ALTER TABLE public.asset_mold_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_mold_registry FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS asset_mold_registry_tenant_isolation ON public.asset_mold_registry;
CREATE POLICY asset_mold_registry_tenant_isolation ON public.asset_mold_registry
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.asset_mold_registry TO erp_app;

-- 5. Transfer Shortage Notifications
CREATE TABLE IF NOT EXISTS public.transfer_shortage_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  transfer_number text NOT NULL DEFAULT '',
  date_reported text,
  item_code text NOT NULL DEFAULT '',
  item_name text NOT NULL DEFAULT '',
  dispatched_qty numeric(14, 4) NOT NULL DEFAULT 0,
  received_qty numeric(14, 4) NOT NULL DEFAULT 0,
  short_qty numeric(14, 4) NOT NULL DEFAULT 0,
  source_plant text,
  dest_plant text,
  reason text,
  status text NOT NULL DEFAULT 'Pending Decision',
  decision_notes text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

ALTER TABLE public.transfer_shortage_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_shortage_notifications FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS transfer_shortage_notifications_tenant_isolation ON public.transfer_shortage_notifications;
CREATE POLICY transfer_shortage_notifications_tenant_isolation ON public.transfer_shortage_notifications
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.transfer_shortage_notifications TO erp_app;

-- 6. Maintenance Work Orders (raised from asset transfers)
CREATE TABLE IF NOT EXISTS public.maintenance_work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  mwo_number text NOT NULL,
  asset_code text,
  asset_name text,
  issue_description text,
  priority text NOT NULL DEFAULT 'Medium',
  status text NOT NULL DEFAULT 'Open',
  raised_by text,
  target_date text,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS maintenance_work_orders_tenant_number_uq ON public.maintenance_work_orders (tenant_id, mwo_number) WHERE deleted_at IS NULL;

ALTER TABLE public.maintenance_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_work_orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS maintenance_work_orders_tenant_isolation ON public.maintenance_work_orders;
CREATE POLICY maintenance_work_orders_tenant_isolation ON public.maintenance_work_orders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.maintenance_work_orders TO erp_app;

-- 7. Production CMRs (day-wise master production schedules)
CREATE TABLE IF NOT EXISTS public.production_cmrs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  cmr_number text NOT NULL,
  schedule_date text NOT NULL,
  machine_id text,
  machine_bay text,
  finished_good_sku text NOT NULL DEFAULT '',
  finished_good_name text NOT NULL DEFAULT '',
  planned_qty numeric(14, 4) NOT NULL DEFAULT 0,
  uom text NOT NULL DEFAULT 'PCS',
  status text NOT NULL DEFAULT 'Scheduled',
  mixing_reference_number text,
  mixing_materials jsonb NOT NULL DEFAULT '[]'::jsonb,
  secondary_bom_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS production_cmrs_tenant_number_uq ON public.production_cmrs (tenant_id, cmr_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_production_cmrs_tenant_date ON public.production_cmrs (tenant_id, schedule_date) WHERE deleted_at IS NULL;

ALTER TABLE public.production_cmrs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_cmrs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS production_cmrs_tenant_isolation ON public.production_cmrs;
CREATE POLICY production_cmrs_tenant_isolation ON public.production_cmrs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.production_cmrs TO erp_app;

-- 8. Assembly Requisitions
CREATE TABLE IF NOT EXISTS public.assembly_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  req_number text NOT NULL,
  schedule_date text NOT NULL,
  assembly_line text,
  status text NOT NULL DEFAULT 'Pending',
  required_parts jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS assembly_requisitions_tenant_number_uq ON public.assembly_requisitions (tenant_id, req_number) WHERE deleted_at IS NULL;

ALTER TABLE public.assembly_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assembly_requisitions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS assembly_requisitions_tenant_isolation ON public.assembly_requisitions;
CREATE POLICY assembly_requisitions_tenant_isolation ON public.assembly_requisitions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assembly_requisitions TO erp_app;

-- 9. Deflash Requisitions
CREATE TABLE IF NOT EXISTS public.deflash_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  req_number text NOT NULL,
  schedule_date text NOT NULL,
  machine_id text,
  status text NOT NULL DEFAULT 'Pending',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS deflash_requisitions_tenant_number_uq ON public.deflash_requisitions (tenant_id, req_number) WHERE deleted_at IS NULL;

ALTER TABLE public.deflash_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deflash_requisitions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deflash_requisitions_tenant_isolation ON public.deflash_requisitions;
CREATE POLICY deflash_requisitions_tenant_isolation ON public.deflash_requisitions
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.deflash_requisitions TO erp_app;

-- 10. Production Store Returns
CREATE TABLE IF NOT EXISTS public.production_store_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
  plant_id uuid REFERENCES public.plants(id) ON DELETE RESTRICT,
  return_number text NOT NULL,
  mix_reference text,
  return_date text,
  reason text,
  returned_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'Received',
  version integer NOT NULL DEFAULT 1,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS production_store_returns_tenant_number_uq ON public.production_store_returns (tenant_id, return_number) WHERE deleted_at IS NULL;

ALTER TABLE public.production_store_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_store_returns FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS production_store_returns_tenant_isolation ON public.production_store_returns;
CREATE POLICY production_store_returns_tenant_isolation ON public.production_store_returns
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.production_store_returns TO erp_app;

-- migrate:down
DROP TABLE IF EXISTS public.production_store_returns;
DROP TABLE IF EXISTS public.deflash_requisitions;
DROP TABLE IF EXISTS public.assembly_requisitions;
DROP TABLE IF EXISTS public.production_cmrs;
DROP TABLE IF EXISTS public.maintenance_work_orders;
DROP TABLE IF EXISTS public.transfer_shortage_notifications;
DROP TABLE IF EXISTS public.asset_mold_registry;
DROP TABLE IF EXISTS public.returnable_dcs;
DROP TABLE IF EXISTS public.stock_transfer_lines;
DROP TABLE IF EXISTS public.stock_transfers;
