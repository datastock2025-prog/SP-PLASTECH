import {
  SalesOrder,
  SalesQuotation,
  SalesRma,
  SalesContract,
  Customer,
  CustomerInvoice,
  CustomerPayment,
} from '../types';

export interface PriceListEntry {
  id: string;
  name: string;
  customerOrGroup: string;
  itemOrGroup: string;
  currency: string;
  unitPrice: number;
  basePrice: number;
  discountPct: number;
  effectiveFrom: string;
  effectiveTo: string;
  moq: number;
  priority: 'Tier 1' | 'Tier 2' | 'Tier 3' | 'Contract';
  status: 'active' | 'expired' | 'draft';
  freightIncluded: boolean;
  packagingIncluded: boolean;
  marginFloorPct: number;
  requiresApproval: boolean;
}

export interface VolumeBracket {
  fromQty: number;
  toQty: number;
  unitPrice: number;
  discountPct: number;
  uom: string;
}

export interface RebateProgram {
  id: string;
  name: string;
  customer: string;
  productGroup: string;
  volumeTarget: number;
  rebatePct: number;
  currentVolume: number;
  accruedRebate: number;
  validity: string;
  status: 'active' | 'achieved' | 'expired';
}

export interface CreditExposure {
  customerCode: string;
  customerName: string;
  creditLimit: number;
  currentBalance: number;
  openOrdersValue: number;
  availableCredit: number;
  overdueAmount: number;
  riskRating: 'AAA' | 'AA' | 'A' | 'BBB' | 'High Risk';
  paymentBehavior: 'Prompt' | 'Normal' | 'Slow 15d' | 'Chronic Overdue';
  lastPaymentDate: string;
  creditStatus: 'good_standing' | 'near_limit' | 'over_limit' | 'credit_blocked' | 'under_review' | 'default';
  reviewDueDate: string;
  segment?: string;
}

export interface BillingRecord {
  id: string;
  soId: string;
  customer: string;
  deliveryNote: string;
  deliveryDate: string;
  deliveredQty: number;
  deliveredValue: number;
  invoiceStatus: 'not_billed' | 'ready_to_bill' | 'invoice_requested' | 'partially_invoiced' | 'invoiced' | 'paid' | 'overdue' | 'disputed';
  invoiceId?: string;
  invoiceDate?: string;
  dueDate?: string;
  paymentStatus: 'unpaid' | 'partially_paid' | 'paid' | 'overdue';
  hasCOA: boolean;
  hasPOD: boolean;
}

export interface BackorderRecord {
  id: string;
  soId: string;
  customer: string;
  item: string;
  itemName: string;
  orderedQty: number;
  allocatedQty: number;
  shortageQty: number;
  uom: string;
  requestedDate: string;
  feasibleDate: string;
  supplySource: 'available_stock' | 'incoming_po' | 'incoming_production' | 'wh_transfer' | 'substitute_resin';
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  status: 'open' | 'partially_allocated' | 'fully_allocated' | 'awaiting_production' | 'awaiting_purchase' | 'customer_confirmed';
  notes: string;
}

export interface SalesForecastRecord {
  id: string;
  customer: string;
  item: string;
  category: 'Raw Resin' | 'Masterbatch' | 'Additives' | 'Regrind' | 'Finished Goods' | 'Packaging';
  forecastMonth: string;
  forecastQty: number;
  actualOrderQty: number;
  actualDeliveredQty: number;
  uom: string;
  varianceQty: number;
  variancePct: number;
  accuracyPct: number;
  status: 'Draft' | 'Submitted' | 'Approved' | 'Locked' | 'Closed';
}

export interface CustomerComplaint {
  id: string;
  customer: string;
  date: string;
  product: string;
  batch: string;
  issue: string;
  status: 'Investigating' | 'CAPA Initiated' | 'Resolved' | 'Closed';
  ncrRef?: string;
}

// ----------------------------------------------------
// EXTENDED CUSTOMERS WITH 360 METRICS
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_CUSTOMERS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_CUSTOMERS: Customer[] = [];

// ----------------------------------------------------
// SALES BLANKET CONTRACTS & RATE AGREEMENTS
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_CONTRACTS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_CONTRACTS: SalesContract[] = [];

// ----------------------------------------------------
// EXTENDED QUOTATIONS WITH PLASTIC MFG ATTRIBUTES
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_QUOTATIONS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_QUOTATIONS: SalesQuotation[] = [];

// ----------------------------------------------------
// EXTENDED SALES ORDERS WITH FULL INTEGRATION
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_ORDERS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_ORDERS: SalesOrder[] = [];

// ----------------------------------------------------
// PRICE LISTS & SIMULATOR DATA
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_PRICE_LISTS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_PRICE_LISTS: PriceListEntry[] = [];

// Rule #14 (Single Source of Truth): SALES_REBATES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_REBATES: RebateProgram[] = [];

// ----------------------------------------------------
// CUSTOMER CREDIT EXPOSURE RECORDS
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): CUSTOMER_CREDIT_EXPOSURES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const CUSTOMER_CREDIT_EXPOSURES: CreditExposure[] = [];

// ----------------------------------------------------
// BILLING / INVOICE REQUESTS
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_BILLING_RECORDS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_BILLING_RECORDS: BillingRecord[] = [];

// ----------------------------------------------------
// BACKORDERS & STOCK ALLOCATIONS
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_BACKORDERS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_BACKORDERS: BackorderRecord[] = [];

// ----------------------------------------------------
// SALES FORECAST VS ACTUAL DATA
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): SALES_FORECAST_DATA is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const SALES_FORECAST_DATA: SalesForecastRecord[] = [];

// ----------------------------------------------------
// CUSTOMER COMPLAINTS / NCR LINKAGES
// ----------------------------------------------------
// Rule #14 (Single Source of Truth): CUSTOMER_COMPLAINTS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const CUSTOMER_COMPLAINTS: CustomerComplaint[] = [];
