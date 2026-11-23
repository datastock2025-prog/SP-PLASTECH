import {
  SupplierMaster,
  PurchaseRequisition,
  RequestForQuotation,
  QuotationComparisonSession,
  ExtendedPurchaseOrder,
  GoodsReceiptNote,
  SupplierInvoiceRecord,
  SupplierReturnRecord,
  SupplierContractRecord,
  MrpPurchaseSuggestion,
  SupplierRiskItem,
  SupplierPriceListEntry,
} from '../types/procurement';
// Decoupled from static bundle per Platform Standards Spec
export const INITIAL_PROCUREMENT_SUPPLIERS: SupplierMaster[] = [];

// ----------------------------------------------------
// 2. PURCHASE REQUISITIONS (PR) DATA
// ----------------------------------------------------
export const addPurchaseRequisition = (newPr: PurchaseRequisition) => {
  INITIAL_PURCHASE_REQUISITIONS.unshift(newPr);
};

export const getStoredPRs = (): PurchaseRequisition[] => {
  return [];
};

// Live-API only: no seeded PR rows. Data is fetched via usePurchaseRequisitions().
export const INITIAL_PURCHASE_REQUISITIONS: PurchaseRequisition[] = [];

// ----------------------------------------------------
// 3. REQUEST FOR QUOTATION (RFQ) DATA
// ----------------------------------------------------
export const INITIAL_PROCUREMENT_RFQS: RequestForQuotation[] = [];

// ----------------------------------------------------
// 4. QUOTATION COMPARISON MATRIX DATA
// ----------------------------------------------------
export const INITIAL_QUOTATION_COMPARISONS: Record<string, QuotationComparisonSession> = {};

// ----------------------------------------------------
// 5. EXTENDED PURCHASE ORDERS (PO) DATA
// ----------------------------------------------------
export const INITIAL_EXTENDED_POS: ExtendedPurchaseOrder[] = [];

// ----------------------------------------------------
// 6. GOODS RECEIPT NOTE (GRN) DATA
// ----------------------------------------------------
export const INITIAL_PROCUREMENT_GRNS: GoodsReceiptNote[] = [];

// ----------------------------------------------------
// 7. SUPPLIER INVOICES & 3-WAY MATCH DATA
// ----------------------------------------------------
export const INITIAL_SUPPLIER_INVOICES: SupplierInvoiceRecord[] = [];

// ----------------------------------------------------
// 8. PURCHASE RETURNS (SUPPLIER RMA) DATA
// ----------------------------------------------------
export const INITIAL_PROCUREMENT_RETURNS: SupplierReturnRecord[] = [];

// ----------------------------------------------------
// 9. SUPPLIER CONTRACTS DATA
// ----------------------------------------------------
export const INITIAL_PROCUREMENT_CONTRACTS: SupplierContractRecord[] = [];

// ----------------------------------------------------
// 9b. SUPPLIER PRICE LISTS / INDEXED CONTRACT SCHEDULES
// ----------------------------------------------------
export const INITIAL_SUPPLIER_PRICE_LISTS: SupplierPriceListEntry[] = [];

// ----------------------------------------------------
// 10. MRP PURCHASE SUGGESTIONS DATA
// ----------------------------------------------------
export const INITIAL_MRP_SUGGESTIONS: MrpPurchaseSuggestion[] = [];

// ----------------------------------------------------
// 11. SUPPLIER RISK & COMPLIANCE DATA
// ----------------------------------------------------
export const INITIAL_SUPPLIER_RISKS: SupplierRiskItem[] = [];

// ----------------------------------------------------
// 12. PROCUREMENT SPEND & ANALYTICS METRICS
// ----------------------------------------------------
export const PROCUREMENT_SPEND_BY_CATEGORY = [
  { category: 'Virgin Polymer Resin (PP, HDPE, PET)', spend: 28450000, pct: 64.2, color: '#0F8B8D' },
  { category: 'Masterbatch & Color Concentrates', spend: 5200000, pct: 11.7, color: '#E8622C' },
  { category: 'Additives, Fillers & UV Stabilizers', spend: 3850000, pct: 8.7, color: '#6366F1' },
  { category: 'Packaging Materials (Boxes, Liners)', spend: 3100000, pct: 7.0, color: '#EC4899' },
  { category: 'Molds, Tooling & Core Pins', spend: 2150000, pct: 4.8, color: '#F59E0B' },
  { category: 'Machine Spare Parts & Maintenance', spend: 1100000, pct: 2.5, color: '#10B981' },
  { category: 'Logistics, Freight & Utilities', spend: 480000, pct: 1.1, color: '#8B5CF6' },
];

export const PROCUREMENT_MONTHLY_SPEND_TREND = [
  { month: 'Mar 2026', spend: 4120000, budget: 4500000, ppvPct: -1.2 },
  { month: 'Apr 2026', spend: 4380000, budget: 4500000, ppvPct: +0.4 },
  { month: 'May 2026', spend: 4620000, budget: 4800000, ppvPct: -0.8 },
  { month: 'Jun 2026', spend: 4850000, budget: 5000000, ppvPct: -1.5 },
  { month: 'Jul 2026', spend: 5120000, budget: 5200000, ppvPct: +1.1 },
  { month: 'Aug 2026 (MTD)', spend: 4420000, budget: 5500000, ppvPct: -0.9 },
];
