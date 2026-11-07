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

// Authentic Report Datasets for Sales & Despatch Engine
export const AUTHENTIC_SALES_DATASETS: Record<string, { rows: any[]; summary: any }> = {
  // RSDM1101A01T01 - Outstanding Orders - By Customer Detailed
  'RSDM1101A01T01': {
    rows: [
      {
        id: 'so-row-01',
        groupHeader: 'PRICOL PRECISION PRODUCTS HOSUR',
        customer: 'PRICOL PRECISION PRODUCTS',
        poDate: '01/09/2026',
        soNumber: 'SO26-0842',
        customerPo: 'PPP/PO/26-0412',
        itemCode: 'ASSET-085',
        description: 'K2K COVER - ENGRAVING MOLDING RH',
        uom: 'NOS',
        orderedQty: 25000,
        dispatchedQty: 18000,
        balanceQty: 7000,
        unitRate: 42.50,
        pendingValue: 297500.00,
        deliveryDueDate: '25/09/2026',
        status: 'PARTIAL'
      },
      {
        id: 'so-row-02',
        groupHeader: 'PRICOL PRECISION PRODUCTS HOSUR',
        customer: 'PRICOL PRECISION PRODUCTS',
        poDate: '05/09/2026',
        soNumber: 'SO26-0855',
        customerPo: 'PPP/PO/26-0430',
        itemCode: 'ASSET-086',
        description: 'K2K HOUSING - FLUID LEVEL SENSOR',
        uom: 'NOS',
        orderedQty: 12000,
        dispatchedQty: 4000,
        balanceQty: 8000,
        unitRate: 68.00,
        pendingValue: 544000.00,
        deliveryDueDate: '30/09/2026',
        status: 'OPEN'
      },
      {
        id: 'so-row-03',
        groupHeader: 'APJ TECHNOPLAST PRIVATE LIMITED, KRISHNAGIRI',
        customer: 'APJ TECHNOPLAST PRIVATE LIMITED',
        poDate: '10/08/2026',
        soNumber: 'SO26-0790',
        customerPo: 'APJ/2026/881',
        itemCode: 'G-HC1020-UV-BLK',
        description: 'AUTOMOTIVE HVAC FLAP VENT HOUSING',
        uom: 'NOS',
        orderedQty: 50000,
        dispatchedQty: 32000,
        balanceQty: 18000,
        unitRate: 28.40,
        pendingValue: 511200.00,
        deliveryDueDate: '15/09/2026',
        status: 'OVERDUE'
      },
      {
        id: 'so-row-04',
        groupHeader: 'EXIDE INDUSTRIES LIMITED HOSUR',
        customer: 'EXIDE INDUSTRIES LIMITED',
        poDate: '28/08/2026',
        soNumber: 'SO26-0818',
        customerPo: 'EXD/HSR/9012',
        itemCode: 'G-PP-POCL-BLK',
        description: 'BATTERY CASING VENT PLUG 12V PP',
        uom: 'NOS',
        orderedQty: 150000,
        dispatchedQty: 150000,
        balanceQty: 0,
        unitRate: 4.80,
        pendingValue: 0.00,
        deliveryDueDate: '18/09/2026',
        status: 'CLEARED'
      },
      {
        id: 'so-row-05',
        groupHeader: 'DELUXE RECYCLING INDIA PVT LTD',
        customer: 'DELUXE RECYCLING INDIA PVT LTD',
        poDate: '02/09/2026',
        soNumber: 'SO26-0849',
        customerPo: 'DR/BLR/26-55',
        itemCode: 'G-HDPE-B56003-N',
        description: 'HDPE RECYCLED CRATE MOLDED INSERT',
        uom: 'NOS',
        orderedQty: 30000,
        dispatchedQty: 10000,
        balanceQty: 20000,
        unitRate: 19.50,
        pendingValue: 390000.00,
        deliveryDueDate: '05/10/2026',
        status: 'OPEN'
      }
    ],
    summary: {
      totalOrders: 5,
      totalOrderedQty: 267000,
      totalDispatchedQty: 214000,
      totalBalanceQty: 53000,
      totalPendingValue: 1742700.00,
      otifRating: '92.6%'
    }
  },

  // RSDM122101T01 - Delivery Challan & Dispatch Register
  'RSDM122101T01': {
    rows: [
      {
        id: 'dc-01',
        groupHeader: '02/09/2026',
        dcNumber: 'DC26-1410',
        dcDate: '02/09/2026',
        customer: 'PRICOL PRECISION PRODUCTS HOSUR',
        destination: 'Hosur Plant 1',
        transporter: 'VRL LOGISTICS LTD',
        vehicleNo: 'TN-70-AJ-4412',
        cartons: 45,
        netWeightKg: 850.5,
        soRef: 'SO26-0842',
        invoiceRef: 'INV26-2410',
        taxableValue: 245000.00,
        status: 'DELIVERED'
      },
      {
        id: 'dc-02',
        groupHeader: '05/09/2026',
        dcNumber: 'DC26-1422',
        dcDate: '05/09/2026',
        customer: 'APJ TECHNOPLAST PRIVATE LIMITED',
        destination: 'Krishnagiri Unit',
        transporter: 'SRI BALAJI TRANSPORT',
        vehicleNo: 'TN-24-K-8819',
        cartons: 80,
        netWeightKg: 1420.0,
        soRef: 'SO26-0790',
        invoiceRef: 'INV26-2435',
        taxableValue: 420000.00,
        status: 'DELIVERED'
      },
      {
        id: 'dc-03',
        groupHeader: '12/09/2026',
        dcNumber: 'DC26-1450',
        dcDate: '12/09/2026',
        customer: 'EXIDE INDUSTRIES LIMITED',
        destination: 'Hosur Sipcot',
        transporter: 'TCI FREIGHT',
        vehicleNo: 'TN-70-F-3011',
        cartons: 120,
        netWeightKg: 2100.0,
        soRef: 'SO26-0818',
        invoiceRef: 'INV26-2470',
        taxableValue: 720000.00,
        status: 'DELIVERED'
      },
      {
        id: 'dc-04',
        groupHeader: '18/09/2026',
        dcNumber: 'DC26-1481',
        dcDate: '18/09/2026',
        customer: 'DELUXE RECYCLING INDIA PVT LTD',
        destination: 'Bangalore Electronic City',
        transporter: 'ARC CARRIERS',
        vehicleNo: 'KA-51-B-6621',
        cartons: 60,
        netWeightKg: 980.0,
        soRef: 'SO26-0849',
        invoiceRef: 'INV26-2501',
        taxableValue: 195000.00,
        status: 'IN_TRANSIT'
      }
    ],
    summary: {
      totalDispatches: 4,
      totalCartons: 305,
      totalNetWeightKg: '5,350.5 Kgs',
      totalDispatchedValue: 1580000.00,
      activeCarriers: 4
    }
  },

  // RSDM121801T01 - Sales Invoices Register (GST)
  'RSDM121801T01': {
    rows: [
      {
        id: 'inv-01',
        groupHeader: 'AUTOMOTIVE OEM INVOICES',
        invoiceNo: 'INV26-2410',
        invDate: '02/09/2026',
        customer: 'PRICOL PRECISION PRODUCTS',
        gstin: '33AAACP8812K1ZT',
        posState: 'Tamil Nadu (33)',
        taxableValue: 245000.00,
        cgst: 22050.00,
        sgst: 22050.00,
        igst: 0.00,
        invoiceTotal: 289100.00,
        irnStatus: 'GENERATED',
        ewayBillNo: '241288901234'
      },
      {
        id: 'inv-02',
        groupHeader: 'AUTOMOTIVE OEM INVOICES',
        invoiceNo: 'INV26-2435',
        invDate: '05/09/2026',
        customer: 'APJ TECHNOPLAST PRIVATE LIMITED',
        gstin: '33AABCA4512D1ZX',
        posState: 'Tamil Nadu (33)',
        taxableValue: 420000.00,
        cgst: 37800.00,
        sgst: 37800.00,
        igst: 0.00,
        invoiceTotal: 495600.00,
        irnStatus: 'GENERATED',
        ewayBillNo: '241288909811'
      },
      {
        id: 'inv-03',
        groupHeader: 'INTERSTATE OUTWARD INVOICES',
        invoiceNo: 'INV26-2501',
        invDate: '18/09/2026',
        customer: 'DELUXE RECYCLING INDIA PVT LTD',
        gstin: '29AAACD3391M1Z8',
        posState: 'Karnataka (29)',
        taxableValue: 195000.00,
        cgst: 0.00,
        sgst: 0.00,
        igst: 35100.00,
        invoiceTotal: 230100.00,
        irnStatus: 'GENERATED',
        ewayBillNo: '291088441209'
      }
    ],
    summary: {
      totalInvoices: 3,
      totalTaxable: 860000.00,
      totalCGST: 59850.00,
      totalSGST: 59850.00,
      totalIGST: 35100.00,
      grossTurnover: 1014800.00
    }
  }
};

