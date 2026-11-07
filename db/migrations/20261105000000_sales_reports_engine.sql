-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Enterprise Sales & Dispatch Reports Engine Schema
-- Supporting 27 Orders, Schedules, Deliveries & Despatch Reports
-- ----------------------------------------------------------------------------

-- 1. Sales & Despatch Reports Catalog
CREATE TABLE IF NOT EXISTS sales_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  report_code VARCHAR(32) NOT NULL,
  report_name VARCHAR(255) NOT NULL,
  category VARCHAR(32) NOT NULL, -- 'ORDERS', 'SCHEDULES', 'DESPATCH', 'ANALYSIS', 'RETURNS'
  sub_category VARCHAR(64) NOT NULL,
  description TEXT,
  required_filters JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_formats JSONB NOT NULL DEFAULT '["PDF", "EXCEL", "CSV", "DOC"]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_reports_tenant_code ON sales_reports(tenant_id, report_code);

-- 2. Sales Returns & RMA Inspection Log
CREATE TABLE IF NOT EXISTS sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plant_id UUID REFERENCES plants(id) ON DELETE SET NULL,
  return_number VARCHAR(64) NOT NULL,
  return_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  customer_id VARCHAR(64) NOT NULL,
  customer_name VARCHAR(255) NOT NULL,
  customer_group VARCHAR(64) DEFAULT 'Automotive Tier-1',
  invoice_ref_number VARCHAR(64),
  reason_code VARCHAR(64) DEFAULT 'TRANSIT_DAMAGE',
  total_qty NUMERIC(14,2) NOT NULL DEFAULT 0,
  taxable_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  gst_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'INSPECTED',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_returns_tenant_num ON sales_returns(tenant_id, return_number);
CREATE INDEX IF NOT EXISTS idx_sales_returns_tenant_cust ON sales_returns(tenant_id, customer_id);

-- migrate:down
DROP TABLE IF EXISTS sales_returns CASCADE;
DROP TABLE IF EXISTS sales_reports CASCADE;

