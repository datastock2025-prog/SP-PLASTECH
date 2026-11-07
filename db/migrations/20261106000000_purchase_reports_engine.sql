-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Enterprise Purchase & Procurement Reports Engine Schema
-- Supporting 18 Purchase Orders, Inbound Logistics, Receipts, QC & Vendor Governance Reports
-- ----------------------------------------------------------------------------

-- 1. Purchase & Procurement Reports Catalog
CREATE TABLE IF NOT EXISTS purchase_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  report_code VARCHAR(32) NOT NULL,
  report_name VARCHAR(255) NOT NULL,
  category VARCHAR(32) NOT NULL, -- 'ORDERS', 'OUTSTANDING', 'REORDERS', 'RECEIPTS', 'QC', 'PERFORMANCE', 'MASTER'
  sub_category VARCHAR(64) NOT NULL,
  description TEXT,
  required_filters JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_formats JSONB NOT NULL DEFAULT '["PDF", "EXCEL", "CSV", "DOC"]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_reports_tenant_code ON purchase_reports(tenant_id, report_code);
CREATE INDEX IF NOT EXISTS idx_purchase_reports_cat ON purchase_reports(tenant_id, category);

-- 2. Performance indexes on procurement tables
CREATE INDEX IF NOT EXISTS idx_po_tenant_date ON purchase_orders(tenant_id, order_date);
CREATE INDEX IF NOT EXISTS idx_po_tenant_supplier ON purchase_orders(tenant_id, supplier_id);
CREATE INDEX IF NOT EXISTS idx_grn_tenant_date ON goods_receipt_notes(tenant_id, received_date);
CREATE INDEX IF NOT EXISTS idx_grn_tenant_supplier ON goods_receipt_notes(tenant_id, supplier_id);
CREATE INDEX IF NOT EXISTS idx_qc_tenant_date ON qc_inspections(tenant_id, created_at);

-- 3. Seed Default Tenant Purchase Reports Catalog
DO $$
DECLARE
  v_tenant_id UUID;
BEGIN
  SELECT id INTO v_tenant_id FROM tenants LIMIT 1;
  IF v_tenant_id IS NOT NULL THEN
    INSERT INTO purchase_reports (tenant_id, report_code, report_name, category, sub_category, description, required_filters)
    VALUES
      (v_tenant_id, 'RPMS1116B01T01', 'Cancelled PO List', 'ORDERS', 'Cancellations', 'Comprehensive audit list of cancelled purchase orders and line quantities with cancellation remarks', '["dateRange", "supplier", "itemClass"]'::jsonb),
      (v_tenant_id, 'RPTM0401T01', 'Customers Master Directory', 'MASTER', 'Cross-Reference', 'Customer master directory for tooling, subcontracting and buyback customer profiles', '["status", "state"]'::jsonb),
      (v_tenant_id, 'RAPM1101A01T01', 'Item Price List', 'MASTER', 'Rate Contracts', 'Authoritative purchase rate list and contract unit pricing per item as on date', '["currency", "asOnDate"]'::jsonb),
      (v_tenant_id, 'RPMS1102A01T01', 'Outstanding PO - By Date', 'OUTSTANDING', 'Date Breakdown', 'Purchase orders with outstanding balances grouped by PO date with aging days due', '["dateRange", "supplier", "itemClass"]'::jsonb),
      (v_tenant_id, 'RPMS1103A01T01', 'Outstanding PO - By Item', 'OUTSTANDING', 'Item Breakdown', 'Pending supplier orders grouped by material classification, stock code, and balance quantity', '["itemClass", "supplier"]'::jsonb),
      (v_tenant_id, 'RPMS1101A01T01', 'Outstanding PO - By Supplier', 'OUTSTANDING', 'Supplier Breakdown', 'Supplier-wise backlog summary of open purchase orders, processed quantities, and pending balances', '["supplier", "supplierClass"]'::jsonb),
      (v_tenant_id, 'RPMS1114A01T01', 'Outstanding Reorders - By Item', 'REORDERS', 'Item Reorders', 'Material reorder triggers comparing min/max safety stocks against on-hand and in-transit inventory', '["store", "itemClass"]'::jsonb),
      (v_tenant_id, 'RPMS1114A02T01', 'Outstanding Reorders - By Supplier', 'REORDERS', 'Supplier Sourcing', 'Supplier-specific replenishments required based on safety stock thresholds and active production demand', '["supplier", "store"]'::jsonb),
      (v_tenant_id, 'RPMS1107A01T01', 'PO List - By Date', 'ORDERS', 'Date Register', 'Chronological purchase order register detailing ordered, adjusted, processed, and balance quantities', '["dateRange", "supplier", "status"]'::jsonb),
      (v_tenant_id, 'RPMS1109B01T01', 'PO Pipeline Tracking - By Supplier', 'RECEIPTS', 'Inbound Logistics', 'End-to-end inbound pipeline tracking from PO issuance, dispatch invoice, transit, to GRN receipt', '["dateRange", "supplier"]'::jsonb),
      (v_tenant_id, 'RPMS1106A01T01', 'PO List - By Supplier', 'ORDERS', 'Supplier Register', 'Supplier-grouped purchase order ledger highlighting fulfillment status and balance quantities', '["dateRange", "supplier", "status"]'::jsonb),
      (v_tenant_id, 'RPMS1112D01T02', 'Purchase Receipts - By Date', 'RECEIPTS', 'GRN Register', 'Chronological goods receipt note (GRN) log with vehicle, supplier invoice, lot, and quantity inward', '["dateRange", "supplier"]'::jsonb),
      (v_tenant_id, 'RPMS1111D01T03', 'Purchase Receipts - By Supplier', 'RECEIPTS', 'GRN Valuation', 'Supplier-wise inward receipts register with line-item unit pricing and gross invoice valuation', '["dateRange", "supplier"]'::jsonb),
      (v_tenant_id, 'RPMS1144B01T02', 'QC Inward Inspection List', 'QC', 'Inspection Register', 'Inward material quality control register showing inspected, accepted, and rejected lots', '["dateRange", "supplier", "item"]'::jsonb),
      (v_tenant_id, 'RPMS1147B01T02', 'Rejection List - By Supplier', 'QC', 'Defect & Debit', 'Supplier-wise defective material rejections with root-cause defect notes for debit memo generation', '["dateRange", "supplier"]'::jsonb),
      (v_tenant_id, 'RPMS1115A02T01', 'Reorder Level List - By Item', 'REORDERS', 'Stock Policy', 'Item master inventory policy defining unit of measure, minimum safety stock, and maximum replenishment caps', '["store", "itemClass"]'::jsonb),
      (v_tenant_id, 'RPMS111001T01', 'Supplier Performance (SP-F/PUR/04)', 'PERFORMANCE', 'Vendor Scorecard', 'Vendor compliance scorecard calculating delivery on-time %, quantity adherence %, and overall rating', '["dateRange", "supplier"]'::jsonb),
      (v_tenant_id, 'RPTM0501T01', 'Suppliers Master Directory', 'MASTER', 'Supplier Directory', 'Complete vendor directory with GSTIN, contact person, payment terms, and class classification', '["supplierClass", "status"]'::jsonb)
    ON CONFLICT (tenant_id, report_code) DO NOTHING;
  END IF;
END $$;

-- migrate:down
DROP TABLE IF EXISTS purchase_reports CASCADE;

