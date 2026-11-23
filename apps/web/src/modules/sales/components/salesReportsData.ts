// SP-PLASTECH ERP — 27 Certified Enterprise Sales & Despatch Reports Catalog & Datasets
// Dual-Layer Reference Model & Exact PDF Template Specifications

export interface SalesReportCatalogItem {
  id: string;
  reportCode: string;
  reportName: string;
  category: 'ORDERS' | 'SCHEDULES' | 'DESPATCH' | 'ANALYSIS' | 'RETURNS';
  subCategory: string;
  description: string;
  requiredFilters: ('dateRange' | 'customer' | 'customerGroup' | 'plant' | 'status' | 'item' | 'search')[];
  availableFormats: string[];
}

export const ENTERPRISE_SALES_REPORTS_CATALOG: SalesReportCatalogItem[] = [
  // 1. SALES ORDERS & BACKLOG (8 Reports)
  {
    id: 'rep-so-01',
    reportCode: 'RSDM1101A01T01',
    reportName: 'Outstanding Orders - By Customer Detailed',
    category: 'ORDERS',
    subCategory: 'Order Backlog & Aging',
    description: 'Line-by-line unfulfilled customer sales orders showing PO date, SO#, part number, description, ordered quantity, delivered, and pending balance.',
    requiredFilters: ['dateRange', 'customer', 'customerGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-02',
    reportCode: 'RSDM1101A02T01',
    reportName: 'Outstanding Orders Summary - By Customer',
    category: 'ORDERS',
    subCategory: 'Order Backlog & Aging',
    description: 'Executive customer backlog summary showing total active purchase orders, order quantities, and pending contract value.',
    requiredFilters: ['dateRange', 'customerGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-03',
    reportCode: 'RSDM1101B01T01',
    reportName: 'Sales Orders Register (By Order Date)',
    category: 'ORDERS',
    subCategory: 'Order Registers',
    description: 'Chronological sales orders log with customer PO references, line item unit prices, and GST delivery terms.',
    requiredFilters: ['dateRange', 'customer', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-04',
    reportCode: 'RSDM1101B02T01',
    reportName: 'Sales Orders Register - By Item SKU',
    category: 'ORDERS',
    subCategory: 'Order Registers',
    description: 'Order commitments aggregated by molded component SKU, color code, and customer drawing revision.',
    requiredFilters: ['dateRange', 'item', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-05',
    reportCode: 'RSDM1103A01T01',
    reportName: 'Pending Orders Beyond Delivery Commitment',
    category: 'ORDERS',
    subCategory: 'Order Exceptions & OTIF',
    description: 'Overdue sales order backlog with days delayed past customer promised delivery date.',
    requiredFilters: ['customer', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-06',
    reportCode: 'RSDM1104A01T01',
    reportName: 'Cancelled Sales Orders Log',
    category: 'ORDERS',
    subCategory: 'Order Exceptions & OTIF',
    description: 'Audited log of customer order amendments, line cancellations, and commercial penalty records.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-07',
    reportCode: 'RSDM1105A01T01',
    reportName: 'Open Quotations vs Sales Conversion Matrix',
    category: 'ORDERS',
    subCategory: 'Pre-Sales & Quotes',
    description: 'Commercial quotes submitted to automotive OEMs comparing win rate, lost bids, and conversion cycle days.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-so-08',
    reportCode: 'RSDM1106A01T01',
    reportName: 'Customer Rate Contract & Price Variation Sheet',
    category: 'ORDERS',
    subCategory: 'Contract Pricing',
    description: 'Active contracted unit prices with resin raw material price indexing (Platts / ICIS PP formula).',
    requiredFilters: ['customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 2. CUSTOMER SCHEDULES (5 Reports)
  {
    id: 'rep-sc-01',
    reportCode: 'RSDM1102A01T01',
    reportName: 'Monthly Customer Delivery Schedules vs Dispatches',
    category: 'SCHEDULES',
    subCategory: 'OEM EDI Schedules',
    description: 'Automotive OEM monthly schedules (EDI/Portal) compared against production dispatches and balance due.',
    requiredFilters: ['dateRange', 'customer', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-sc-02',
    reportCode: 'RSDM1102A02T01',
    reportName: 'Daily Dispatch Schedule Planner',
    category: 'SCHEDULES',
    subCategory: 'Daily Despatch Planning',
    description: 'Day-wise delivery commitments mapped to manufacturing line availability and vehicle logistics.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-sc-03',
    reportCode: 'RSDM1102B01T01',
    reportName: 'Customer Schedule Adherence & OTIF Scorecard',
    category: 'SCHEDULES',
    subCategory: 'Fulfillment Metrics',
    description: 'On-Time In-Full (OTIF) fulfillment rating per customer evaluating schedule variance and line stoppages.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-sc-04',
    reportCode: 'RSDM1102C01T01',
    reportName: 'Cumulative Scheduled vs Actual Production',
    category: 'SCHEDULES',
    subCategory: 'MRP & Demand Pull',
    description: 'JIT manufacturing demand pull comparing mold cycle capacity against OEM delivery pull.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-sc-05',
    reportCode: 'RSDM1102D01T01',
    reportName: 'Customer Forecast Accuracy & Variance Analysis',
    category: 'SCHEDULES',
    subCategory: 'Demand Forecasting',
    description: 'Quarterly rolling forecasts vs confirmed purchase orders highlighting bullwhip effect variances.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 3. DESPATCH & INVOICING (7 Reports)
  {
    id: 'rep-dp-01',
    reportCode: 'RSDM122101T01',
    reportName: 'Delivery Challan & Dispatch Register',
    category: 'DESPATCH',
    subCategory: 'Challan & Gate Passes',
    description: 'Chronological Delivery Challan (DC) register with vehicle registration, transporter, and carton counts.',
    requiredFilters: ['dateRange', 'customer', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-dp-02',
    reportCode: 'RSDM121801T01',
    reportName: 'Sales Invoices Register (GST Tax Invoices)',
    category: 'DESPATCH',
    subCategory: 'Commercial Invoicing',
    description: 'Statutory sales invoice book detailing IRN, e-Way bill number, taxable value, CGST, SGST, IGST, and gross value.',
    requiredFilters: ['dateRange', 'customer', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-dp-03',
    reportCode: 'RSDM122501T01',
    reportName: 'Transporter Freight & Vehicle Movement Log',
    category: 'DESPATCH',
    subCategory: 'Outbound Logistics',
    description: 'Outbound logistics log tracking truck freight costs, transit times, LR numbers, and delivery receipts.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-dp-04',
    reportCode: 'RSDM121901T01',
    reportName: 'E-Way Bill Outward Consignment Register',
    category: 'DESPATCH',
    subCategory: 'Statutory Compliance',
    description: 'E-Way bill status register with expiry dates, distance Km, and pin-to-pin transit tracking.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-dp-05',
    reportCode: 'RSDM122001T01',
    reportName: 'Export Shipping & Foreign Invoices Register',
    category: 'DESPATCH',
    subCategory: 'Export Logistics',
    description: 'Overseas sales shipments with port of loading, shipping bill numbers, currency exchange rates, and Letter of Credit terms.',
    requiredFilters: ['dateRange', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-dp-06',
    reportCode: 'RSDM122201T01',
    reportName: 'Finished Goods Dispatch Staging Log',
    category: 'DESPATCH',
    subCategory: 'Warehouse Staging',
    description: 'Molded goods packed in cartons at staging bays awaiting truck loading and gate security inspection.',
    requiredFilters: ['plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-dp-07',
    reportCode: 'RSDM122301T01',
    reportName: 'Customer Proof of Delivery (POD) Tracking Register',
    category: 'DESPATCH',
    subCategory: 'Outbound Logistics',
    description: 'Status of physical and digital customer acknowledgments required for revenue recognition.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 4. RETURNS & REWORK (4 Reports)
  {
    id: 'rep-rt-01',
    reportCode: 'RSDM121701T01',
    reportName: 'Sales Return & Customer RMA Inspection Log',
    category: 'RETURNS',
    subCategory: 'Customer Non-Conformance',
    description: 'Returned shipments with customer complaint reference, quality failure analysis, and scrap/regrind routing.',
    requiredFilters: ['dateRange', 'customer', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-rt-02',
    reportCode: 'RSDM121702T01',
    reportName: 'Customer Rejection Debit Note Verification',
    category: 'RETURNS',
    subCategory: 'Commercial Reconciliation',
    description: 'Commercial reconciliation of customer debit notes issued for defective molded parts against internal quality sign-off.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-rt-03',
    reportCode: 'RSDM121703T01',
    reportName: 'Scrap & Regrind Recovery from Returned Goods',
    category: 'RETURNS',
    subCategory: 'Recycling & Regrind',
    description: 'Material balance tracking kilograms of returned moldings re-granulated into in-house regrind stock.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-rt-04',
    reportCode: 'RSDM121704T01',
    reportName: 'Warranty & Replacement Shipment Register',
    category: 'RETURNS',
    subCategory: 'Customer Service',
    description: 'Zero-value FOC replacement shipments delivered to customers against approved RMA authorizations.',
    requiredFilters: ['dateRange', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 5. SALES ANALYTICS (3 Reports)
  {
    id: 'rep-an-01',
    reportCode: 'RSDM121101T01',
    reportName: 'Master Sales Register & Realization',
    category: 'ANALYSIS',
    subCategory: 'Executive Analytics',
    description: 'Executive sales performance dashboard analyzing booked orders, billed revenues, payment collections, and outstanding balance.',
    requiredFilters: ['dateRange', 'customerGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-an-02',
    reportCode: 'RSDM121102T01',
    reportName: 'Sales Realization - By Customer Group',
    category: 'ANALYSIS',
    subCategory: 'Executive Analytics',
    description: 'Revenue realization percentage across Tier-1 Automotive OEMs, Appliance manufacturers, and Consumer packaging clients.',
    requiredFilters: ['dateRange', 'customerGroup', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-an-03',
    reportCode: 'RSDM1212AM02T01',
    reportName: 'Sales Register - By Item Granular',
    category: 'ANALYSIS',
    subCategory: 'Product Profitability',
    description: 'Detailed SKU-level sales margins, polymer raw material costs, machine cycle times, and contribution margin per kg.',
    requiredFilters: ['dateRange', 'plant', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  }
];

// Rule #14 (Single Source of Truth): the fabricated AUTHENTIC_SALES_DATASETS seed
// records were removed. Report rows are sourced live from the sales reports API
// (`/api/v1/sales/reports/execute`); the empty map preserves the export contract.
export const AUTHENTIC_SALES_DATASETS: Record<string, { rows: any[]; summary: any }> = {};

