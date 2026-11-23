-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Tenant Isolation (RLS) for the Finance Reports Engine tables
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS (enterprise gap fix, Rule #14 step 3):
--
-- `20261104000000_finance_reports_engine.sql` created four tenant-scoped tables
-- (ar_invoices, finance_payments_receipts, finance_credit_debit_notes,
-- finance_reports) and granted `erp_app` SELECT/INSERT/UPDATE/DELETE on them —
-- but it NEVER enabled Row Level Security and NEVER created a tenant-isolation
-- policy. Every sibling finance table (gl_accounts, journal_entries,
-- journal_lines, ap_invoices — see 20261027000004_finance_double_entry.sql) DOES
-- have `ENABLE ROW LEVEL SECURITY` + a `*_tenant_isolation` policy.
--
-- Consequence: `erp_app` could read/write rows across ALL tenants on these four
-- tables, defeating the tenant-isolation guarantee the rest of the schema
-- enforces. This migration closes that gap by applying the EXACT same pattern
-- used by the sibling finance tables.
--
-- Idempotent: guarded with IF NOT EXISTS / DROP POLICY IF EXISTS so it is safe to
-- re-run and safe on a fresh DB where the tables were just created.

-- 1. AR Customer Invoices
ALTER TABLE ar_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE ar_invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ar_invoices_tenant_isolation ON ar_invoices;
CREATE POLICY ar_invoices_tenant_isolation ON ar_invoices
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON ar_invoices TO erp_app;

-- 2. Finance Payments & Receipts Ledger
ALTER TABLE finance_payments_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_payments_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS finance_payments_receipts_tenant_isolation ON finance_payments_receipts;
CREATE POLICY finance_payments_receipts_tenant_isolation ON finance_payments_receipts
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON finance_payments_receipts TO erp_app;

-- 3. Finance Credit & Debit Notes
ALTER TABLE finance_credit_debit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_credit_debit_notes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS finance_credit_debit_notes_tenant_isolation ON finance_credit_debit_notes;
CREATE POLICY finance_credit_debit_notes_tenant_isolation ON finance_credit_debit_notes
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON finance_credit_debit_notes TO erp_app;

-- 4. Financial Reports Catalog & Metadata
ALTER TABLE finance_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE finance_reports FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS finance_reports_tenant_isolation ON finance_reports;
CREATE POLICY finance_reports_tenant_isolation ON finance_reports
    FOR ALL
    USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON finance_reports TO erp_app;

-- migrate:down
DROP POLICY IF EXISTS finance_reports_tenant_isolation ON finance_reports;
ALTER TABLE finance_reports NO FORCE ROW LEVEL SECURITY;
ALTER TABLE finance_reports DISABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS finance_credit_debit_notes_tenant_isolation ON finance_credit_debit_notes;
ALTER TABLE finance_credit_debit_notes NO FORCE ROW LEVEL SECURITY;
ALTER TABLE finance_credit_debit_notes DISABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS finance_payments_receipts_tenant_isolation ON finance_payments_receipts;
ALTER TABLE finance_payments_receipts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE finance_payments_receipts DISABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ar_invoices_tenant_isolation ON ar_invoices;
ALTER TABLE ar_invoices NO FORCE ROW LEVEL SECURITY;
ALTER TABLE ar_invoices DISABLE ROW LEVEL SECURITY;
