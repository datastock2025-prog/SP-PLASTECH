import {
  MonthlyPlanOrder,
  OrderRelationship,
  PlasticSalesOrder,
  FgBatchStock,
  FgPickList,
  DeliveryNoteChallan,
  EInvoiceRecord,
  EWayBillRecord,
  ConsolidatedEwbRecord,
  GatePassRecord,
  ComplianceExceptionRecord,
} from '../types/salesOrderDeliveryTypes';

// Initial Monthly Plan Orders (Live data only)
export const INITIAL_MONTHLY_PLANS: MonthlyPlanOrder[] = [];

// Order Relationships (Manual Mapping between Daily Orders and Monthly Plans)
export const INITIAL_ORDER_RELATIONSHIPS: OrderRelationship[] = [];

// Helper function to map a Monthly Plan Order to a PlasticSalesOrder in SO Register with sequential SO-XXXX number
export const mapMonthlyPlanToSalesOrder = (plan: MonthlyPlanOrder, customSoId?: string): PlasticSalesOrder => {
  const isPimpri = plan.plant?.includes('Pimpri') || plan.plant?.includes('Plant 1');
  const city = isPimpri ? 'Pune' : 'Chakan';
  // Rule #12 / Rule #14 (Single Source of Truth): the plan value already carries the
  // admin-governed tax; never fabricate a total from a hardcoded 1.18 multiplier.
  const deliveredVal = Math.round(((plan.totalDailySuppliedQty || 0) / (plan.totalPlannedQty || 1)) * (plan.totalPlannedValue || 0));
  const remainingVal = Math.round(((plan.remainingPlanQty || 0) / (plan.totalPlannedQty || 1)) * (plan.totalPlannedValue || 0));
  const isFullyDelivered = (plan.remainingPlanQty || 0) <= 0 && (plan.totalDailySuppliedQty || 0) >= (plan.totalPlannedQty || 1);

  const planNum = plan.id ? plan.id.split('-').pop() || '1' : '1';
  const numericPart = parseInt(planNum, 10) || 1;
  const generatedId = customSoId || `SO-${5004 + numericPart}`;

  // Find customer PO reference if present in line items or generate clean PO reference
  const firstItemCode = plan.items && plan.items[0]?.customerItemCode ? plan.items[0].customerItemCode : '';
  const poPrefix = firstItemCode ? firstItemCode.split('-')[0] : (plan.customer ? plan.customer.split(' ')[0].toUpperCase() : 'CUST');
  const customerPoNumber = `PO-${poPrefix}-2026-90${numericPart}`;

  return {
    id: generatedId,
    orderType: 'Monthly Plan Order',
    customer: plan.customer || 'Customer',
    customerGstin: plan.customerGstin || '27AAACG0943A1ZX',
    customerPoNumber,
    customerPoDate: plan.createdDate || new Date().toISOString().slice(0, 10),
    orderDate: plan.createdDate || new Date().toISOString().slice(0, 10),
    requiredDeliveryDate: plan.createdDate ? `${plan.createdDate.slice(0, 7)}-30` : new Date().toISOString().slice(0, 10),
    monthlyPlanPeriod: plan.monthPeriod || 'Current Month',
    monthlyPlanRef: plan.id,
    linkType: 'Manually Mapped',
    salesperson: 'Central S&OP Demand Planning',
    currency: 'INR',
    paymentTerms: 'Net 30 Days',
    priceList: 'Central Price Master',
    plant: plan.plant || 'Plant 1 - Pimpri Auto-Hub',
    fgStore: plan.fgStore || 'FG-Automotive Cell',
    billingAddress: {
      line1: 'Corporate Headquarters / Central Works',
      city,
      state: 'Maharashtra',
      pincode: '411018',
      gstin: plan.customerGstin || '27AAACG0943A1ZX',
      placeOfSupply: '27-Maharashtra',
    },
    shippingAddress: {
      line1: 'Central Receiving Bay 1',
      city,
      state: 'Maharashtra',
      pincode: '411018',
      gstin: plan.customerGstin || '27AAACG0943A1ZX',
      dispatchPoint: `${plan.plant || 'Plant 1'} Dispatch Dock`,
    },
    status: isFullyDelivered ? 'Delivered' : 'Confirmed',
    creditStatus: 'Approved',
    creditLimit: 15000000,
    currentExposure: 0,
    availableCredit: 15000000,
    deliveryStatus: (plan.totalDailySuppliedQty || 0) > 0 ? (isFullyDelivered ? 'Fully Delivered' : 'Partially Delivered') : 'Not Started',
    invoiceStatus: (plan.totalDailySuppliedQty || 0) > 0 ? (isFullyDelivered ? 'Fully Invoiced' : 'Partially Invoiced') : 'Uninvoiced',
    eInvoiceStatus: 'Not Required',
    eWayBillStatus: 'Not Required',
    taxableAmount: plan.totalPlannedValue || 0,
    // Rule #12 / Rule #14 (Single Source of Truth): the tax split is admin-governed and arrives
    // from the plan; never fabricate a 9%/9% split or an 18% total from a hardcoded rate.
    cgstTotal: 0,
    sgstTotal: 0,
    igstTotal: 0,
    cessTotal: 0,
    freightAmount: 0,
    packingAmount: 0,
    totalOrderValue: Math.round(plan.totalPlannedValue || 0),
    deliveredValue: deliveredVal,
    invoicedValue: deliveredVal,
    remainingValue: remainingVal,
    transportMode: 'Road',
    transporterName: 'VRL Logistics Ltd',
    transporterGstin: '29AABCV1234F1Z1',
    incoterms: 'DAP - Delivered At Place',
    deliveryTerms: 'Monthly Schedule JIT Deliveries',
    packagingInstructions: 'Standard corrugated master cartons',
    eInvoiceRequired: true,
    eWayBillRequired: true,
    deliveryChallanAllowed: true,
    coaRequired: true,
    msdsRequired: false,
    batchTraceabilityRequired: true,
    lines: (plan.items || []).map((it, idx) => ({
      lineNumber: idx + 1,
      itemCode: it.itemCode,
      itemName: it.itemName,
      customerItemCode: it.customerItemCode,
      hsn: it.hsn || '39269099',
      orderedQty: it.plannedQty,
      allocatedQty: it.deliveredQty || 0,
      pickedQty: it.deliveredQty || 0,
      packedQty: it.deliveredQty || 0,
      deliveredQty: it.deliveredQty || 0,
      invoicedQty: it.invoicedQty || 0,
      remainingQty: it.remainingQty !== undefined ? it.remainingQty : Math.max(0, it.plannedQty - (it.deliveredQty || 0)),
      uom: it.uom || 'PCS',
      plant: it.plant || plan.plant || 'Plant 1 - Pimpri Auto-Hub',
      fgStore: it.fgStore || plan.fgStore || 'FG-Automotive Cell',
      requestedDeliveryDate: plan.createdDate ? `${plan.createdDate.slice(0, 7)}-30` : new Date().toISOString().slice(0, 10),
      availableStock: 10000,
      reservedStock: 0,
      shortageQty: 0,
      status: (it.remainingQty || 0) <= 0 ? 'Dispatched' : 'In Stock',
      unitPrice: it.rate || 50,
      discountPct: 0,
      taxableValue: (it.plannedQty || 0) * (it.rate || 50),
      // Rule #14 (Single Source of Truth): tax rate is admin-governed; do not
      // fabricate 18%. Left at 0 until the governed rate is applied server-side.
      gstRatePct: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      cessAmount: 0,
      totalValue: Math.round((it.plannedQty || 0) * (it.rate || 50)),
    })),
    auditTrail: plan.auditTrail || [
      { action: 'Monthly Master Plan Committed', user: 'Central S&OP Demand Planning', timestamp: new Date().toISOString().slice(0, 16).replace('T', ' ') }
    ],
  };
};

export const getNextSalesOrderNumber = (existingOrders: PlasticSalesOrder[]): string => {
  let maxNum = 5000;
  (existingOrders || []).forEach((o) => {
    const match = o.id.match(/\d+/g);
    if (match) {
      const n = parseInt(match[match.length - 1], 10);
      if (n > maxNum) maxNum = n;
    }
  });
  return `SO-${maxNum + 1}`;
};

// Sales Orders (Live data only)
export const INITIAL_PLASTIC_SALES_ORDERS: PlasticSalesOrder[] = [];

// FG Batches in Plant Stores (Live data only — sourced from warehouse stock API)
export const INITIAL_FG_BATCHES: FgBatchStock[] = [];

// Delivery Notes / Challans (Live data only)
export const INITIAL_DELIVERY_NOTES: DeliveryNoteChallan[] = [];

// Pick Lists (Live data only)
export const INITIAL_PICK_LISTS: FgPickList[] = [];

// E-Invoices (Live data only)
export const INITIAL_E_INVOICES: EInvoiceRecord[] = [];

// E-Way Bills (Live data only)
export const INITIAL_E_WAY_BILLS: EWayBillRecord[] = [];

// Consolidated E-Way Bills (Live data only)
export const INITIAL_CONSOLIDATED_EWBS: ConsolidatedEwbRecord[] = [];

// Gate Passes (Live data only)
export const INITIAL_GATE_PASSES: GatePassRecord[] = [];

// Compliance Exceptions (Live data only)
export const INITIAL_COMPLIANCE_EXCEPTIONS: ComplianceExceptionRecord[] = [];

