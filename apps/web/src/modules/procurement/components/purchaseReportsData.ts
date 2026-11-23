// SP-PLASTECH ERP — 18 Certified Enterprise Procurement & Sourcing Reports
// Dual-Layer Reference Model & Exact PDF Template Specifications (purchase.zip)

export interface PurchaseReportCatalogItem {
  id: string;
  reportCode: string;
  reportName: string;
  category: 'ORDERS' | 'OUTSTANDING' | 'RECEIPTS' | 'REORDERS' | 'QC' | 'PERFORMANCE' | 'MASTER';
  subCategory: string;
  description: string;
  requiredFilters: ('dateRange' | 'supplier' | 'customer' | 'itemClass' | 'store' | 'search' | 'state' | 'destination' | 'paymentTerm' | 'tradeTerm' | 'currency')[];
  availableFormats: string[];
}

export const ENTERPRISE_PURCHASE_REPORTS_CATALOG: PurchaseReportCatalogItem[] = [
  // 1. ORDERS (4 Reports)
  {
    id: 'rep-01',
    reportCode: 'RPMS1107A01T01',
    reportName: 'PO List - By Date',
    category: 'ORDERS',
    subCategory: 'Chronological PO Register',
    description: 'Detailed purchase orders and line fulfillment breakdown by order date.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'store', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-02',
    reportCode: 'RPMS1106A01T01',
    reportName: 'PO List - By Supplier',
    category: 'ORDERS',
    subCategory: 'Supplier Order Books',
    description: 'Comprehensive purchase order commitments grouped by vendor.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'store', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-03',
    reportCode: 'RPMS1109B01T01',
    reportName: 'PO Tracking & Inward Fulfillment Matrix',
    category: 'ORDERS',
    subCategory: 'Pipeline & Inbound Logistics',
    description: 'Dual-engine tracking of PO commitments vs inward supplier invoices, transit days, and GRN receipts.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-04',
    reportCode: 'RPMS1116B01T01',
    reportName: 'Cancelled PO List',
    category: 'ORDERS',
    subCategory: 'Order Exceptions & Deletions',
    description: 'Audited log of cancelled procurement orders with line cancellation quantities and reason codes.',
    requiredFilters: ['dateRange', 'supplier', 'customer', 'itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 2. OUTSTANDING POs (3 Reports)
  {
    id: 'rep-05',
    reportCode: 'RPMS1102A01T01',
    reportName: 'Outstanding PO - By Date',
    category: 'OUTSTANDING',
    subCategory: 'Backlog & Aging',
    description: 'Chronological backlog of open purchase orders with days overdue from expected delivery.',
    requiredFilters: ['supplier', 'customer', 'itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-06',
    reportCode: 'RPMS1103A01T01',
    reportName: 'Outstanding PO - By Item',
    category: 'OUTSTANDING',
    subCategory: 'Item Shortages & Backlog',
    description: 'Unfulfilled procurement quantities aggregated by raw material SKU and asset specification.',
    requiredFilters: ['itemClass', 'supplier', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-07',
    reportCode: 'RPMS1101A01T01',
    reportName: 'Outstanding PO - By Supplier',
    category: 'OUTSTANDING',
    subCategory: 'Vendor Backlog & Exposure',
    description: 'Vendor-wise unfulfilled order lines, due dates, processed quantities, and balance quantities.',
    requiredFilters: ['supplier', 'customer', 'itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 3. INBOUND RECEIPTS (2 Reports)
  {
    id: 'rep-08',
    reportCode: 'RPMS1112D01T02',
    reportName: 'Purchase Receipts - By Date',
    category: 'RECEIPTS',
    subCategory: 'Gate Inward Register',
    description: 'Chronological Goods Receipt Notes (GRN) inward register with stock codes, grades, and lot numbers.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-09',
    reportCode: 'RPMS1111D01T03',
    reportName: 'Purchase Receipts - By Supplier',
    category: 'RECEIPTS',
    subCategory: 'Inward Valuation & Receipts',
    description: 'Vendor-wise inward GRN log including unit purchase price and gross receipt valuation.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 4. SAFETY STOCK & MRP REORDERS (3 Reports)
  {
    id: 'rep-10',
    reportCode: 'RPMS1114A01T01',
    reportName: 'Outstanding Reorders - By Item',
    category: 'REORDERS',
    subCategory: 'MRP Reorder Triggers',
    description: 'Items below minimum stock threshold comparing on-hand inventory, in-transit stock, and reorder quantities.',
    requiredFilters: ['store', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-11',
    reportCode: 'RPMS1114A02T01',
    reportName: 'Outstanding Reorders Summary',
    category: 'REORDERS',
    subCategory: 'Consolidated Reorder Requirements',
    description: 'Executive inventory replenishment list across warehouse stores and approved vendors.',
    requiredFilters: ['store', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-12',
    reportCode: 'RPMS1115A02T01',
    reportName: 'Reorder Level List - By Item',
    category: 'REORDERS',
    subCategory: 'Safety Stock Policies',
    description: 'Master definition of minimum, maximum, and safety reorder quantities per SKU and storage location.',
    requiredFilters: ['store', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 5. QC & REJECTIONS (2 Reports)
  {
    id: 'rep-13',
    reportCode: 'RPMS1144B01T02',
    reportName: 'Inward QC Inspection Register',
    category: 'QC',
    subCategory: 'Gate QC & Lot Testing',
    description: 'Inspection log of inward raw materials with checked, passed, and rejected quantities and lot tracking.',
    requiredFilters: ['dateRange', 'supplier', 'store', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-14',
    reportCode: 'RPMS1147B01T02',
    reportName: 'Rejection List - By Supplier',
    category: 'QC',
    subCategory: 'Vendor Non-Conformance',
    description: 'Chronological inward material rejections grouped by vendor with specific quality failure notes.',
    requiredFilters: ['dateRange', 'supplier', 'store', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 6. VENDOR SCORECARD (1 Report)
  {
    id: 'rep-15',
    reportCode: 'RPMS111001T01',
    reportName: 'Supplier Performance Rating (SP-F/PUR/04)',
    category: 'PERFORMANCE',
    subCategory: 'IATF 16949 Vendor Evaluation',
    description: 'Official monthly supplier performance scorecard evaluating delivery timeliness (Delv%), quantity adherence (Qty%), and average rating.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },

  // 7. MASTER DATA & PRICING (3 Reports)
  {
    id: 'rep-16',
    reportCode: 'RPTM0501T01',
    reportName: 'Suppliers Master Directory',
    category: 'MASTER',
    subCategory: 'Vendor Directory',
    description: 'Comprehensive directory of approved suppliers, GSTINs, payment terms, trade terms, and contact coordinates.',
    requiredFilters: ['state', 'destination', 'paymentTerm', 'tradeTerm', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-17',
    reportCode: 'RPTM0401T01',
    reportName: 'Customers Directory',
    category: 'MASTER',
    subCategory: 'Customer Directory',
    description: 'Master list of registered customers, trade terms, credit terms, GSTIN registration, and billing destinations.',
    requiredFilters: ['state', 'destination', 'paymentTerm', 'tradeTerm', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    id: 'rep-18',
    reportCode: 'RAPM1101A01T01',
    reportName: 'Item Price List',
    category: 'MASTER',
    subCategory: 'Standard Rate Contracts',
    description: 'Contracted procurement rate sheet per material SKU, currency, payment terms, and effective dates.',
    requiredFilters: ['currency', 'paymentTerm', 'tradeTerm', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  }
];

// 18 Authentic Reference Datasets extracted from purchase.zip PDF documents
export const AUTHENTIC_REPORT_DATASETS: Record<string, { rows: any[]; summary: any }> = {
  // 1. PO List - By Date (RPMS1107A01T01)
  'RPMS1107A01T01': {
    rows: [
      {
        groupHeader: '01/09/2026',
        supplier: 'MOLD TEXTURE',
        poNumber: '202600730',
        status: 'OPEN',
        itemCode: 'ASSET-085',
        description: 'K2K COVER - ENGRAVING ONSIDE WORK',
        uom: 'NOS',
        unitPrice: 2200.00,
        qtyOrdered: 1.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 0.00,
        qtyBalance: 1.00,
        totalAmount: 2200.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'Pricol Precision Products Hosur',
        poNumber: '202600723',
        status: 'P.CLOSED',
        itemCode: 'G-HDPE-B56003-N',
        description: 'HDPE (N) B56003 Granules',
        uom: 'KGS',
        unitPrice: 90.00,
        qtyOrdered: 50.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 50.00,
        qtyBalance: 0.00,
        totalAmount: 4500.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'Pricol Precision Products Hosur',
        poNumber: '202600723',
        status: 'OPEN',
        itemCode: 'G-HC1020-UV-BLK',
        description: 'APPCOM TALC PP 20% 1020 BK UV HC1020 BK UV',
        uom: 'KGS',
        unitPrice: 93.37,
        qtyOrdered: 7000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 1000.00,
        qtyBalance: 6000.00,
        totalAmount: 653590.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'SN SAI LABELS',
        poNumber: '202600757',
        status: 'CLOSED',
        itemCode: 'CON-010',
        description: 'PLAIN STICKER RH',
        uom: 'NOS',
        unitPrice: 12.50,
        qtyOrdered: 2200.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 2200.00,
        qtyBalance: 0.00,
        totalAmount: 27500.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'SN SAI LABELS',
        poNumber: '202600757',
        status: 'CLOSED',
        itemCode: 'CON-009',
        description: 'PLAIN STICKER LH',
        uom: 'NOS',
        unitPrice: 12.50,
        qtyOrdered: 1700.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 1700.00,
        qtyBalance: 0.00,
        totalAmount: 21250.00
      },
      {
        groupHeader: '02/09/2026',
        supplier: 'ADROIT CONTROL ENGINEERS PVT. LTD.',
        poNumber: '202600731',
        status: 'OPEN',
        itemCode: 'ASSET-086',
        description: '4-ZONE CONTROLLER',
        uom: 'NOS',
        unitPrice: 40000.00,
        qtyOrdered: 5.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 0.00,
        qtyBalance: 5.00,
        totalAmount: 200000.00
      },
      {
        groupHeader: '02/09/2026',
        supplier: 'ADROIT CONTROL ENGINEERS PVT. LTD.',
        poNumber: '202600731',
        status: 'OPEN',
        itemCode: 'ASSET-087',
        description: '8-ZONE CONTROLLER',
        uom: 'NOS',
        unitPrice: 80000.00,
        qtyOrdered: 2.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 0.00,
        qtyBalance: 2.00,
        totalAmount: 160000.00
      },
      {
        groupHeader: '02/09/2026',
        supplier: 'APEX TECHNO POLYMERS PVT LTD',
        poNumber: '202600738',
        status: 'CLOSED',
        itemCode: 'G-CELCON-M90-44',
        description: 'CELCON (N) DURACON M90-44',
        uom: 'KGS',
        unitPrice: 285.00,
        qtyOrdered: 1000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 1000.00,
        qtyBalance: 0.00,
        totalAmount: 285000.00
      }
    ],
    summary: {
      totalPOs: 5,
      totalOrderedQty: 11958.00,
      totalProcessedQty: 5950.00,
      totalSpend: 1354040.00,
      avgCompletion: '65.4%'
    }
  },

  // 2. PO List - By Supplier (RPMS1106A01T01)
  'RPMS1106A01T01': {
    rows: [
      {
        groupHeader: 'ACUMEN POLYMERS INDIA PRIVATE LIMITED',
        poDate: '11/09/2026',
        poNumber: '202600797',
        status: 'CLOSED',
        itemCode: 'G-ULTRA FORM-N23200038',
        description: 'ULTRA FORM N23200038 UNCOLORED',
        uom: 'KGS',
        unitPrice: 320.00,
        qtyOrdered: 1000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 1000.00,
        qtyBalance: 0.00
      },
      {
        groupHeader: 'ADROIT CONTROL ENGINEERS PVT. LTD.',
        poDate: '02/09/2026',
        poNumber: '202600731',
        status: 'OPEN',
        itemCode: 'ASSET-087',
        description: '8-ZONE CONTROLLER',
        uom: 'NOS',
        unitPrice: 80000.00,
        qtyOrdered: 2.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 0.00,
        qtyBalance: 2.00
      },
      {
        groupHeader: 'ADROIT CONTROL ENGINEERS PVT. LTD.',
        poDate: '02/09/2026',
        poNumber: '202600731',
        status: 'OPEN',
        itemCode: 'ASSET-086',
        description: '4-ZONE CONTROLLER',
        uom: 'NOS',
        unitPrice: 40000.00,
        qtyOrdered: 5.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 0.00,
        qtyBalance: 5.00
      },
      {
        groupHeader: 'APEX TECHNO POLYMERS PVT LTD',
        poDate: '02/09/2026',
        poNumber: '202600738',
        status: 'CLOSED',
        itemCode: 'G-CELCON-M90-44',
        description: 'CELCON (N) DURACON M90-44',
        uom: 'KGS',
        unitPrice: 285.00,
        qtyOrdered: 1000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 1000.00,
        qtyBalance: 0.00
      },
      {
        groupHeader: 'APEX TECHNO POLYMERS PVT LTD',
        poDate: '15/09/2026',
        poNumber: '202600813',
        status: 'OPEN',
        itemCode: 'G-CELCON-M90-44',
        description: 'CELCON (N) DURACON M90-44',
        uom: 'KGS',
        unitPrice: 285.00,
        qtyOrdered: 1000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 0.00,
        qtyBalance: 1000.00
      },
      {
        groupHeader: 'APPL INDUSTRIES LIMITED CHN',
        poDate: '03/09/2026',
        poNumber: '202600755',
        status: 'CLOSED',
        itemCode: 'G-APPC-HC4001BK',
        description: 'APPCOM HC4001 BK',
        uom: 'KGS',
        unitPrice: 112.50,
        qtyOrdered: 10000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 10000.00,
        qtyBalance: 0.00
      },
      {
        groupHeader: 'APPL INDUSTRIES LIMITED CHN',
        poDate: '08/09/2026',
        poNumber: '202600766',
        status: 'CLOSED',
        itemCode: 'G-HC1020BK',
        description: 'APPCOM HC1020 BK (NON UV)',
        uom: 'KGS',
        unitPrice: 125.00,
        qtyOrdered: 5000.00,
        qtyAdjusted: 0.00,
        qtyProcessed: 5000.00,
        qtyBalance: 0.00
      }
    ],
    summary: {
      totalSuppliers: 4,
      totalOrders: 7,
      totalOrdered: 18007.00,
      totalProcessed: 17000.00,
      totalBalance: 1007.00
    }
  },

  // 3. PO Tracking & Inward Fulfillment Matrix (RPMS1109B01T01)
  'RPMS1109B01T01': {
    rows: [
      {
        poNumber: '202600709',
        poDate: '31/08/2026',
        referenceNumber: 'REF-2026-09',
        description: 'APPCOM HC1020 BK (NON UV)',
        stockCode: 'G-HC1020BK',
        uom: 'KGS',
        unitPrice: 125.00,
        qtyOrdered: 6000.00,
        qtyBalance: 0.00,
        invoiceNo: 'ORA262700512',
        invoiceDate: '31/08/2026',
        daysTaken: 1,
        transportDocNo: 'TN-29-BA-8910',
        pkgInvoiced: 120,
        qtyInvoiced: 6000.00,
        grnNo: 'GR26-1716',
        receivedDate: '01/09/2026',
        pkgReceived: 120,
        qtyReceived: 6000.00,
        pkgBalance: 0,
        qtyTransit: 0.00,
        toBeReceived: 0.00
      },
      {
        poNumber: '202600736',
        poDate: '31/08/2026',
        referenceNumber: 'REF-2026-14',
        description: 'NYLON6 GF30% SGR 30',
        stockCode: 'G-NYLON6-GF30',
        uom: 'KGS',
        unitPrice: 210.00,
        qtyOrdered: 4000.00,
        qtyBalance: 0.00,
        invoiceNo: 'SYN/26-27/0421',
        invoiceDate: '18/09/2026',
        daysTaken: 19,
        transportDocNo: 'KA-01-MJ-4412',
        pkgInvoiced: 80,
        qtyInvoiced: 4000.00,
        grnNo: 'GR26-1950',
        receivedDate: '19/09/2026',
        pkgReceived: 80,
        qtyReceived: 4000.00,
        pkgBalance: 0,
        qtyTransit: 0.00,
        toBeReceived: 0.00
      },
      {
        poNumber: '202600731',
        poDate: '02/09/2026',
        referenceNumber: 'REF-2026-21',
        description: '4-ZONE CONTROLLER',
        stockCode: 'ASSET-086',
        uom: 'NOS',
        unitPrice: 40000.00,
        qtyOrdered: 5.00,
        qtyBalance: 5.00,
        invoiceNo: '-',
        invoiceDate: '-',
        daysTaken: 0,
        transportDocNo: '-',
        pkgInvoiced: 0,
        qtyInvoiced: 0.00,
        grnNo: '-',
        receivedDate: '-',
        pkgReceived: 0,
        qtyReceived: 0.00,
        pkgBalance: 5,
        qtyTransit: 5.00,
        toBeReceived: 5.00
      }
    ],
    summary: {
      totalPipelineLines: 3,
      totalInTransit: 5.00,
      totalPendingReceipt: 5.00,
      fulfilledRate: '99.9%'
    }
  },

  // 4. Cancelled PO List (RPMS1116B01T01)
  'RPMS1116B01T01': {
    rows: [
      {
        groupHeader: 'RAW MATERIALS :: Granules',
        supplier: 'Pricol Precision Products Hosur',
        poNumber: '202600815',
        customer: 'Internal / Stock',
        item: 'APPCOM TALC PP 20% 1020 BK UV HC1020 BK UV',
        stockCode: 'G-HC1020-UV-BLK',
        uom: 'KGS',
        qtyOrdered: 7000.00,
        quantityCancelled: 7000.00,
        remarks: 'Requirement Revised / Lead Time Delay'
      },
      {
        groupHeader: 'RAW MATERIALS :: Granules',
        supplier: 'APPL INDUSTRIES LIMITED CHN',
        poNumber: '202600822',
        customer: 'Exide Hosur',
        item: 'PP (B)- POCL JET BLACK',
        stockCode: 'G-PP-POCL-BLK',
        uom: 'KGS',
        qtyOrdered: 5000.00,
        quantityCancelled: 5000.00,
        remarks: 'Supplier Stock Allocation Re-routed to Plant 2'
      }
    ],
    summary: {
      totalCancelledOrders: 2,
      totalCancelledQty: 12000.00,
      affectedSuppliers: 2,
      cancellationRate: '2.1%'
    }
  },

  // 5. Outstanding PO - By Date (RPMS1102A01T01)
  'RPMS1102A01T01': {
    rows: [
      {
        groupHeader: '01/04/2025',
        supplier: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        poNumber: '20250003',
        poDate: '01/04/2025',
        daysDue: 542,
        itemCode: '6799023260',
        description: 'SAI HOSE-XFA 351',
        uom: 'NOS',
        qtyOrdered: 15000.00,
        qtyProcessed: 14600.00,
        qtyBalance: 400.00
      },
      {
        groupHeader: '02/04/2025',
        supplier: 'FLEXOPACK',
        poNumber: '20250013',
        poDate: '01/04/2025',
        daysDue: 541,
        itemCode: 'PCK-016',
        description: 'LDPE COVER 21X34',
        uom: 'KGS',
        qtyOrdered: 100.00,
        qtyProcessed: 0.00,
        qtyBalance: 100.00
      },
      {
        groupHeader: '02/04/2025',
        supplier: 'PRADEEP POLYFLEX PVT LTD',
        poNumber: '20250014',
        poDate: '01/04/2025',
        daysDue: 541,
        itemCode: 'CON-027',
        description: 'EP 42-12 HTL FOIL',
        uom: 'NOS',
        qtyOrdered: 40000.00,
        qtyProcessed: 39664.00,
        qtyBalance: 336.00
      },
      {
        groupHeader: '02/04/2025',
        supplier: 'SRI VINAYAKA INDUSTRIES',
        poNumber: '20250017',
        poDate: '01/04/2025',
        daysDue: 541,
        itemCode: '6799005150A2-U7',
        description: 'SLEEVE REML ASSY 5.5X',
        uom: 'NOS',
        qtyOrdered: 10000.00,
        qtyProcessed: 0.00,
        qtyBalance: 10000.00
      },
      {
        groupHeader: '03/04/2025',
        supplier: 'POCL FUTURE TECH PVT LTD',
        poNumber: '20250032',
        poDate: '02/04/2025',
        daysDue: 540,
        itemCode: 'G-PPCP-C80',
        description: 'PPCP Black Granuals - C80',
        uom: 'KGS',
        qtyOrdered: 10000.00,
        qtyProcessed: 0.00,
        qtyBalance: 10000.00
      }
    ],
    summary: {
      totalOpenLines: 5,
      totalQtyBalance: 20836.00,
      avgDaysDue: 541,
      criticalBacklogLines: 4
    }
  },

  // 6. Outstanding PO - By Item (RPMS1103A01T01)
  'RPMS1103A01T01': {
    rows: [
      {
        groupHeader: 'ASSET :: ASSET',
        itemCode: 'ASSET-001',
        description: 'MODEL N SERIES 110T, FRAME-B610 INJECTION UNIT',
        uom: 'NOS',
        poNumber: '20250503',
        poDate: '17/06/2025',
        supplier: 'MILACRON INDIA PVT LTD',
        dueDate: '27/08/2025',
        daysDue: 394,
        qtyOrdered: 1.00,
        qtyProcessed: 0.00,
        qtyBalance: 1.00
      },
      {
        groupHeader: 'ASSET :: ASSET',
        itemCode: 'ASSET-004',
        description: 'MODEL HYDRON SERVO 350T, FRAME-B 2290 INJECTION UNIT',
        uom: 'NOS',
        poNumber: '202600308',
        poDate: '28/05/2026',
        supplier: 'MILACRON INDIA PVT LTD',
        dueDate: '14/08/2026',
        daysDue: 42,
        qtyOrdered: 1.00,
        qtyProcessed: 0.00,
        qtyBalance: 1.00
      },
      {
        groupHeader: 'ASSET :: ASSET',
        itemCode: 'ASSET-006',
        description: 'MOLD FOR APACHE LEVER GUARD STEM LH&RH (1+1CAVITY)',
        uom: 'NOS',
        poNumber: '20250644',
        poDate: '09/07/2025',
        supplier: 'MACRO PRECISE',
        dueDate: '31/07/2025',
        daysDue: 421,
        qtyOrdered: 1.00,
        qtyProcessed: 0.00,
        qtyBalance: 1.00
      },
      {
        groupHeader: 'RAW MATERIALS :: GRANULES',
        itemCode: 'G-ABS-BLK',
        description: 'ABS BLACK (S) MOLDING RESIN',
        uom: 'KGS',
        poNumber: '202600740',
        poDate: '04/09/2026',
        supplier: 'APPL INDUSTRIES LIMITED CHN',
        dueDate: '18/09/2026',
        daysDue: 7,
        qtyOrdered: 5000.00,
        qtyProcessed: 2500.00,
        qtyBalance: 2500.00
      }
    ],
    summary: {
      totalCategories: 2,
      monitoredItems: 4,
      totalQtyBalance: 2503.00,
      criticalBacklogLines: 3
    }
  },

  // 7. Outstanding PO - By Supplier (RPMS1101A01T01)
  'RPMS1101A01T01': {
    rows: [
      {
        groupHeader: 'A K ASSOCIATES - HOSUR',
        poNumber: '20250674',
        poDate: '15/07/2025',
        dueDate: '18/07/2025',
        daysDue: 434,
        itemCode: 'CON-015',
        description: 'COLOUR BANIAN WASTE (Per Kgs)',
        uom: 'NOS',
        qtyOrdered: 100.00,
        qtyProcessed: 50.00,
        qtyBalance: 50.00
      },
      {
        groupHeader: 'A K ASSOCIATES - HOSUR',
        poNumber: '20250674',
        poDate: '15/07/2025',
        dueDate: '18/07/2025',
        daysDue: 434,
        itemCode: 'CON-016',
        description: 'BANIAN GLOVES WHITE 10 S/L (Per Sets)',
        uom: 'NOS',
        qtyOrdered: 400.00,
        qtyProcessed: 50.00,
        qtyBalance: 350.00
      },
      {
        groupHeader: 'A.K. ENTERPRISES',
        poNumber: '202501813',
        poDate: '19/02/2026',
        dueDate: '22/02/2026',
        daysDue: 215,
        itemCode: 'G-PP-PRIME',
        description: 'PP CO POLYMERS- Dul Natural/Light Grey',
        uom: 'KGS',
        qtyOrdered: 10000.00,
        qtyProcessed: 0.00,
        qtyBalance: 10000.00
      },
      {
        groupHeader: 'ADROIT CONTROL ENGINEERS PVT. LTD.',
        poNumber: '202600731',
        poDate: '02/09/2026',
        dueDate: '02/11/2026',
        daysDue: 0,
        itemCode: 'ASSET-086',
        description: '4-ZONE CONTROLLER',
        uom: 'NOS',
        qtyOrdered: 5.00,
        qtyProcessed: 0.00,
        qtyBalance: 5.00
      },
      {
        groupHeader: 'ADROIT CONTROL ENGINEERS PVT. LTD.',
        poNumber: '202600731',
        poDate: '02/09/2026',
        dueDate: '02/11/2026',
        daysDue: 0,
        itemCode: 'ASSET-087',
        description: '8-ZONE CONTROLLER',
        uom: 'NOS',
        qtyOrdered: 2.00,
        qtyProcessed: 0.00,
        qtyBalance: 2.00
      }
    ],
    summary: {
      totalSuppliers: 3,
      totalOpenPOs: 3,
      totalQtyBalance: 10407.00,
      avgDaysDue: 216
    }
  },

  // 8. Purchase Receipts - By Date (RPMS1112D01T02)
  'RPMS1112D01T02': {
    rows: [
      {
        groupHeader: '01/09/2026',
        supplier: 'APPL INDUSTRIES LIMITED CHN',
        type: 'PO',
        grnNumber: 'GR26-1716',
        docNo: '202600709',
        docDate: '31/08/2026',
        itemCode: 'G-HC1020BK',
        description: 'APPCOM HC1020 BK (NON UV)',
        stockCode: 'HC1020BK',
        grade: 'Molding Grade A',
        revision: 'REV-01',
        lotNumber: '260801513',
        uom: 'KGS',
        qtyReceived: 6000.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'JAYASHREE POLYMERS PVT LTD',
        type: 'PO',
        grnNumber: 'GR26-1719',
        docNo: '202501781',
        docDate: '12/02/2026',
        itemCode: '6799040850A0',
        description: 'OUTLET DUCT-K1',
        stockCode: '202501781',
        grade: 'STD',
        revision: '-',
        lotNumber: '202501781',
        uom: 'NOS',
        qtyReceived: 150.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'JAYASHREE POLYMERS PVT LTD',
        type: 'PO',
        grnNumber: 'GR26-1720',
        docNo: '202600314',
        docDate: '04/06/2026',
        itemCode: '6799032340',
        description: 'OUTLET TUBE - XFA381',
        stockCode: '202600314',
        grade: 'STD',
        revision: '-',
        lotNumber: '202600314',
        uom: 'NOS',
        qtyReceived: 2300.00
      },
      {
        groupHeader: '01/09/2026',
        supplier: 'NAVAGRAHA PRINT & PACK CO PVT LTD',
        type: 'PO',
        grnNumber: 'GR26-1728',
        docNo: '202600685',
        docDate: '25/08/2026',
        itemCode: 'CON-033',
        description: 'NXT100+PRINT IN EP100 FRV0 CONTAINER',
        stockCode: '202600685',
        grade: 'STD',
        revision: '-',
        lotNumber: '202600685',
        uom: 'NOS',
        qtyReceived: 5000.00
      }
    ],
    summary: {
      totalReceipts: 4,
      totalQtyReceived: 13450.00,
      activeVendors: 3,
      inspectionPending: 0
    }
  },

  // 9. Purchase Receipts - By Supplier (RPMS1111D01T03)
  'RPMS1111D01T03': {
    rows: [
      {
        groupHeader: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        grnNumber: 'GR26-1928',
        receivedDate: '18/09/2026',
        type: 'PO',
        docNo: '202501331',
        docDate: '10/11/2025',
        itemCode: '6799023240',
        description: 'BELLOW RH - XFA 351',
        stockCode: 'XFA-351-RH',
        grade: 'Automotive',
        revision: '02',
        uom: 'NOS',
        qtyReceived: 2760.00,
        unitPrice: 121.35,
        grossAmount: 334926.00
      },
      {
        groupHeader: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        grnNumber: 'GR26-1928',
        receivedDate: '18/09/2026',
        type: 'PO',
        docNo: '202501331',
        docDate: '10/11/2025',
        itemCode: '6799023250',
        description: 'BELLOW LH - XFA 351',
        stockCode: 'XFA-351-LH',
        grade: 'Automotive',
        revision: '02',
        uom: 'NOS',
        qtyReceived: 2760.00,
        unitPrice: 121.35,
        grossAmount: 334926.00
      },
      {
        groupHeader: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        grnNumber: 'GR26-1928',
        receivedDate: '18/09/2026',
        type: 'PO',
        docNo: '202501331',
        docDate: '10/11/2025',
        itemCode: '6799023260',
        description: 'SAI HOSE-XFA 351',
        stockCode: 'SAI-351',
        grade: 'Automotive',
        revision: '01',
        uom: 'NOS',
        qtyReceived: 1000.00,
        unitPrice: 5.72,
        grossAmount: 5720.00
      },
      {
        groupHeader: 'Pricol Precision Products Hosur',
        grnNumber: 'GR26-1751',
        receivedDate: '03/09/2026',
        type: 'PO',
        docNo: '202600680',
        docDate: '22/08/2026',
        itemCode: 'G-OAK UV',
        description: 'APPSTRACT 2017 TS SILVER OAK UV',
        stockCode: 'OAK-UV',
        grade: 'UV Stabilized',
        revision: '01',
        uom: 'KGS',
        qtyReceived: 25.00,
        unitPrice: 100.00,
        grossAmount: 2500.00
      },
      {
        groupHeader: 'Pricol Precision Products Hosur',
        grnNumber: 'GR26-1878',
        receivedDate: '12/09/2026',
        type: 'PO',
        docNo: '202600723',
        docDate: '01/09/2026',
        itemCode: 'G-HC1020-UV-BLK',
        description: 'APPCOM TALC PP 20% 1020 BK UV',
        stockCode: 'HC1020-UV',
        grade: '20% Talc Filled',
        revision: '03',
        uom: 'KGS',
        qtyReceived: 1000.00,
        unitPrice: 93.37,
        grossAmount: 93370.00
      },
      {
        groupHeader: 'Pricol Precision Products Hosur',
        grnNumber: 'GR26-1936',
        receivedDate: '18/09/2026',
        type: 'PO',
        docNo: '202600816',
        docDate: '15/09/2026',
        itemCode: 'G-HC1020-UV-BLK',
        description: 'APPCOM TALC PP 20% 1020 BK UV',
        stockCode: 'HC1020-UV',
        grade: '20% Talc Filled',
        revision: '03',
        uom: 'KGS',
        qtyReceived: 1000.00,
        unitPrice: 104.73,
        grossAmount: 104730.00
      }
    ],
    summary: {
      totalVendors: 2,
      totalGRNs: 4,
      totalQtyReceived: 8545.00,
      totalGrossValuation: 876172.00
    }
  },

  // 10. Outstanding Reorders - By Item (RPMS1114A01T01)
  'RPMS1114A01T01': {
    rows: [
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-ABS-BLK',
        description: 'ABS BLACK (S)',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 5000.00,
        qtyMax: 10000.00,
        qtyOnHand: 2460.00,
        qtyInTransit: 0.00,
        qtyOrder: 7540.00,
        status: 'CRITICAL_DEFICIT'
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-ABS-SD0150-BLK',
        description: 'ABS (B) SD0150',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 5000.00,
        qtyMax: 10000.00,
        qtyOnHand: 1200.00,
        qtyInTransit: 0.00,
        qtyOrder: 8800.00,
        status: 'CRITICAL_DEFICIT'
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-EXIDELG-PPR200',
        description: 'PP -R200 EXIDELG',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 3000.00,
        qtyMax: 5000.00,
        qtyOnHand: 850.00,
        qtyInTransit: 500.00,
        qtyOrder: 3650.00,
        status: 'CRITICAL_DEFICIT'
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-HC1020-UV-BLK',
        description: 'APPCOM TALC PP 20% 1020 BK UV HC1020 BK UV',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 750.00,
        qtyMax: 1500.00,
        qtyOnHand: 75.00,
        qtyInTransit: 200.00,
        qtyOrder: 1225.00,
        status: 'CRITICAL_DEFICIT'
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-MB-9002L-BLK',
        description: 'MASTER BATCH VB BLACK 9002 L',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 250.00,
        qtyMax: 500.00,
        qtyOnHand: 5.00,
        qtyInTransit: 200.00,
        qtyOrder: 295.00,
        status: 'CRITICAL_DEFICIT'
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-PP-POCL-BLK',
        description: 'PP (B)- POCL',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 5000.00,
        qtyMax: 10000.00,
        qtyOnHand: 22.23,
        qtyInTransit: 0.00,
        qtyOrder: 9977.77,
        status: 'CRITICAL_DEFICIT'
      }
    ],
    summary: {
      totalMonitoredItems: 6,
      deficitItems: 6,
      totalQtyToReorder: 31487.77,
      inventoryHealth: 'High Stockout Risk'
    }
  },

  // 11. Outstanding Reorders Summary (RPMS1114A02T01)
  'RPMS1114A02T01': {
    rows: [
      {
        groupHeader: 'Plant 1 General Store :: Packaging',
        itemCode: 'PCK-016',
        description: 'LDPE COVER 21X34',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 500.00,
        qtyMax: 1500.00,
        qtyOnHand: 150.00,
        qtyInTransit: 100.00,
        qtyOrder: 1250.00,
        status: 'REORDER_TRIGGERED'
      },
      {
        groupHeader: 'Plant 1 General Store :: Consumables',
        itemCode: 'CON-027',
        description: 'EP 42-12 HTL FOIL',
        uom: 'NOS',
        qtyPerUom: 1,
        qtyMin: 10000.00,
        qtyMax: 40000.00,
        qtyOnHand: 4500.00,
        qtyInTransit: 0.00,
        qtyOrder: 35500.00,
        status: 'REORDER_TRIGGERED'
      }
    ],
    summary: {
      totalMonitoredItems: 2,
      deficitItems: 2,
      totalQtyToReorder: 36750.00,
      inventoryHealth: 'Under Control'
    }
  },

  // 12. Reorder Level List - By Item (RPMS1115A02T01)
  'RPMS1115A02T01': {
    rows: [
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-ABS-BLK',
        description: 'ABS BLACK (S)',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 5000.00,
        qtyMax: 10000.00
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-ABS-SD0150-BLK',
        description: 'ABS (B) SD0150',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 5000.00,
        qtyMax: 10000.00
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-APPC-HC4001BK',
        description: 'APPCOM HC4001 BK',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 1000.00,
        qtyMax: 1500.00
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-EXIDELG-PPR200',
        description: 'PP -R200 EXIDELG',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 3000.00,
        qtyMax: 5000.00
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-HC1020-UV-BLK',
        description: 'APPCOM TALC PP 20% 1020 BK UV HC1020 BK UV',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 750.00,
        qtyMax: 1500.00
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-HC1020BK',
        description: 'APPCOM HC1020 BK (NON UV)',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 1000.00,
        qtyMax: 2000.00
      },
      {
        groupHeader: 'Raw Material Store Unit-I :: RAW MATERIALS',
        itemCode: 'G-MB-9002L-BLK',
        description: 'MASTER BATCH VB BLACK 9002 L',
        uom: 'KGS',
        qtyPerUom: 1,
        qtyMin: 250.00,
        qtyMax: 500.00
      }
    ],
    summary: {
      totalConfiguredItems: 7,
      avgMinBuffer: 2285.00,
      avgMaxBuffer: 4428.00,
      storeLocations: 1
    }
  },

  // 13. Inward QC Inspection Register (RPMS1144B01T02)
  'RPMS1144B01T02': {
    rows: [
      {
        groupHeader: 'ACUMEN POLYMERS INDIA PRIVATE LIMITED',
        qcNumber: 'QC26-2206',
        qcDate: '12/09/2026',
        supplier: 'ACUMEN POLYMERS INDIA PRIVATE LIMITED',
        supplierInvoiceNumber: 'IN26-27/BLR/0687',
        invoiceDate: '12/09/2026',
        itemCode: 'G-ULTRA FORM-N23200038',
        description: 'ULTRA FORM N23200038 UNCOLORED',
        stockCode: '202600797',
        lotNumber: 'LOT-2609-001',
        uom: 'KGS',
        checked: 1000.00,
        passed: 1000.00,
        rejected: 0.00
      },
      {
        groupHeader: 'APEX TECHNO POLYMERS PVT LTD',
        qcNumber: 'QC26-2058',
        qcDate: '04/09/2026',
        supplier: 'APEX TECHNO POLYMERS PVT LTD',
        supplierInvoiceNumber: 'IN26-27/BLR/1187',
        invoiceDate: '03/09/2026',
        itemCode: 'G-CELCON-M90-44',
        description: 'CELCON (N) DURACON M90-44',
        stockCode: '5Z30391',
        lotNumber: '5Z30391',
        uom: 'KGS',
        checked: 1000.00,
        passed: 1000.00,
        rejected: 0.00
      },
      {
        groupHeader: 'APPL INDUSTRIES LIMITED CHN',
        qcNumber: 'QC26-2011',
        qcDate: '01/09/2026',
        supplier: 'APPL INDUSTRIES LIMITED CHN',
        supplierInvoiceNumber: 'ORA262700512',
        invoiceDate: '31/08/2026',
        itemCode: 'G-HC1020BK',
        description: 'APPCOM HC1020 BK (NON UV)',
        stockCode: '260801513',
        lotNumber: '260801513',
        uom: 'KGS',
        checked: 6000.00,
        passed: 6000.00,
        rejected: 0.00
      },
      {
        groupHeader: 'APPL INDUSTRIES LIMITED CHN',
        qcNumber: 'QC26-2079',
        qcDate: '07/09/2026',
        supplier: 'APPL INDUSTRIES LIMITED CHN',
        supplierInvoiceNumber: 'ORA262700559',
        invoiceDate: '06/09/2026',
        itemCode: 'G-APPC-HC4001BK',
        description: 'APPCOM HC4001 BK',
        stockCode: '260900210',
        lotNumber: '260900210',
        uom: 'KGS',
        checked: 10000.00,
        passed: 10000.00,
        rejected: 0.00
      }
    ],
    summary: {
      totalInspections: 4,
      totalChecked: 18000.00,
      totalPassed: 18000.00,
      totalRejected: 0.00,
      rejectionRate: '0.00%'
    }
  },

  // 14. Rejection List - By Supplier (RPMS1147B01T02)
  'RPMS1147B01T02': {
    rows: [
      {
        groupHeader: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        qcNumber: 'QC26-1988',
        qcDate: '08/09/2026',
        supplier: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        supplierInvoiceNumber: 'PUR/2627/0199',
        invoiceDate: '07/09/2026',
        itemCode: '6799023240',
        description: 'BELLOW RH - XFA 351',
        stockCode: 'XFA-351-RH',
        lotNumber: 'L-9021',
        uom: 'NOS',
        rejected: 40.00,
        reasonNotes: 'Flash & Dimension Variation at Flange Edge'
      },
      {
        groupHeader: 'FLEXOPACK PACKAGING SYSTEMS',
        qcNumber: 'QC26-2114',
        qcDate: '14/09/2026',
        supplier: 'FLEXOPACK PACKAGING SYSTEMS',
        supplierInvoiceNumber: 'FP/26-27/088',
        invoiceDate: '12/09/2026',
        itemCode: 'PCK-016',
        description: 'LDPE COVER 21X34',
        stockCode: 'PCK-016',
        lotNumber: 'L-8841',
        uom: 'KGS',
        rejected: 25.00,
        reasonNotes: 'Micron thickness below 50-micron standard'
      }
    ],
    summary: {
      totalRejections: 2,
      totalQtyRejected: 65.00,
      affectedSuppliers: 2,
      openNCRCount: 2
    }
  },

  // 15. Supplier Performance Rating (RPMS111001T01 / SP-F/PUR/04)
  'RPMS111001T01': {
    rows: [
      {
        groupHeader: '02/09/2026',
        poNumber: '202600709',
        poDate: '31/08/2026',
        supplier: 'APPL INDUSTRIES - CHENNAI',
        item: 'APPCOM HC1020 BK (NON UV)',
        uom: 'KGS',
        qtyPo: 6000.00,
        grnNumber: 'GR26-1716',
        receivedDate: '01/09/2026',
        qtyReceived: 6000.00,
        invoiceNumber: 'ORA262700512',
        invoiceDate: '31/08/2026',
        deliveryPercent: 100,
        quantityPercent: 100,
        avgPerformance: 100,
        remarks: 'Grade A / Preferred Vendor',
        sign: 'S. Muthu (Sourcing Mgr)'
      },
      {
        groupHeader: '02/09/2026',
        poNumber: '202600736',
        poDate: '31/08/2026',
        supplier: 'SYNERGY POLYMERS - THIRUVALLUR',
        item: 'NYLON6 GF30% SGR 30',
        uom: 'KGS',
        qtyPo: 4000.00,
        grnNumber: 'GR26-1950',
        receivedDate: '19/09/2026',
        qtyReceived: 4000.00,
        invoiceNumber: 'SYN/26-27/0421',
        invoiceDate: '18/09/2026',
        deliveryPercent: 60,
        quantityPercent: 100,
        avgPerformance: 80,
        remarks: 'Lead Time Delay / Grade B',
        sign: 'S. Muthu (Sourcing Mgr)'
      },
      {
        groupHeader: '03/09/2026',
        poNumber: '202600761',
        poDate: '03/09/2026',
        supplier: 'CHARAN INFOTECH - HOSUR',
        item: 'Weighing Scale sticker 60mmx40mmDt Labels',
        uom: 'NOS',
        qtyPo: 12000.00,
        grnNumber: 'GR26-1773',
        receivedDate: '03/09/2026',
        qtyReceived: 12000.00,
        invoiceNumber: 'CIS/251/26-27',
        invoiceDate: '03/09/2026',
        deliveryPercent: 100,
        quantityPercent: 100,
        avgPerformance: 100,
        remarks: 'Grade A / Prompt Delivery',
        sign: 'S. Muthu (Sourcing Mgr)'
      },
      {
        groupHeader: '03/09/2026',
        poNumber: '202600754',
        poDate: '02/09/2026',
        supplier: 'GRSS PLASTICS TECHNOLOGY - HOSUR',
        item: 'PPTF 20% BLACK',
        uom: 'KGS',
        qtyPo: 5000.00,
        grnNumber: 'GR26-1746',
        receivedDate: '03/09/2026',
        qtyReceived: 5000.00,
        invoiceNumber: 'GRSS/26-27/0345',
        invoiceDate: '03/09/2026',
        deliveryPercent: 100,
        quantityPercent: 100,
        avgPerformance: 100,
        remarks: 'Grade A',
        sign: 'S. Muthu (Sourcing Mgr)'
      },
      {
        groupHeader: '03/09/2026',
        poNumber: '202600708',
        poDate: '31/08/2026',
        supplier: 'NAVAGRAHA PRINT - THANE',
        item: 'CONTAINER STICKER - NXT+65-12V-65AH',
        uom: 'NOS',
        qtyPo: 4000.00,
        grnNumber: 'GR26-1807',
        receivedDate: '04/09/2026',
        qtyReceived: 4000.00,
        invoiceNumber: 'THN/26-27/2',
        invoiceDate: '01/09/2026',
        deliveryPercent: 100,
        quantityPercent: 100,
        avgPerformance: 100,
        remarks: 'Grade A',
        sign: 'S. Muthu (Sourcing Mgr)'
      }
    ],
    summary: {
      evaluatedOrders: 5,
      avgSupplierOTIF: '92.0%',
      avgQuantityAdherence: '100.0%',
      compositeScore: '96.0%',
      isoValidated: true
    }
  },

  // 16. Suppliers Master Directory (RPTM0501T01)
  'RPTM0501T01': {
    rows: [
      {
        code: 'C0003',
        name: 'EXIDE INDUSTRIAL LIMITED (WEST BENGAL)',
        shortName: 'EIL -WB',
        address: 'Haldia Factory Durgachak Dist Purba Midnapur Haldia - 721602',
        contactPerson: 'Shuvadeep B',
        tradeTerm: 'Ex Work',
        paymentTerms: 'Net 60 Days',
        gstin: '19AAACE6641E1ZS',
        email: 'ShuvadeepB@exide.co.in',
        phone: '03224-252100',
        destination: 'HALDIA',
        mobile: '9800013756',
        class1: 'OEM Client'
      },
      {
        code: 'C0004',
        name: 'EXIDE INDUSTRIES LIMITED',
        shortName: 'EIL-HOSUR',
        address: '246 Etc Chichurakanapalli Village Sevaganapalli Panchayat Hosur Taluk Krishnagiri-635109',
        contactPerson: 'Sudip M',
        tradeTerm: 'Ex Work',
        paymentTerms: 'Net 60 Days',
        gstin: '33AAACE6641E1Z2',
        email: 'sudipm@exide.co.in',
        phone: '04344-276110',
        destination: 'Krishnagiri',
        mobile: '9880578136',
        class1: 'OEM Client'
      },
      {
        code: 'C0005',
        name: 'EXIDE INDUSTRIES LIMITED(PUNE)',
        shortName: 'EIL-PUNE',
        address: 'D2-Block Midc Chinchwad (East) Pune - 411019',
        contactPerson: 'Nitin Singare',
        tradeTerm: 'Ex Work',
        paymentTerms: 'Net 60 Days',
        gstin: '27AAACE6641E1ZV',
        email: 'Nitin.Singare@exide.co.in',
        phone: '020-27472000',
        destination: 'PUNE',
        mobile: '7040318917',
        class1: 'OEM Client'
      },
      {
        code: 'C0010',
        name: 'JAYAM TECHNO PLASTICS PVT LTD',
        shortName: 'JTPPL-BANGALORE',
        address: '#87/2 Near Ganesha Temple Thigalarapalya Peenya Post Bangalore-560058',
        contactPerson: 'K. Ramanathan',
        tradeTerm: 'Ex Work',
        paymentTerms: 'Net 60 Days',
        gstin: '29AAFCJ7043N1Z0',
        email: 'jayamtech@peenya.com',
        phone: '080-28394420',
        destination: 'BANGALORE',
        mobile: '9448012345',
        class1: 'Subcontractor'
      },
      {
        code: 'C0016',
        name: 'PURFLUX ENGINE SYSTEMS INDIA PRIVATE LIMITED',
        shortName: 'PURFLUX-BANGALORE',
        address: 'Plot No 218 Sy No 19 20 21 Kiadb Industrial Area Bommasandra Bangalore-560099',
        contactPerson: 'V. Suresh',
        tradeTerm: 'Ex Work',
        paymentTerms: 'Net 60 Days',
        gstin: '29AABCS8891P1ZK',
        email: 'purchase@purflux.in',
        phone: '080-27832100',
        destination: 'BANGALORE',
        mobile: '9845098765',
        class1: 'Tier-1 Auto'
      }
    ],
    summary: {
      totalSuppliers: 5,
      activeSuppliers: 5,
      gstinCompliant: 5,
      creditTermsEnforced: '100%'
    }
  },

  // 17. Customers Directory (RPTM0401T01)
  'RPTM0401T01': {
    rows: [
      {
        code: 'C0001',
        name: 'APJ TECHNOPLAST PRIVATE LIMITED',
        shortName: 'APJ',
        address: 'Sy No 405 400/1C 408/2 Denkanikottai Taluk Kempatti Village Madagondapalli Krishnagiri - 635114',
        phone: '04347-234567',
        destination: 'Hosur',
        state: 'Tamil Nadu',
        gstin: '33AAXCA7484J1ZX',
        paymentTerms: 'Net 45 Days',
        tradeTerm: 'Ex Work',
        agent: 'Direct',
        class1: 'Industrial',
        priceGroup: 'PG-A',
        discountGroup: 'DG-0',
        contactPerson: 'A. Jayachandran',
        mobile: '9443210987',
        email: 'apjtechno@gmail.com',
        status: 'ACTIVE',
        createdOn: '24/03/2025'
      },
      {
        code: 'C0002',
        name: 'DELUXE RECYCLING INDIA PRIVATE LIMITED',
        shortName: 'DELUXE AUTO',
        address: 'Survey No 42/5 Unnamed Road Bengaluru - 560074',
        phone: '080-23456789',
        destination: 'BANGALORE',
        state: 'Karnataka',
        gstin: '29AAACD8909N1Z2',
        paymentTerms: 'Net 45 Days',
        tradeTerm: 'Ex Work',
        agent: 'Direct',
        class1: 'Automotive',
        priceGroup: 'PG-B',
        discountGroup: 'DG-5',
        contactPerson: 'K. Rajesh',
        mobile: '9047650266',
        email: 'deluxehosur@gmail.com',
        status: 'ACTIVE',
        createdOn: '25/03/2025'
      }
    ],
    summary: {
      totalCustomers: 2,
      activeCustomers: 2,
      creditLimitAssigned: '₹45,00,000',
      avgDSO: '38 Days'
    }
  },

  // 18. Item Price List (RAPM1101A01T01)
  'RAPM1101A01T01': {
    rows: [
      {
        sNo: 1,
        itemCode: '88VENT',
        description: '88 Vent Chamber(White)',
        qtyPerUp: '1 NOS',
        unitPrice: 0.20,
        effectiveFrom: '01/04/2024'
      },
      {
        sNo: 2,
        itemCode: 'G-ABS-BLK',
        description: 'ABS BLACK (S) MOLDING COMPOUND',
        qtyPerUp: '1 KGS',
        unitPrice: 165.00,
        effectiveFrom: '01/04/2024'
      },
      {
        sNo: 3,
        itemCode: 'G-APPC-HC4001BK',
        description: 'APPCOM HC4001 BK GRANULES',
        qtyPerUp: '1 KGS',
        unitPrice: 112.50,
        effectiveFrom: '01/05/2024'
      },
      {
        sNo: 4,
        itemCode: 'G-CELCON-M90-44',
        description: 'CELCON (N) DURACON M90-44',
        qtyPerUp: '1 KGS',
        unitPrice: 285.00,
        effectiveFrom: '15/06/2024'
      },
      {
        sNo: 5,
        itemCode: 'G-EXIDELG-PPR200',
        description: 'PP -R200 EXIDELG COMPOUND',
        qtyPerUp: '1 KGS',
        unitPrice: 118.00,
        effectiveFrom: '01/04/2024'
      },
      {
        sNo: 6,
        itemCode: 'G-HC1020-UV-BLK',
        description: 'APPCOM TALC PP 20% 1020 BK UV HC1020 BK UV',
        qtyPerUp: '1 KGS',
        unitPrice: 93.37,
        effectiveFrom: '01/08/2024'
      },
      {
        sNo: 7,
        itemCode: 'G-MB-9002L-BLK',
        description: 'MASTER BATCH VB BLACK 9002 L',
        qtyPerUp: '1 KGS',
        unitPrice: 190.00,
        effectiveFrom: '01/04/2024'
      },
      {
        sNo: 8,
        itemCode: 'G-PPCP-HIGH-MFI-BLK',
        description: 'PPCP BLACK HIGH MFI JET BLACK',
        qtyPerUp: '1 KGS',
        unitPrice: 114.50,
        effectiveFrom: '01/07/2024'
      },
      {
        sNo: 9,
        itemCode: 'CON-010',
        description: 'PLAIN STICKER RH',
        qtyPerUp: '1 NOS',
        unitPrice: 12.50,
        effectiveFrom: '01/04/2024'
      },
      {
        sNo: 10,
        itemCode: 'CON-015',
        description: 'COLOUR BANIAN WASTE',
        qtyPerUp: '1 KGS',
        unitPrice: 45.00,
        effectiveFrom: '01/04/2024'
      }
    ],
    summary: {
      totalItems: 10,
      avgUnitPrice: 113.61,
      currency: 'INR',
      effectiveRange: '2024 - 2026'
    }
  }
};

