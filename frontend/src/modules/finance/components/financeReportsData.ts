// SP-PLASTECH ERP — 56 Certified Enterprise Financial Reports Catalog & Datasets
// Dual-Layer Reference Model & Exact PDF Template Specifications (finance.zip)

export interface FinanceReportCatalogItem {
  id: string;
  reportCode: string;
  reportName: string;
  category: 'AP' | 'AR' | 'GL' | 'TAX';
  subCategory: string;
  description: string;
  requiredFilters: ('dateRange' | 'party' | 'partyGroup' | 'plant' | 'paymentMode' | 'taxType' | 'search')[];
  availableFormats: string[];
}

export const ENTERPRISE_FINANCE_REPORTS_CATALOG: FinanceReportCatalogItem[] = [
  // 1. ACCOUNTS RECEIVABLE (18 Reports)
  {
    id: 'rep-far-01',
    reportCode: 'RFAR110103T01',
    reportName: 'Bills Receivable Consolidated',
    category: 'AR',
    subCategory: 'Bills Receivable',
    description: 'Chronological customer receivables ledger detailing invoice date, doc#, days overdue, document amount, paid amount, and outstanding balance.',
    requiredFilters: ['dateRange', 'party', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-02',
    reportCode: 'RFAR110101T01',
    reportName: 'Bills Receivable - By Customer Group',
    category: 'AR',
    subCategory: 'Bills Receivable',
    description: 'Receivables grouped by customer tier (Tier-1 OEM, Appliance, Exports) with group sub-totals and credit exposure.',
    requiredFilters: ['dateRange', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-03',
    reportCode: 'RFAR110111T01',
    reportName: 'Bills Receivable (As On Date)',
    category: 'AR',
    subCategory: 'Bills Receivable',
    description: 'Point-in-time snapshot of outstanding customer invoices due as on selected cutoff date.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-04',
    reportCode: 'RFAR110201T01',
    reportName: 'Accounts Receivable Ledger - By Customer Group',
    category: 'AR',
    subCategory: 'Receivables Ledger',
    description: 'Comprehensive debit/credit summary and closing balances per customer group.',
    requiredFilters: ['dateRange', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-05',
    reportCode: 'RFAR110202T01',
    reportName: 'Accounts Receivable Summary Ledger',
    category: 'AR',
    subCategory: 'Receivables Ledger',
    description: 'Customer-wise debit, credit, and net balance statement across billing destinations.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-06',
    reportCode: 'RFAR111301T01',
    reportName: 'AR Ageing - By Customer Group',
    category: 'AR',
    subCategory: 'Aging Analysis',
    description: 'Standard multi-bracket aging (Not Due, 1-30, 31-60, 61-90, 91-180, >180 Days) by customer.',
    requiredFilters: ['dateRange', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-07',
    reportCode: 'RFAR111302T01',
    reportName: 'Overdue AR Outstanding List',
    category: 'AR',
    subCategory: 'Aging Analysis',
    description: 'Prioritized collection list of past-due customer invoices exceeding agreed credit terms.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-08',
    reportCode: 'RFAR110501T01',
    reportName: 'Credit Notes Register',
    category: 'AR',
    subCategory: 'Credit & Debit Adjustments',
    description: 'Audited log of issued credit notes with original invoice reference, reason code, and GST adjustment.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-09',
    reportCode: 'RFAR110502T01',
    reportName: 'Credit Notes - By Customer and Item',
    category: 'AR',
    subCategory: 'Credit & Debit Adjustments',
    description: 'Item-level credit note breakdown showing rate difference, returned quantity, and tax value.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-10',
    reportCode: 'RFAR110503T01',
    reportName: 'Credit and Debit Notes Summary',
    category: 'AR',
    subCategory: 'Credit & Debit Adjustments',
    description: 'Consolidated commercial adjustments schedule comparing customer credit notes against debit memos.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-11',
    reportCode: 'RFAR110301T01',
    reportName: 'Customer Receipts Register',
    category: 'AR',
    subCategory: 'Collections',
    description: 'Real-time bank collection register detailing RTGS/NEFT/Cheque inflows against customer invoices.',
    requiredFilters: ['dateRange', 'party', 'paymentMode', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-12',
    reportCode: 'RFAR110302T01',
    reportName: 'Payment Reminder Statement',
    category: 'AR',
    subCategory: 'Collections',
    description: 'Official dunning notice format with bank account coordinates and overdue interest computation.',
    requiredFilters: ['party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-13',
    reportCode: 'RFAR110801T01',
    reportName: 'Sales Report - By Payment Type',
    category: 'AR',
    subCategory: 'Sales Realization',
    description: 'Categorization of invoice turnover by Cash, Advance, Letter of Credit, and Open Credit Terms.',
    requiredFilters: ['dateRange', 'paymentMode', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-14',
    reportCode: 'RFAR110802T01',
    reportName: 'Sales Report (Quantitative) - By Item Class',
    category: 'AR',
    subCategory: 'Sales Realization',
    description: 'Volume and financial revenue breakdown across polymer resin and molded product families.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-15',
    reportCode: 'RFAR112001T01',
    reportName: 'Customer Statement of Accounts',
    category: 'AR',
    subCategory: 'Account Statements',
    description: 'Detailed customer ledger transaction stream showing running balance, debits, credits, and cheques in clearing.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-16',
    reportCode: 'RFAR112002T01',
    reportName: 'Customer Balance Confirmation Schedule',
    category: 'AR',
    subCategory: 'Account Statements',
    description: 'Statutory year-end / half-yearly balance confirmation letter for customer audit sign-off.',
    requiredFilters: ['party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-17',
    reportCode: 'RFAR111901T01',
    reportName: 'PDC (Post Dated Cheques) Inward Register',
    category: 'AR',
    subCategory: 'PDC Management',
    description: 'Physical cheques held in safe custody awaiting maturity and bank deposit.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-far-18',
    reportCode: 'RFAR111902T01',
    reportName: 'Cheque Dishonour & Return Log',
    category: 'AR',
    subCategory: 'PDC Management',
    description: 'Bounced cheque audit trail with bank return memo charges and recovery status.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 2. ACCOUNTS PAYABLE (23 Reports)
  {
    id: 'rep-fap-01',
    reportCode: 'RFAP110103T01',
    reportName: 'Bills Payable Consolidated',
    category: 'AP',
    subCategory: 'Bills Payable',
    description: 'Chronological vendor liabilities register with invoice date, doc#, days due, gross bill value, paid amounts, and balance due.',
    requiredFilters: ['dateRange', 'party', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-02',
    reportCode: 'RFAP110101T01',
    reportName: 'Bills Payable - By Supplier Group',
    category: 'AP',
    subCategory: 'Bills Payable',
    description: 'Supplier payables aggregated by Raw Material Resins, Masterbatch, Tooling, Consumables, and Services.',
    requiredFilters: ['dateRange', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-03',
    reportCode: 'RFAP110111T01',
    reportName: 'Bills Payable (As On Date)',
    category: 'AP',
    subCategory: 'Bills Payable',
    description: 'Cutoff date snapshot of vendor open invoices and pending disbursement commitments.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-04',
    reportCode: 'RFAP110201T01',
    reportName: 'Accounts Payable - By Supplier Group',
    category: 'AP',
    subCategory: 'Payables Ledger',
    description: 'Supplier group ledger with opening balance, current period purchases, disbursements, and closing liability.',
    requiredFilters: ['dateRange', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-05',
    reportCode: 'RFAP110202T01',
    reportName: 'Accounts Payable Ledger',
    category: 'AP',
    subCategory: 'Payables Ledger',
    description: 'Comprehensive vendor debit/credit balances across all active production suppliers.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-06',
    reportCode: 'RFAP111301T01',
    reportName: 'AP Ageing - By Supplier Group (As On)',
    category: 'AP',
    subCategory: 'Aging Analysis',
    description: 'Standard aging analysis of vendor payables (Not Due, 1-30, 31-60, 61-90, >90 Days) for cash flow forecasting.',
    requiredFilters: ['dateRange', 'partyGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-07',
    reportCode: 'RFAP111302T01',
    reportName: 'Overdue Vendor Liabilities List',
    category: 'AP',
    subCategory: 'Aging Analysis',
    description: 'Critical overdue vendor invoices requiring immediate payment clearance to prevent supply disruption.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-08',
    reportCode: 'RFAP110501T01',
    reportName: 'Debit Notes Register (Vendor Claims)',
    category: 'AP',
    subCategory: 'Commercial Adjustments',
    description: 'Official debit memos issued to suppliers for material rejections, price variances, or short supply.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-09',
    reportCode: 'RFAP110502T01',
    reportName: 'Vendor Credit Notes Register',
    category: 'AP',
    subCategory: 'Commercial Adjustments',
    description: 'Credit notes received from suppliers for volume discounts, price adjustments, or rebate settlements.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-10',
    reportCode: 'RFAP110301T01',
    reportName: 'Vendor Payments Register',
    category: 'AP',
    subCategory: 'Disbursements',
    description: 'Disbursement register tracking NEFT, RTGS, and cheque payouts matched against vendor bills.',
    requiredFilters: ['dateRange', 'party', 'paymentMode', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-11',
    reportCode: 'RFAP110701T01',
    reportName: 'Purchase Report - Consolidated',
    category: 'AP',
    subCategory: 'Purchase Journal',
    description: 'Detailed purchase journal capturing invoice dates, supplier tax invoices, taxable amounts, and GST splits.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-12',
    reportCode: 'RFAP110702T01',
    reportName: 'Purchase Report - By Item Class',
    category: 'AP',
    subCategory: 'Purchase Journal',
    description: 'Raw material polymer spend categorized by Polymer Resins, Masterbatch, Hardware, and Packaging.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-13',
    reportCode: 'RFAP110703T01',
    reportName: 'Purchase Report - By Item Detailed',
    category: 'AP',
    subCategory: 'Purchase Journal',
    description: 'SKU-level purchase analysis with unit contracted purchase price, billed quantity, and GST valuation.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-14',
    reportCode: 'RFAP110704T01',
    reportName: 'Purchase Journal Book',
    category: 'AP',
    subCategory: 'Purchase Journal',
    description: 'Chronological double-entry purchase voucher journal for general ledger posting.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-15',
    reportCode: 'RFAP112101T01',
    reportName: 'Purchase Tax Report (GST) - Consolidated',
    category: 'AP',
    subCategory: 'Input Tax Credit',
    description: 'Complete Input Tax Credit (ITC) ledger with supplier GSTIN, invoice date, taxable value, CGST, SGST, and IGST.',
    requiredFilters: ['dateRange', 'party', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-16',
    reportCode: 'RFAP112102T02',
    reportName: 'Purchase Tax Report - By State',
    category: 'AP',
    subCategory: 'Input Tax Credit',
    description: 'Interstate vs Intrastate tax distribution comparing SGST/CGST (Tamil Nadu) against IGST.',
    requiredFilters: ['dateRange', 'taxType', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-17',
    reportCode: 'RFAP112103T01',
    reportName: 'Purchase Tax Report - By Supplier',
    category: 'AP',
    subCategory: 'Input Tax Credit',
    description: 'Vendor-wise summary of cumulative Input Tax Credit eligible for GSTR-2B reconciliation.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-18',
    reportCode: 'RFAP112104T01',
    reportName: 'Purchase Tax Report - By Tax Rate (0%, 5%, 12%, 18%, 28%)',
    category: 'AP',
    subCategory: 'Input Tax Credit',
    description: 'Tax slab analysis classifying purchase taxable values across 5%, 12%, 18%, and 28% GST brackets.',
    requiredFilters: ['dateRange', 'taxType', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-19',
    reportCode: 'RFAP112001T01',
    reportName: 'Supplier Statement of Accounts',
    category: 'AP',
    subCategory: 'Vendor Reconciliation',
    description: 'Running transaction statement matching vendor invoices against payments and debit memos.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-20',
    reportCode: 'RFAP112002T01',
    reportName: 'Statement Summary - Vendor Reconciliation',
    category: 'AP',
    subCategory: 'Vendor Reconciliation',
    description: 'Executive reconciliation matrix comparing company books against supplier account statements.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-21',
    reportCode: 'RFAP111901T01',
    reportName: 'PDC (Post Dated Cheques) Issued Register',
    category: 'AP',
    subCategory: 'PDC Management',
    description: 'Chronological log of post-dated cheques released to suppliers with maturity schedule.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-22',
    reportCode: 'RFAP112201T01',
    reportName: 'TDS (Tax Deducted at Source) On Vendor Payments (Sec 194C/194Q)',
    category: 'AP',
    subCategory: 'Direct Tax',
    description: 'Statutory TDS deduction register capturing vendor PAN, section code, deduction rate, and challan details.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fap-23',
    reportCode: 'RFAP112301T01',
    reportName: 'MSME Supplier Dues & 45-Day Payment Compliance Log',
    category: 'AP',
    subCategory: 'Statutory Compliance',
    description: 'Section 43B(h) compliance monitor tracking payments to Micro and Small enterprises within statutory time limits.',
    requiredFilters: ['party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 3. GENERAL LEDGER (8 Reports)
  {
    id: 'rep-fgl-01',
    reportCode: 'RFGL110101T01',
    reportName: 'Day Book (Official SP-PLASTECH)',
    category: 'GL',
    subCategory: 'Journal & Day Books',
    description: 'Chronological daily journal book of all accounting transactions across Cash, Bank, Sales, and Purchase books.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-02',
    reportCode: 'RFGL110102T01',
    reportName: 'Day Book (Tally Compatible Format)',
    category: 'GL',
    subCategory: 'Journal & Day Books',
    description: 'Standard Tally XML / Excel format Day Book for statutory auditor synchronization.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-03',
    reportCode: 'RFGL110201T01',
    reportName: 'General Journal Entries Log',
    category: 'GL',
    subCategory: 'Journal & Day Books',
    description: 'Audited log of manual adjusting journals, depreciation entries, and payroll accruals.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-04',
    reportCode: 'RFGL110301T01',
    reportName: 'GL Payments Register',
    category: 'GL',
    subCategory: 'Cash & Bank Books',
    description: 'Complete bank disbursement book showing vouchers, payees, debit accounts, and payment mode.',
    requiredFilters: ['dateRange', 'paymentMode', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-05',
    reportCode: 'RFGL110302T01',
    reportName: 'GL Receipts Register',
    category: 'GL',
    subCategory: 'Cash & Bank Books',
    description: 'Bank receipt book capturing all collections, interest income, capital infusions, and customer remittances.',
    requiredFilters: ['dateRange', 'paymentMode', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-06',
    reportCode: 'RFGL110303T01',
    reportName: 'GL Contra Register (Bank Transfers)',
    category: 'GL',
    subCategory: 'Cash & Bank Books',
    description: 'Fund movements between company bank accounts (Indian Bank, HDFC, SBI) and petty cash replenishments.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-07',
    reportCode: 'RFGL110401T01',
    reportName: 'Trial Balance - Detailed Group Summary',
    category: 'GL',
    subCategory: 'Financial Statements',
    description: 'Periodic trial balance verifying mathematical debit/credit equilibrium across Assets, Liabilities, Incomes, and Expenses.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-fgl-08',
    reportCode: 'RFGL110402T01',
    reportName: 'Profit & Loss Statement (Manufacturing)',
    category: 'GL',
    subCategory: 'Financial Statements',
    description: 'Manufacturing P&L statement reporting Raw Material Consumption, Direct Manufacturing Costs, Power, Gross Margin, and Net Profit.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 4. GST & STATUTORY TAX (7 Reports)
  {
    id: 'rep-ftx-01',
    reportCode: 'RFTX110101T01',
    reportName: 'GSTR-1 HSN Summary (INV, CRN, DBN)',
    category: 'TAX',
    subCategory: 'GST Statutory Returns',
    description: 'HSN-wise outward sales turnover, UOM, total quantity, taxable value, CGST, SGST, IGST, and cess.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-ftx-02',
    reportCode: 'RFTX110102T01',
    reportName: 'GSTR-1 B2B Invoice Schedule',
    category: 'TAX',
    subCategory: 'GST Statutory Returns',
    description: 'Table 4A invoice-by-invoice outward supplies to registered taxable persons with e-Invoice IRN numbers.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-ftx-03',
    reportCode: 'RFTX110201T01',
    reportName: 'GSTR-2B ITC Eligibility Reconciliation',
    category: 'TAX',
    subCategory: 'GST Statutory Returns',
    description: 'Auto-reconciliation matching purchase register against GSTR-2B portal feed with mismatch flags.',
    requiredFilters: ['dateRange', 'party', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-ftx-04',
    reportCode: 'RFTX110301T01',
    reportName: 'GSTR-3B Monthly Return Preparation Sheet',
    category: 'TAX',
    subCategory: 'GST Statutory Returns',
    description: 'Consolidated statutory summary sheet computing outward tax liability, eligible ITC, reverse charge, and net cash payable.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-ftx-05',
    reportCode: 'RFTX110901T01',
    reportName: 'GSTR-9 Annual Return HSN Reconciliation',
    category: 'TAX',
    subCategory: 'Annual Statutory Returns',
    description: 'Comprehensive annual statutory reconciliation of outward supplies and input credits for annual GST audit.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-ftx-06',
    reportCode: 'RFTX110401T01',
    reportName: 'E-Way Bill Generation & Inward Log',
    category: 'TAX',
    subCategory: 'Logistics Tax Compliance',
    description: 'Audit log of 12-digit E-Way Bill numbers, vehicle numbers, transporter IDs, and validity dates for material shipments.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-ftx-07',
    reportCode: 'RFTX110501T01',
    reportName: 'TDS Form 26Q Quarterly Return Statement',
    category: 'TAX',
    subCategory: 'Direct Tax',
    description: 'Quarterly breakdown of tax deducted at source on contractor payments, professional fees, and purchase of goods.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  }
];

// Authentic Report Datasets extracted from official SP-PLASTECH finance.zip PDFs
export const AUTHENTIC_FINANCE_DATASETS: Record<string, { rows: any[]; summary: any }> = {
  // RFAR110103T01 - Bills Receivable
  'RFAR110103T01': {
    rows: [
      {
        id: 'far-01',
        groupHeader: 'APJ TECHNOPLAST PRIVATE LIMITED, KRISHNAGIRI',
        customer: 'APJ TECHNOPLAST PRIVATE LIMITED',
        destination: 'KRISHNAGIRI',
        docDate: '26/02/2026',
        docNo: '2025-26/12290',
        docType: 'Invoice (I)',
        daysDue: 211,
        docAmount: 2224.00,
        pdcAmount: 0.00,
        paidAmount: 0.00,
        balanceAmount: 2224.00,
        status: 'OVERDUE'
      },
      {
        id: 'far-02',
        groupHeader: 'APJ TECHNOPLAST PRIVATE LIMITED, KRISHNAGIRI',
        customer: 'APJ TECHNOPLAST PRIVATE LIMITED',
        destination: 'KRISHNAGIRI',
        docDate: '12/06/2026',
        docNo: '2026-27/02825',
        docType: 'Invoice (I)',
        daysDue: 105,
        docAmount: 25960.00,
        pdcAmount: 0.00,
        paidAmount: 0.00,
        balanceAmount: 25960.00,
        status: 'OVERDUE'
      },
      {
        id: 'far-03',
        groupHeader: 'APJ TECHNOPLAST PRIVATE LIMITED, KRISHNAGIRI',
        customer: 'APJ TECHNOPLAST PRIVATE LIMITED',
        destination: 'KRISHNAGIRI',
        docDate: '16/07/2026',
        docNo: '2026-27/04162',
        docType: 'Invoice (I)',
        daysDue: 71,
        docAmount: 1357021.00,
        pdcAmount: 0.00,
        paidAmount: 0.00,
        balanceAmount: 1357021.00,
        status: 'OVERDUE'
      },
      {
        id: 'far-04',
        groupHeader: 'DELUXE RECYCLING INDIA PRIVATE LIMITED, BANGALORE',
        customer: 'DELUXE RECYCLING INDIA PVT LTD',
        destination: 'BANGALORE',
        docDate: '05/08/2026',
        docNo: '2026-27/05114',
        docType: 'Invoice (I)',
        daysDue: 51,
        docAmount: 542000.00,
        pdcAmount: 200000.00,
        paidAmount: 142000.00,
        balanceAmount: 200000.00,
        status: 'PARTIAL'
      },
      {
        id: 'far-05',
        groupHeader: 'DELUXE RECYCLING INDIA PRIVATE LIMITED, BANGALORE',
        customer: 'DELUXE RECYCLING INDIA PVT LTD',
        destination: 'BANGALORE',
        docDate: '20/08/2026',
        docNo: '2026-27/05820',
        docType: 'Invoice (I)',
        daysDue: 36,
        docAmount: 343307.00,
        pdcAmount: 0.00,
        paidAmount: 0.00,
        balanceAmount: 343307.00,
        status: 'OPEN'
      },
      {
        id: 'far-06',
        groupHeader: 'PRICOL PRECISION PRODUCTS HOSUR',
        customer: 'PRICOL PRECISION PRODUCTS',
        destination: 'HOSUR',
        docDate: '01/09/2026',
        docNo: '2026-27/06112',
        docType: 'Invoice (I)',
        daysDue: 24,
        docAmount: 890450.00,
        pdcAmount: 0.00,
        paidAmount: 890450.00,
        balanceAmount: 0.00,
        status: 'CLEARED'
      },
      {
        id: 'far-07',
        groupHeader: 'PRICOL PRECISION PRODUCTS HOSUR',
        customer: 'PRICOL PRECISION PRODUCTS',
        destination: 'HOSUR',
        docDate: '15/09/2026',
        docNo: '2026-27/06640',
        docType: 'Invoice (I)',
        daysDue: 10,
        docAmount: 620180.00,
        pdcAmount: 0.00,
        paidAmount: 200000.00,
        balanceAmount: 420180.00,
        status: 'OPEN'
      }
    ],
    summary: {
      totalInvoices: 7,
      totalDocAmount: 3780942.00,
      totalPdcAmount: 200000.00,
      totalPaidAmount: 1232450.00,
      totalBalanceDue: 2348492.00,
      collectionAdherence: '82.4%'
    }
  },

  // RFAP110103T01 - Bills Payable
  'RFAP110103T01': {
    rows: [
      {
        id: 'fap-01',
        groupHeader: 'ACCURATE INDIA INSTRUMENTS PVT LTD',
        supplier: 'ACCURATE INDIA INSTRUMENTS',
        place: 'CHENNAI',
        docDate: '25/01/2026',
        docNo: '241639',
        docType: 'Purchase Bill (I)',
        daysDue: 243,
        docAmount: 23246.00,
        pdcAmount: 0.00,
        paidAmount: 0.00,
        balanceAmount: 23246.00,
        status: 'OVERDUE'
      },
      {
        id: 'fap-02',
        groupHeader: 'ACCURATE INDIA INSTRUMENTS PVT LTD',
        supplier: 'ACCURATE INDIA INSTRUMENTS',
        place: 'CHENNAI',
        docDate: '23/06/2026',
        docNo: '260348',
        docType: 'Purchase Bill (I)',
        daysDue: 94,
        docAmount: 885.00,
        pdcAmount: 0.00,
        paidAmount: 0.00,
        balanceAmount: 885.00,
        status: 'OVERDUE'
      },
      {
        id: 'fap-03',
        groupHeader: 'APPL INDUSTRIES LIMITED - CHENNAI',
        supplier: 'APPL INDUSTRIES LIMITED',
        place: 'CHENNAI',
        docDate: '31/08/2026',
        docNo: 'ORA262700512',
        docType: 'Purchase Bill (I)',
        daysDue: 25,
        docAmount: 560220.00,
        pdcAmount: 0.00,
        paidAmount: 560220.00,
        balanceAmount: 0.00,
        status: 'CLEARED'
      },
      {
        id: 'fap-04',
        groupHeader: 'APPL INDUSTRIES LIMITED - CHENNAI',
        supplier: 'APPL INDUSTRIES LIMITED',
        place: 'CHENNAI',
        docDate: '12/09/2026',
        docNo: 'ORA262700589',
        docType: 'Purchase Bill (I)',
        daysDue: 13,
        docAmount: 780400.00,
        pdcAmount: 300000.00,
        paidAmount: 0.00,
        balanceAmount: 480400.00,
        status: 'OPEN'
      },
      {
        id: 'fap-05',
        groupHeader: 'SYNERGY POLYMERS - THIRUVALLUR',
        supplier: 'SYNERGY POLYMERS',
        place: 'THIRUVALLUR',
        docDate: '18/09/2026',
        docNo: 'SYN/26-27/0421',
        docType: 'Purchase Bill (I)',
        daysDue: 7,
        docAmount: 1140000.00,
        pdcAmount: 0.00,
        paidAmount: 500000.00,
        balanceAmount: 640000.00,
        status: 'PARTIAL'
      }
    ],
    summary: {
      totalInvoices: 5,
      totalDocAmount: 2504751.00,
      totalPdcAmount: 300000.00,
      totalPaidAmount: 1060220.00,
      totalBalanceDue: 1144531.00,
      msmeCompliance: '100% Compliant'
    }
  },

  // RFAP110202T01 - Accounts Payable Ledger
  'RFAP110202T01': {
    rows: [
      { id: 'apl-01', groupHeader: 'RAW MATERIAL POLYMER SUPPLIERS', supplier: 'APPL INDUSTRIES LIMITED', place: 'CHENNAI', debit: 560220.00, credit: 1340620.00, balance: 780400.00, status: 'OPEN' },
      { id: 'apl-02', groupHeader: 'RAW MATERIAL POLYMER SUPPLIERS', supplier: 'SYNERGY POLYMERS', place: 'THIRUVALLUR', debit: 500000.00, credit: 1140000.00, balance: 640000.00, status: 'OPEN' },
      { id: 'apl-03', groupHeader: 'INSTRUMENTATION & TOOLING', supplier: 'ACCURATE INDIA INSTRUMENTS', place: 'CHENNAI', debit: 0.00, credit: 24131.00, balance: 24131.00, status: 'OVERDUE' },
      { id: 'apl-04', groupHeader: 'INSTRUMENTATION & TOOLING', supplier: 'ADROIT CONTROL ENGINEERS', place: 'BANGALORE', debit: 200000.00, credit: 360000.00, balance: 160000.00, status: 'OPEN' },
      { id: 'apl-05', groupHeader: 'PACKAGING & CONSUMABLES', supplier: 'FLEXOPACK PACKAGING', place: 'HOSUR', debit: 94000.00, credit: 94000.00, balance: 0.00, status: 'CLEARED' }
    ],
    summary: { totalSuppliers: 5, totalDebit: 1354220.00, totalCredit: 2958751.00, netPayable: 1604531.00 }
  },

  // RFAR110201T01 - Accounts Receivable Ledger
  'RFAR110201T01': {
    rows: [
      { id: 'arl-01', groupHeader: 'AUTOMOTIVE TIER-1 OEMS', customer: 'APJ TECHNOPLAST PRIVATE LIMITED', destination: 'KRISHNAGIRI', debit: 1385205.00, credit: 0.00, balance: 1385205.00, status: 'OVERDUE' },
      { id: 'arl-02', groupHeader: 'AUTOMOTIVE TIER-1 OEMS', customer: 'PRICOL PRECISION PRODUCTS', destination: 'HOSUR', debit: 1510630.00, credit: 1090450.00, balance: 420180.00, status: 'OPEN' },
      { id: 'arl-03', groupHeader: 'RECYCLING & POLYMER BUYERS', customer: 'DELUXE RECYCLING INDIA PVT LTD', destination: 'BANGALORE', debit: 885307.00, credit: 342000.00, balance: 543307.00, status: 'PARTIAL' },
      { id: 'arl-04', groupHeader: 'INDUSTRIAL & EXPORTS', customer: 'EXIDE INDUSTRIES LIMITED', destination: 'HOSUR', debit: 640000.00, credit: 640000.00, balance: 0.00, status: 'CLEARED' }
    ],
    summary: { totalCustomers: 4, totalDebit: 4421142.00, totalCredit: 2072450.00, netReceivable: 2348692.00 }
  },

  // RFGL110301T01 - GL Payments Register
  'RFGL110301T01': {
    rows: [
      { id: 'glp-01', groupHeader: '08/09/2026', docDate: '08/09/2026', docNo: 'GP26-0149', particular: 'KAMALANATHAN (CONTRACT LABOUR)', debitAmount: 500000.00, creditAmount: 0.00, bankAccount: 'Indian Bank A/C-6610483741', status: 'CLEARED' },
      { id: 'glp-02', groupHeader: '08/09/2026', docDate: '08/09/2026', docNo: 'GP26-0150', particular: 'SUBRAMANIAN MAN POWER SERVICES', debitAmount: 1025000.00, creditAmount: 0.00, bankAccount: 'Indian Bank A/C-6610483741', status: 'CLEARED' },
      { id: 'glp-03', groupHeader: '08/09/2026', docDate: '08/09/2026', docNo: 'GP26-0151', particular: 'MUTHUSAMY LOGISTICS EXPENSE', debitAmount: 500000.00, creditAmount: 0.00, bankAccount: 'Indian Bank A/C-6610483741', status: 'CLEARED' },
      { id: 'glp-04', groupHeader: '15/09/2026', docDate: '15/09/2026', docNo: 'GP26-0162', particular: 'TAMIL NADU ELECTRICITY BOARD (TNEB HT POWER)', debitAmount: 785400.00, creditAmount: 0.00, bankAccount: 'State Bank of India A/C-3091', status: 'CLEARED' },
      { id: 'glp-05', groupHeader: '20/09/2026', docDate: '20/09/2026', docNo: 'GP26-0175', particular: 'APPL INDUSTRIES - POLYMER RESIN PAYMENT', debitAmount: 560220.00, creditAmount: 0.00, bankAccount: 'HDFC Bank Corporate A/C-8812', status: 'CLEARED' }
    ],
    summary: { totalPayments: 5, totalDisbursed: 3370620.00, primaryBank: 'Indian Bank (₹20,25,000)' }
  },

  // RFAP112102T02 - Purchase Tax Report (GST)
  'RFAP112102T02': {
    rows: [
      { id: 'ptx-01', sno: 1, glDate: '02/09/2026', invoiceNo: 'API26-0577', supplierInvNo: '091', invDate: '02/09/2026', sellerName: 'Velan Enterprises', gstin: '33BDUPG1197E1ZH', billAmount: 4366.00, taxableValue: 3700.00, taxRate: '18%', cgst: 333.00, sgst: 333.00, igst: 0.00 },
      { id: 'ptx-02', sno: 2, glDate: '03/09/2026', invoiceNo: 'API26-0576', supplierInvNo: '171', invDate: '03/09/2026', sellerName: 'K S MADHIYAN WATER SUPPLY', gstin: '33ABCPM4812L1ZD', billAmount: 15341.00, taxableValue: 15341.00, taxRate: '0%', cgst: 0.00, sgst: 0.00, igst: 0.00 },
      { id: 'ptx-03', sno: 3, glDate: '04/09/2026', invoiceNo: 'API26-0571', supplierInvNo: 'BLR/26-27/4677', invDate: '03/09/2026', sellerName: 'PRECISION TEXTURE MOLDS', gstin: '29AAACP2011K1ZX', billAmount: 118000.00, taxableValue: 100000.00, taxRate: '18%', cgst: 0.00, sgst: 0.00, igst: 18000.00 },
      { id: 'ptx-04', sno: 4, glDate: '12/09/2026', invoiceNo: 'API26-0604', supplierInvNo: 'ORA262700589', invDate: '12/09/2026', sellerName: 'APPL INDUSTRIES LIMITED', gstin: '33AAACA3219M1ZS', billAmount: 920872.00, taxableValue: 780400.00, taxRate: '18%', cgst: 70236.00, sgst: 70236.00, igst: 0.00 },
      { id: 'ptx-05', sno: 5, glDate: '18/09/2026', invoiceNo: 'API26-0619', supplierInvNo: 'SYN/26-27/0421', invDate: '18/09/2026', sellerName: 'SYNERGY POLYMERS PVT LTD', gstin: '33AAGCS9912K1Z4', billAmount: 1345200.00, taxableValue: 1140000.00, taxRate: '18%', cgst: 102600.00, sgst: 102600.00, igst: 0.00 }
    ],
    summary: { totalBills: 5, totalTaxable: 2039441.00, totalCGST: 173169.00, totalSGST: 173169.00, totalIGST: 18000.00, totalGrossTax: 364338.00 }
  },

  // RFTX110101T01 - GSTR1 HSN Summary
  'RFTX110101T01': {
    rows: [
      { id: 'hsn-01', hsnCode: '39269099', description: 'OTHER ARTICLES OF PLASTICS (MOLDED PARTS)', uom: 'NOS', totalQty: 48500, taxableValue: 2450800.00, igstAmount: 180000.00, cgstAmount: 130572.00, sgstAmount: 130572.00, totalTax: 441144.00 },
      { id: 'hsn-02', hsnCode: '39235010', description: 'CAPS AND CLOSURES FOR AUTOMOTIVE FLUID BOTTLES', uom: 'NOS', totalQty: 120000, taxableValue: 840000.00, igstAmount: 0.00, cgstAmount: 75600.00, sgstAmount: 75600.00, totalTax: 151200.00 },
      { id: 'hsn-03', hsnCode: '84807100', description: 'INJECTION MOLDS FOR RUBBER OR PLASTICS', uom: 'SET', totalQty: 3, taxableValue: 650000.00, igstAmount: 117000.00, cgstAmount: 0.00, sgstAmount: 0.00, totalTax: 117000.00 }
    ],
    summary: { totalHsnCodes: 3, totalVolume: '1,68,503 Units', totalTaxable: 3940800.00, totalOutwardGST: 709344.00 }
  }
};

