-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Enterprise Financial Reports & AR/AP Ledger Schema
-- Supporting 56 Statutory & Management Financial Reports
-- ----------------------------------------------------------------------------

-- 1. AR Customer Invoices (Sales Invoices & Receivables)
CREATE TABLE IF NOT EXISTS ar_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plant_id UUID REFERENCES plants(id) ON DELETE SET NULL,
  invoice_number VARCHAR(64) NOT NULL,
  customer_id VARCHAR(64) NOT NULL,
  customer_name VARCHAR(255) NOT NULL,
  customer_group VARCHAR(64) DEFAULT 'Automotive Tier-1',
  customer_gstin VARCHAR(32),
  pos_state VARCHAR(64) DEFAULT 'Tamil Nadu',
  so_id VARCHAR(64),
  dispatch_id VARCHAR(64),
  invoice_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  due_date TIMESTAMPTZ,
  payment_terms VARCHAR(64) DEFAULT 'Net 30 Days',
  payment_type VARCHAR(32) DEFAULT 'CREDIT',
  subtotal_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  cgst_amount NUMERIC(12,2) DEFAULT 0,
  sgst_amount NUMERIC(12,2) DEFAULT 0,
  igst_amount NUMERIC(12,2) DEFAULT 0,
  total_tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  pdc_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  balance_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'POSTED',
  irn VARCHAR(128),
  qr_code TEXT,
  lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by VARCHAR(128),
  updated_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ar_invoices_tenant_num ON ar_invoices(tenant_id, invoice_number) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ar_invoices_tenant_customer ON ar_invoices(tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_ar_invoices_tenant_date ON ar_invoices(tenant_id, invoice_date);

-- 2. Finance Payments & Receipts Ledger (Cash/Bank/RTGS/Cheque/Contra)
CREATE TABLE IF NOT EXISTS finance_payments_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plant_id UUID REFERENCES plants(id) ON DELETE SET NULL,
  doc_number VARCHAR(64) NOT NULL,
  doc_type VARCHAR(16) NOT NULL, -- 'PAYMENT', 'RECEIPT', 'CONTRA'
  party_type VARCHAR(16) NOT NULL, -- 'SUPPLIER', 'CUSTOMER', 'BANK'
  party_id VARCHAR(64) NOT NULL,
  party_name VARCHAR(255) NOT NULL,
  party_group VARCHAR(64),
  bank_account VARCHAR(128),
  doc_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  charges NUMERIC(10,2) DEFAULT 0,
  tds_amount NUMERIC(10,2) DEFAULT 0,
  payment_mode VARCHAR(32) NOT NULL DEFAULT 'NEFT',
  ref_number VARCHAR(128),
  status VARCHAR(32) NOT NULL DEFAULT 'CLEARED',
  notes TEXT,
  allocations JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by VARCHAR(128),
  updated_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_finance_pmt_party ON finance_payments_receipts(tenant_id, party_id);
CREATE INDEX IF NOT EXISTS idx_finance_pmt_date ON finance_payments_receipts(tenant_id, doc_date);

-- 3. Finance Credit & Debit Notes (GST Compliant)
CREATE TABLE IF NOT EXISTS finance_credit_debit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plant_id UUID REFERENCES plants(id) ON DELETE SET NULL,
  note_number VARCHAR(64) NOT NULL,
  note_type VARCHAR(16) NOT NULL, -- 'CREDIT_NOTE', 'DEBIT_NOTE'
  party_type VARCHAR(16) NOT NULL, -- 'CUSTOMER', 'SUPPLIER'
  party_id VARCHAR(64) NOT NULL,
  party_name VARCHAR(255) NOT NULL,
  party_group VARCHAR(64),
  invoice_ref_number VARCHAR(64),
  note_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason_code VARCHAR(64),
  taxable_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  cgst_amount NUMERIC(12,2) DEFAULT 0,
  sgst_amount NUMERIC(12,2) DEFAULT 0,
  igst_amount NUMERIC(12,2) DEFAULT 0,
  total_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_by VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_finance_cdn_party ON finance_credit_debit_notes(tenant_id, party_id);

-- 4. Financial Reports Catalog & Metadata
CREATE TABLE IF NOT EXISTS finance_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  report_code VARCHAR(32) NOT NULL,
  report_name VARCHAR(255) NOT NULL,
  category VARCHAR(16) NOT NULL, -- 'AP', 'AR', 'GL', 'TAX', 'STATUTORY'
  sub_category VARCHAR(64) NOT NULL,
  description TEXT,
  required_filters JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_formats JSONB NOT NULL DEFAULT '["PDF", "EXCEL", "CSV", "DOC"]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_reports_tenant_code ON finance_reports(tenant_id, report_code);

-- migrate:down
DROP TABLE IF EXISTS finance_reports CASCADE;
DROP TABLE IF EXISTS finance_credit_debit_notes CASCADE;
DROP TABLE IF EXISTS finance_payments_receipts CASCADE;
DROP TABLE IF EXISTS ar_invoices CASCADE;

