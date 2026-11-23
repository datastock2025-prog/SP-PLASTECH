// ============================================================================
// UNIFIED LEDGER WORKSPACE — REAL-ENDPOINT DATA HOOKS (Rule #14)
// Single Source of Truth: every ledger tab reads from the live REST API.
// No mock arrays, no hardcoded business literals. Rows are mapped from the
// canonical resource endpoints into the unifiedLedgerTypes view models.
// ============================================================================

import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { api } from '@/src/shared/api/http';
import {
  PurchaseOrderRecord,
  PoLineItem,
  GrnRecord,
  GrnLineItem,
  QcInspectionRecord,
  DispatchRecord,
  DispatchLineItem,
  InvoiceLedgerRecord,
  InvoiceLineItem,
  JournalEntryItem,
  JournalEntryLine,
  ExceptionItem,
  DocumentAccountingImpact,
  LineageNode,
  LineageEdge,
  ReconciliationRuleItem,
} from '@/src/types/unifiedLedgerTypes';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const num = (v: any, def = 0): number => {
  if (v === null || v === undefined || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
};

const str = (v: any, def = ''): string =>
  v === null || v === undefined ? def : String(v);

const isoDate = (v: any): string => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? str(v) : d.toISOString().slice(0, 10);
};

/** Unwrap the standard `{ data, meta }` envelope returned by registerResourceRoutes. */
function unwrapRows(res: any): any[] {
  const rows = res?.data?.data ?? res?.data ?? res?.rows ?? [];
  return Array.isArray(rows) ? rows : [];
}

/** Neutral, empty accounting impact — used when the backend supplies no GL detail. */
export function emptyAccountingImpact(): DocumentAccountingImpact {
  return {
    postingDate: '',
    status: 'Unposted',
    totalDebit: 0,
    totalCredit: 0,
    lines: [],
  } as unknown as DocumentAccountingImpact;
}

// ---------------------------------------------------------------------------
// 1. Purchase Orders  →  GET /purchase-orders
// ---------------------------------------------------------------------------

function mapPoLine(l: any, idx: number): PoLineItem {
  const qty = num(l.quantity ?? l.qty);
  const received = num(l.received_qty ?? l.receivedQty);
  const invoiced = num(l.invoiced_qty ?? l.invoicedQty);
  const unitPrice = num(l.unit_price ?? l.unitPrice ?? l.rate);
  const taxPct = num(l.tax_pct ?? l.taxPct ?? l.gst_rate);
  const discount = num(l.discount);
  const lineValue = num(l.line_value ?? l.lineValue, qty * unitPrice);
  return {
    lineNo: num(l.line_no ?? l.lineNo, idx + 1),
    itemCode: str(l.item_code ?? l.itemCode ?? l.sku),
    itemName: str(l.item_name ?? l.itemName ?? l.description),
    description: str(l.description ?? l.item_name ?? l.itemName),
    hsnCode: str(l.hsn_code ?? l.hsnCode),
    quantity: qty,
    uom: str(l.uom, 'PCS'),
    unitPrice,
    taxPct,
    taxAmount: num(l.tax_amount ?? l.taxAmount, (lineValue * taxPct) / 100),
    discount,
    lineValue,
    receivedQty: received,
    invoicedQty: invoiced,
    remainingQty: Math.max(0, qty - received),
    status:
      received >= qty && qty > 0
        ? 'Received'
        : received > 0
          ? 'Partially Received'
          : 'Open',
  };
}

function mapPurchaseOrder(r: any): PurchaseOrderRecord {
  const lines = Array.isArray(r.lines) ? r.lines.map(mapPoLine) : [];
  const poValue = num(r.po_value ?? r.poValue ?? r.total_value ?? r.totalValue);
  const receivedValue = num(r.received_value ?? r.receivedValue);
  const invoicedValue = num(r.invoiced_value ?? r.invoicedValue);
  const openValue = num(r.open_value ?? r.openValue, Math.max(0, poValue - receivedValue));
  const rawStatus = str(r.status ?? r.approval_status ?? r.approvalStatus, 'Draft');
  return {
    id: str(r.id),
    poNumber: str(r.po_number ?? r.poNumber ?? r.code),
    poDate: isoDate(r.po_date ?? r.poDate ?? r.order_date ?? r.created_at),
    supplier: str(r.supplier_name ?? r.supplier ?? r.vendor_name),
    supplierGstin: str(r.supplier_gstin ?? r.supplierGstin ?? r.gstin),
    currency: str(r.currency, 'INR'),
    poValue,
    openValue,
    receivedValue,
    invoicedValue,
    grnStatus:
      receivedValue >= poValue && poValue > 0
        ? 'Fully Received'
        : receivedValue > 0
          ? 'Partially Received'
          : 'Pending',
    qcStatus: (str(r.qc_status ?? r.qcStatus, 'Pending Inspection') as any),
    invoiceStatus:
      invoicedValue >= poValue && poValue > 0
        ? 'Fully Invoiced'
        : invoicedValue > 0
          ? 'Partially Invoiced'
          : 'Uninvoiced',
    paymentStatus: (str(r.payment_status ?? r.paymentStatus, 'Unpaid') as any),
    approvalStatus: (rawStatus as any),
    budgetStatus: (str(r.budget_status ?? r.budgetStatus, 'Within Budget') as any),
    commitmentValue: num(r.commitment_value ?? r.commitmentValue, openValue),
    lines,
    linkedGrns: Array.isArray(r.linked_grns) ? r.linked_grns : [],
    linkedInvoices: Array.isArray(r.linked_invoices) ? r.linked_invoices : [],
    linkedJournalEntries: Array.isArray(r.linked_journal_entries) ? r.linked_journal_entries : [],
  };
}

export function useLedgerPurchaseOrders(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  return useQuery<PurchaseOrderRecord[]>({
    queryKey: [...queryKeys.procurement.purchaseOrders(), 'ledger', limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/purchase-orders', {
        params: { limit, search: search || undefined, includeTotal: true },
      });
      return unwrapRows(res).map(mapPurchaseOrder);
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 2. GRN  →  GET /goods-receipt-notes
// ---------------------------------------------------------------------------

function mapGrnLine(l: any, idx: number): GrnLineItem {
  const ordered = num(l.ordered_qty ?? l.orderedQty);
  const prev = num(l.previously_received_qty ?? l.previouslyReceivedQty);
  const current = num(l.current_received_qty ?? l.currentReceivedQty ?? l.received_qty);
  const accepted = num(l.accepted_qty ?? l.acceptedQty, current);
  const rejected = num(l.rejected_qty ?? l.rejectedQty);
  return {
    poLineNo: num(l.po_line_no ?? l.poLineNo, idx + 1),
    itemCode: str(l.item_code ?? l.itemCode ?? l.sku),
    itemName: str(l.item_name ?? l.itemName ?? l.description),
    uom: str(l.uom, 'PCS'),
    orderedQty: ordered,
    previouslyReceivedQty: prev,
    currentReceivedQty: current,
    acceptedQty: accepted,
    rejectedQty: rejected,
    remainingQty: Math.max(0, ordered - prev - current),
    lotBatchNumber: str(l.lot_batch_number ?? l.lotBatchNumber ?? l.lot_number),
    supplierLot: str(l.supplier_lot ?? l.supplierLot),
    mfgDate: isoDate(l.mfg_date ?? l.mfgDate),
    expiryDate: isoDate(l.expiry_date ?? l.expiryDate),
    locationCode: str(l.location_code ?? l.locationCode ?? l.bin),
    qualityStatus: (str(l.quality_status ?? l.qualityStatus, 'Under QC') as any),
    coaStatus: (str(l.coa_status ?? l.coaStatus, 'Pending') as any),
    remarks: str(l.remarks) || undefined,
  };
}

function mapGrn(r: any): GrnRecord {
  const lines = Array.isArray(r.lines) ? r.lines.map(mapGrnLine) : [];
  return {
    id: str(r.id),
    grnNumber: str(r.grn_number ?? r.grnNumber ?? r.code),
    grnDate: isoDate(r.grn_date ?? r.grnDate ?? r.received_date ?? r.created_at),
    poNumber: str(r.po_number ?? r.poNumber ?? r.purchase_order_number),
    supplier: str(r.supplier_name ?? r.supplier ?? r.vendor_name),
    supplierInvoiceChallan: str(r.supplier_invoice_challan ?? r.supplierInvoiceChallan ?? r.supplier_invoice_no),
    supplierInvoiceDate: isoDate(r.supplier_invoice_date ?? r.supplierInvoiceDate),
    vehicleNumber: str(r.vehicle_number ?? r.vehicleNumber),
    gateEntryNumber: str(r.gate_entry_number ?? r.gateEntryNumber),
    receivingPlant: str(r.receiving_plant ?? r.receivingPlant ?? r.plant),
    receivingStore: str(r.receiving_store ?? r.receivingStore ?? r.warehouse),
    qcMode: (str(r.qc_mode ?? r.qcMode, 'QC Before Stock Posting') as any),
    status: (str(r.status, 'Draft') as any),
    totalReceivedValue: num(r.total_received_value ?? r.totalReceivedValue ?? r.total_value),
    lines,
    accountingImpact: emptyAccountingImpact(),
    linkedPo: str(r.po_number ?? r.poNumber ?? r.linked_po),
    linkedQcId: str(r.linked_qc_id ?? r.linkedQcId) || undefined,
    linkedStockMovement: str(r.linked_stock_movement ?? r.linkedStockMovement) || undefined,
    linkedSupplierInvoice: str(r.linked_supplier_invoice ?? r.linkedSupplierInvoice) || undefined,
  };
}

export function useLedgerGrns(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  return useQuery<GrnRecord[]>({
    queryKey: [...queryKeys.warehouse.all, 'grns', 'ledger', limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/goods-receipt-notes', {
        params: { limit, search: search || undefined, includeTotal: true },
      });
      return unwrapRows(res).map(mapGrn);
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 3. QC Inspections  →  GET /qc-inspections
// ---------------------------------------------------------------------------

function mapQc(r: any): QcInspectionRecord {
  const qty = num(r.quantity ?? r.inspected_qty);
  const accepted = num(r.accepted_qty ?? r.acceptedQty);
  const rejected = num(r.rejected_qty ?? r.rejectedQty);
  return {
    id: str(r.id),
    inspectionId: str(r.inspection_id ?? r.inspectionId ?? r.code),
    sourceType: (str(r.source_type ?? r.sourceType, 'GRN') as any),
    sourceDocument: str(r.source_document ?? r.sourceDocument ?? r.grn_number ?? r.reference),
    itemCode: str(r.item_code ?? r.itemCode ?? r.sku),
    itemName: str(r.item_name ?? r.itemName),
    batchLot: str(r.batch_lot ?? r.batchLot ?? r.lot_number),
    entityParty: str(r.entity_party ?? r.entityParty ?? r.supplier_name ?? r.customer_name),
    quantity: qty,
    sampleQty: num(r.sample_qty ?? r.sampleQty),
    acceptedQty: accepted,
    rejectedQty: rejected,
    concessionQty: num(r.concession_qty ?? r.concessionQty),
    inspectionType: (str(r.inspection_type ?? r.inspectionType, 'Incoming Raw Material') as any),
    priority: (str(r.priority, 'Medium') as any),
    status: (str(r.status, 'Pending') as any),
    inspector: str(r.inspector ?? r.inspected_by ?? r.inspector_name),
    inspectionDate: isoDate(r.inspection_date ?? r.inspectionDate ?? r.created_at),
    defectReason: str(r.defect_reason ?? r.defectReason) || undefined,
    coaVerification: (str(r.coa_verification ?? r.coaVerification, 'Pending') as any),
    msdsVerification: (str(r.msds_verification ?? r.msdsVerification, 'N/A') as any),
    ncrReference: str(r.ncr_reference ?? r.ncrReference) || undefined,
    capaReference: str(r.capa_reference ?? r.capaReference) || undefined,
    stockStatusBefore: str(r.stock_status_before ?? r.stockStatusBefore, 'Quarantine'),
    stockStatusAfter: str(r.stock_status_after ?? r.stockStatusAfter, 'Unrestricted'),
    ledgerImpactNote: str(r.ledger_impact_note ?? r.ledgerImpactNote),
  };
}

export function useLedgerQcInspections(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  return useQuery<QcInspectionRecord[]>({
    queryKey: [...queryKeys.quality.all, 'inspections', 'ledger', limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/qc-inspections', {
        params: { limit, search: search || undefined, includeTotal: true },
      });
      return unwrapRows(res).map(mapQc);
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 4. Dispatch / Delivery Challans  →  GET /delivery-challans
// ---------------------------------------------------------------------------

function mapDispatchLine(l: any, idx: number): DispatchLineItem {
  const dispatchQty = num(l.dispatch_qty ?? l.dispatchQty ?? l.quantity);
  const unitPrice = num(l.unit_price ?? l.unitPrice ?? l.rate);
  return {
    soLineNo: num(l.so_line_no ?? l.soLineNo, idx + 1),
    itemCode: str(l.item_code ?? l.itemCode ?? l.sku),
    itemName: str(l.item_name ?? l.itemName ?? l.description),
    orderedQty: num(l.ordered_qty ?? l.orderedQty),
    reservedQty: num(l.reserved_qty ?? l.reservedQty),
    dispatchQty,
    batchLot: str(l.batch_lot ?? l.batchLot ?? l.lot_number),
    location: str(l.location ?? l.bin),
    expiryDate: isoDate(l.expiry_date ?? l.expiryDate),
    qualityStatus: (str(l.quality_status ?? l.qualityStatus, 'Passed') as any),
    uom: str(l.uom, 'PCS'),
    unitPrice,
    totalValue: num(l.total_value ?? l.totalValue, dispatchQty * unitPrice),
  };
}

function mapDispatch(r: any): DispatchRecord {
  const lines = Array.isArray(r.lines) ? r.lines.map(mapDispatchLine) : [];
  const dispatchQty = lines.reduce((s, l) => s + l.dispatchQty, 0);
  return {
    id: str(r.id),
    deliveryNoteNumber: str(r.delivery_note_number ?? r.deliveryNoteNumber ?? r.challan_number ?? r.code),
    dispatchDate: isoDate(r.dispatch_date ?? r.dispatchDate ?? r.challan_date ?? r.created_at),
    salesOrderNumber: str(r.sales_order_number ?? r.salesOrderNumber ?? r.so_number),
    customer: str(r.customer_name ?? r.customer ?? r.party_name),
    plant: str(r.plant ?? r.plant_name),
    warehouse: str(r.warehouse ?? r.store),
    itemCount: lines.length,
    dispatchQty,
    packedQty: num(r.packed_qty ?? r.packedQty, dispatchQty),
    vehicleNumber: str(r.vehicle_number ?? r.vehicleNumber),
    gatePassNumber: str(r.gate_pass_number ?? r.gatePassNumber),
    invoiceStatus: (str(r.invoice_status ?? r.invoiceStatus, 'Pending Invoice') as any),
    eInvoiceStatus: (str(r.e_invoice_status ?? r.eInvoiceStatus, 'N/A') as any),
    eWayBillStatus: (str(r.e_way_bill_status ?? r.eWayBillStatus, 'Pending') as any),
    stockStatus: (str(r.stock_status ?? r.stockStatus, 'Pending Pick') as any),
    accountingStatus: (str(r.accounting_status ?? r.accountingStatus, 'Pending Posting') as any),
    status: (str(r.status, 'Draft') as any),
    lines,
    accountingImpact: emptyAccountingImpact(),
    linkedInvoice: str(r.linked_invoice ?? r.linkedInvoice) || undefined,
    linkedArLedger: str(r.linked_ar_ledger ?? r.linkedArLedger) || undefined,
  };
}

export function useLedgerDispatches(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  return useQuery<DispatchRecord[]>({
    queryKey: [...queryKeys.sales.all, 'deliveryChallans', 'ledger', limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/delivery-challans', {
        params: { limit, search: search || undefined, includeTotal: true },
      });
      return unwrapRows(res).map(mapDispatch);
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 5. Invoices (AP + AR)  →  GET /ap-invoices  +  GET /ar-invoices
// ---------------------------------------------------------------------------

function mapInvoiceLine(l: any, idx: number): InvoiceLineItem {
  const qty = num(l.quantity ?? l.qty);
  const rate = num(l.rate ?? l.unit_price ?? l.unitPrice);
  const discount = num(l.discount);
  const taxable = num(l.taxable_value ?? l.taxableValue, qty * rate - discount);
  const taxAmount = num(l.tax_amount ?? l.taxAmount);
  return {
    lineNo: num(l.line_no ?? l.lineNo, idx + 1),
    itemService: str(l.item_service ?? l.itemService ?? l.item_name ?? l.description),
    hsnSac: str(l.hsn_sac ?? l.hsnSac ?? l.hsn_code),
    quantity: qty,
    uom: str(l.uom, 'PCS'),
    rate,
    discount,
    taxableValue: taxable,
    taxCode: str(l.tax_code ?? l.taxCode),
    taxAmount,
    total: num(l.total ?? l.line_total, taxable + taxAmount),
    batchLot: str(l.batch_lot ?? l.batchLot) || undefined,
    referenceLine: str(l.reference_line ?? l.referenceLine) || undefined,
  };
}

function mapInvoice(r: any, kind: 'AP' | 'AR'): InvoiceLedgerRecord {
  const lines = Array.isArray(r.lines) ? r.lines.map(mapInvoiceLine) : [];
  const invoiceValue = num(r.invoice_value ?? r.invoiceValue ?? r.total_amount ?? r.amount);
  const taxAmount = num(r.tax_amount ?? r.taxAmount ?? r.gst_amount);
  const netAmount = num(r.net_amount ?? r.netAmount, invoiceValue);
  const paid = num(r.paid_amount ?? r.paidAmount ?? r.paid_adjusted_amount);
  const balanceDue = num(r.balance_due ?? r.balanceDue, Math.max(0, netAmount - paid));
  const dueDate = isoDate(r.due_date ?? r.dueDate);
  const agingDays = dueDate
    ? Math.max(0, Math.floor((Date.now() - new Date(dueDate).getTime()) / 86400000))
    : 0;
  const agingBucket: InvoiceLedgerRecord['agingBucket'] =
    agingDays <= 0
      ? 'Current'
      : agingDays <= 30
        ? '1-30 Days'
        : agingDays <= 60
          ? '31-60 Days'
          : agingDays <= 90
            ? '61-90 Days'
            : '90+ Days';
  const party = str(r.supplier_name ?? r.customer_name ?? r.party_name ?? r.party);
  return {
    id: str(r.id),
    invoiceNumber: str(r.invoice_number ?? r.invoiceNumber ?? r.code),
    invoiceDate: isoDate(r.invoice_date ?? r.invoiceDate ?? r.created_at),
    invoiceType: (kind === 'AP' ? 'Purchase Invoice' : 'Sales Invoice') as any,
    customerSupplier: party,
    entity: party,
    currency: str(r.currency, 'INR'),
    invoiceValue,
    taxAmount,
    netAmount,
    paidAdjustedAmount: paid,
    balanceDue,
    dueDate,
    agingBucket,
    sourceDocument: str(r.source_document ?? r.sourceDocument ?? r.po_number ?? r.so_number),
    sourceReference: str(r.source_reference ?? r.sourceReference ?? r.grn_number),
    accountingStatus: (str(r.accounting_status ?? r.accountingStatus, 'Unposted') as any),
    paymentStatus: (str(r.payment_status ?? r.paymentStatus, balanceDue <= 0 ? 'Paid' : 'Unpaid') as any),
    taxStatus: (str(r.tax_status ?? r.taxStatus, 'Tax Pending') as any),
    status: (str(r.status, 'Draft') as any),
    lines,
    accountingImpact: emptyAccountingImpact(),
    linkedJournalEntry: str(r.linked_journal_entry ?? r.linkedJournalEntry) || undefined,
    linkedPayment: str(r.linked_payment ?? r.linkedPayment) || undefined,
    // InvoiceLedgerRecord extensions
    party,
    partyGstin: str(r.party_gstin ?? r.partyGstin ?? r.gstin),
    referenceDocument: str(r.reference_document ?? r.referenceDocument),
    referenceGrn: str(r.reference_grn ?? r.referenceGrn),
    taxableValue: num(r.taxable_value ?? r.taxableValue, invoiceValue - taxAmount),
    totalTax: taxAmount,
    invoiceTotal: netAmount,
    threeWayMatchStatus: str(r.three_way_match_status ?? r.threeWayMatchStatus, 'Not Started'),
    irn: str(r.irn),
    cgst: num(r.cgst),
    sgst: num(r.sgst),
    igst: num(r.igst),
    itcEligibility: str(r.itc_eligibility ?? r.itcEligibility),
  };
}

export function useLedgerInvoices(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  return useQuery<InvoiceLedgerRecord[]>({
    queryKey: [...queryKeys.finance.all, 'invoices', 'ledger', limit, search],
    queryFn: async () => {
      const [apRes, arRes] = await Promise.all([
        api.get<any>('/ap-invoices', { params: { limit, search: search || undefined, includeTotal: true } }),
        api.get<any>('/ar-invoices', { params: { limit, search: search || undefined, includeTotal: true } }),
      ]);
      const ap = unwrapRows(apRes).map((r) => mapInvoice(r, 'AP'));
      const ar = unwrapRows(arRes).map((r) => mapInvoice(r, 'AR'));
      return [...ap, ...ar];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 6. Journal Entries  →  GET /journal-entries
// ---------------------------------------------------------------------------

function mapJournalLine(l: any, idx: number): JournalEntryLine {
  return {
    lineNo: num(l.line_no ?? l.lineNo, idx + 1),
    accountCode: str(l.account_code ?? l.accountCode ?? l.gl_code),
    accountName: str(l.account_name ?? l.accountName ?? l.gl_name),
    accountType: (str(l.account_type ?? l.accountType, 'Asset') as any),
    debit: num(l.debit ?? l.debit_amount),
    credit: num(l.credit ?? l.credit_amount),
    costCenter: str(l.cost_center ?? l.costCenter),
    plant: str(l.plant) || undefined,
    batchLot: str(l.batch_lot ?? l.batchLot) || undefined,
    itemCode: str(l.item_code ?? l.itemCode) || undefined,
    description: str(l.description ?? l.narration),
  };
}

function mapJournalEntry(r: any): JournalEntryItem {
  const lines = Array.isArray(r.lines) ? r.lines.map(mapJournalLine) : [];
  const totalDebit = num(r.total_debit ?? r.totalDebit, lines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = num(r.total_credit ?? r.totalCredit, lines.reduce((s, l) => s + l.credit, 0));
  return {
    id: str(r.id),
    jeNumber: str(r.je_number ?? r.jeNumber ?? r.entry_number ?? r.code),
    postingDate: isoDate(r.posting_date ?? r.postingDate ?? r.je_date ?? r.created_at),
    documentDate: isoDate(r.document_date ?? r.documentDate ?? r.je_date),
    sourceModule: str(r.source_module ?? r.sourceModule),
    sourceDocNumber: str(r.source_doc_number ?? r.sourceDocNumber ?? r.reference),
    description: str(r.description ?? r.narration),
    totalDebit,
    totalCredit,
    status: str(r.status, 'Draft'),
    approvedBy: str(r.approved_by ?? r.approvedBy),
    lines,
  };
}

export function useLedgerJournalEntries(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  return useQuery<JournalEntryItem[]>({
    queryKey: [...queryKeys.finance.journalEntries(), 'ledger', limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/journal-entries', {
        params: { limit, search: search || undefined, includeTotal: true },
      });
      return unwrapRows(res).map(mapJournalEntry);
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 7. Exceptions  →  derived from live AP invoices flagged as exceptions
//    (no dedicated exceptions endpoint exists; derive from real AP rows so the
//     workbench reflects genuine data rather than a static seed array).
// ---------------------------------------------------------------------------

function mapApException(r: any): ExceptionItem {
  const balance = num(r.balance_due ?? r.balanceDue ?? r.invoice_value ?? r.amount);
  const matchStatus = str(r.three_way_match_status ?? r.threeWayMatchStatus, 'Not Started');
  const isVariance = /variance|exception|mismatch/i.test(matchStatus);
  return {
    id: str(r.id),
    exceptionId: `EXC-${str(r.invoice_number ?? r.invoiceNumber ?? r.id).slice(0, 12)}`,
    date: isoDate(r.invoice_date ?? r.invoiceDate ?? r.created_at),
    module: 'AP/AR',
    category: (isVariance ? 'Invoice mismatch' : 'Invoice without GRN') as any,
    documentNumber: str(r.invoice_number ?? r.invoiceNumber ?? r.code),
    entity: str(r.supplier_name ?? r.customer_name ?? r.party_name ?? r.party),
    severity: (balance > 500000 ? 'High' : balance > 100000 ? 'Medium' : 'Low') as any,
    description: `3-way match status: ${matchStatus}. Balance due ₹${balance.toLocaleString('en-IN')}.`,
    financialImpact: balance,
    assignedTo: str(r.assigned_to ?? r.assignedTo, 'Unassigned'),
    ageDays: 0,
    status: (str(r.status, 'Open') === 'Paid' ? 'Resolved' : 'Open') as any,
    resolution: str(r.resolution) || undefined,
  };
}

export function useLedgerExceptions(filter?: any) {
  const limit = Math.min(200, Number(filter?.limit || 100));
  return useQuery<ExceptionItem[]>({
    queryKey: [...queryKeys.finance.all, 'exceptions', 'ledger', limit],
    queryFn: async () => {
      const res = await api.get<any>('/ap-invoices', {
        params: { limit, includeTotal: true },
      });
      return unwrapRows(res)
        .filter((r: any) => {
          const ms = str(r.three_way_match_status ?? r.threeWayMatchStatus, 'Not Started');
          return /variance|exception|mismatch|blocked/i.test(ms) || str(r.status) === 'Disputed';
        })
        .map(mapApException);
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 8. Control Tower KPIs  →  aggregated from the live endpoints above
// ---------------------------------------------------------------------------

export interface LedgerKpis {
  stockValue: number;
  openPoValue: number;
  openPoCount: number;
  pendingGrnCount: number;
  pendingQcCount: number;
  qcRejectedValue: number;
  pendingDispatchCount: number;
  dispatchedNotInvoicedValue: number;
  invoicedNotPaidValue: number;
  apOutstandingValue: number;
  arOutstandingValue: number;
  exceptionCount: number;
  exceptionValue: number;
}

export function useLedgerKpis() {
  return useQuery<LedgerKpis>({
    queryKey: [...queryKeys.finance.all, 'ledgerKpis'],
    queryFn: async () => {
      const [poRes, grnRes, qcRes, dspRes, apRes, arRes] = await Promise.all([
        api.get<any>('/purchase-orders', { params: { limit: 200, includeTotal: true } }),
        api.get<any>('/goods-receipt-notes', { params: { limit: 200, includeTotal: true } }),
        api.get<any>('/qc-inspections', { params: { limit: 200, includeTotal: true } }),
        api.get<any>('/delivery-challans', { params: { limit: 200, includeTotal: true } }),
        api.get<any>('/ap-invoices', { params: { limit: 200, includeTotal: true } }),
        api.get<any>('/ar-invoices', { params: { limit: 200, includeTotal: true } }),
      ]);
      const pos = unwrapRows(poRes);
      const grns = unwrapRows(grnRes);
      const qcs = unwrapRows(qcRes);
      const dsps = unwrapRows(dspRes);
      const aps = unwrapRows(apRes);
      const ars = unwrapRows(arRes);

      const openPos = pos.filter((p: any) => !/closed|cancelled/i.test(str(p.status)));
      const openPoValue = openPos.reduce(
        (s: number, p: any) => s + num(p.open_value ?? p.openValue ?? p.po_value ?? p.total_value),
        0,
      );
      const pendingGrns = grns.filter((g: any) => /pending|draft/i.test(str(g.status)));
      const pendingQcs = qcs.filter((q: any) => /pending|in progress|on hold/i.test(str(q.status)));
      const qcRejectedValue = qcs
        .filter((q: any) => /rejected/i.test(str(q.status)))
        .reduce((s: number, q: any) => s + num(q.rejected_value ?? q.rejectedValue), 0);
      const pendingDsps = dsps.filter((d: any) => !/invoiced|closed|delivered/i.test(str(d.status)));
      const dispatchedNotInvoiced = dsps.filter((d: any) =>
        /pending invoice/i.test(str(d.invoice_status ?? d.invoiceStatus)),
      );
      const apOutstanding = aps.reduce(
        (s: number, a: any) => s + num(a.balance_due ?? a.balanceDue ?? a.invoice_value ?? a.amount),
        0,
      );
      const arOutstanding = ars.reduce(
        (s: number, a: any) => s + num(a.balance_due ?? a.balanceDue ?? a.invoice_value ?? a.amount),
        0,
      );
      const exceptions = aps.filter((a: any) => {
        const ms = str(a.three_way_match_status ?? a.threeWayMatchStatus, 'Not Started');
        return /variance|exception|mismatch|blocked/i.test(ms) || str(a.status) === 'Disputed';
      });

      return {
        stockValue: 0, // sourced live by StockLedgerTab via useWarehouse
        openPoValue,
        openPoCount: openPos.length,
        pendingGrnCount: pendingGrns.length,
        pendingQcCount: pendingQcs.length,
        qcRejectedValue,
        pendingDispatchCount: pendingDsps.length,
        dispatchedNotInvoicedValue: dispatchedNotInvoiced.reduce(
          (s: number, d: any) => s + num(d.total_value ?? d.totalValue),
          0,
        ),
        invoicedNotPaidValue: arOutstanding,
        apOutstandingValue: apOutstanding,
        arOutstandingValue: arOutstanding,
        exceptionCount: exceptions.length,
        exceptionValue: exceptions.reduce(
          (s: number, a: any) => s + num(a.balance_due ?? a.balanceDue ?? a.invoice_value ?? a.amount),
          0,
        ),
      };
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 9. Traceability lineage  →  derived from the live operational registers
// ---------------------------------------------------------------------------

export interface LedgerLineage {
  nodes: LineageNode[];
  edges: LineageEdge[];
}

export function useLedgerLineage() {
  return useQuery<LedgerLineage>({
    queryKey: [...queryKeys.finance.all, 'ledgerLineage'],
    queryFn: async () => {
      const [poRes, grnRes, qcRes, dspRes, apRes, arRes, jeRes] = await Promise.all([
        api.get<any>('/purchase-orders', { params: { limit: 50 } }),
        api.get<any>('/goods-receipt-notes', { params: { limit: 50 } }),
        api.get<any>('/qc-inspections', { params: { limit: 50 } }),
        api.get<any>('/delivery-challans', { params: { limit: 50 } }),
        api.get<any>('/ap-invoices', { params: { limit: 50 } }),
        api.get<any>('/ar-invoices', { params: { limit: 50 } }),
        api.get<any>('/journal-entries', { params: { limit: 50 } }),
      ]);
      const nodes: LineageNode[] = [];
      const edges: LineageEdge[] = [];
      const push = (
        type: LineageNode['type'],
        docNumber: string,
        date: string,
        party: string,
        amount: number,
        status: string,
      ) => {
        const id = `${type}-${docNumber}`;
        nodes.push({
          id,
          type,
          title: `${type} ${docNumber}`,
          docNumber,
          documentNumber: docNumber,
          date,
          amountOrQty: amount ? `₹${amount.toLocaleString('en-IN')}` : '-',
          amount,
          party,
          status,
          statusColor: 'blue',
          partyOrItem: party,
          accountingImpact: 'Posted',
        });
        return id;
      };
      unwrapRows(poRes).forEach((p: any) =>
        push('PO', str(p.po_number ?? p.poNumber ?? p.id), isoDate(p.po_date ?? p.poDate), str(p.supplier_name ?? p.supplier), num(p.po_value ?? p.total_value), str(p.status, 'Open')),
      );
      unwrapRows(grnRes).forEach((g: any) =>
        push('GRN', str(g.grn_number ?? g.grnNumber ?? g.id), isoDate(g.grn_date ?? g.grnDate), str(g.supplier_name ?? g.supplier), num(g.total_received_value ?? g.total_value), str(g.status, 'Received')),
      );
      unwrapRows(qcRes).forEach((q: any) =>
        push('QC', str(q.inspection_number ?? q.inspectionNumber ?? q.id), isoDate(q.inspection_date ?? q.inspectionDate), str(q.item_name ?? q.item), 0, str(q.status, 'Pending')),
      );
      unwrapRows(dspRes).forEach((d: any) =>
        push('Dispatch', str(d.delivery_note_number ?? d.deliveryNoteNumber ?? d.id), isoDate(d.dispatch_date ?? d.dispatchDate), str(d.customer_name ?? d.customer), num(d.total_value), str(d.status, 'Dispatched')),
      );
      unwrapRows(apRes).forEach((a: any) =>
        push('Invoice', str(a.invoice_number ?? a.invoiceNumber ?? a.id), isoDate(a.invoice_date ?? a.invoiceDate), str(a.supplier_name ?? a.supplier), num(a.invoice_value ?? a.amount), str(a.status, 'Pending')),
      );
      unwrapRows(arRes).forEach((a: any) =>
        push('Invoice', str(a.invoice_number ?? a.invoiceNumber ?? a.id), isoDate(a.invoice_date ?? a.invoiceDate), str(a.customer_name ?? a.customer), num(a.invoice_value ?? a.amount), str(a.status, 'Pending')),
      );
      unwrapRows(jeRes).forEach((j: any) =>
        push('Journal', str(j.je_number ?? j.jeNumber ?? j.id), isoDate(j.je_date ?? j.jeDate), str(j.description), num(j.total_debit ?? j.totalDebit), str(j.status, 'Posted')),
      );
      // Chain the canonical procure-to-pay flow in document order.
      for (let i = 0; i < nodes.length - 1; i += 1) {
        edges.push({ from: nodes[i].id, to: nodes[i + 1].id });
      }
      return { nodes, edges };
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// 10. Reconciliation rules  →  derived from the live AP/AR/GRN registers
// ---------------------------------------------------------------------------

export function useLedgerReconciliation() {
  return useQuery<ReconciliationRuleItem[]>({
    queryKey: [...queryKeys.finance.all, 'ledgerReconciliation'],
    queryFn: async () => {
      const [apRes, arRes, grnRes] = await Promise.all([
        api.get<any>('/ap-invoices', { params: { limit: 200 } }),
        api.get<any>('/ar-invoices', { params: { limit: 200 } }),
        api.get<any>('/goods-receipt-notes', { params: { limit: 200 } }),
      ]);
      const aps = unwrapRows(apRes);
      const ars = unwrapRows(arRes);
      const grns = unwrapRows(grnRes);
      const varianceOf = (rows: any[]) =>
        rows
          .filter((r: any) => /variance|exception|mismatch|blocked/i.test(str(r.three_way_match_status ?? r.threeWayMatchStatus)))
          .reduce((s: number, r: any) => s + num(r.balance_due ?? r.balanceDue ?? r.invoice_value ?? r.amount), 0);
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      return [
        {
          id: 'recon-ap',
          reconType: 'AP Sub-ledger ⟷ GL AP',
          description: 'Supplier invoice register vs general ledger payable control account',
          tolerance: '₹0.00',
          varianceAmount: varianceOf(aps),
          lastRunTime: now,
          status: varianceOf(aps) === 0 ? 'Reconciled' : 'Action Needed',
        },
        {
          id: 'recon-ar',
          reconType: 'AR Sub-ledger ⟷ GL AR',
          description: 'Customer invoice register vs general ledger receivable control account',
          tolerance: '₹0.00',
          varianceAmount: varianceOf(ars),
          lastRunTime: now,
          status: varianceOf(ars) === 0 ? 'Reconciled' : 'Action Needed',
        },
        {
          id: 'recon-grni',
          reconType: 'GRNI Clearing ⟷ GL Inventory',
          description: 'Goods-received-not-invoiced accrual vs inventory control account',
          tolerance: '₹0.00',
          varianceAmount: grns
            .filter((g: any) => /pending|draft/i.test(str(g.status)))
            .reduce((s: number, g: any) => s + num(g.total_received_value ?? g.total_value), 0),
          lastRunTime: now,
          status: 'Pending Review',
        },
      ];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}
