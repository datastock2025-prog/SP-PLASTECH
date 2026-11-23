import type {
  ItemListRowBffDTO,
  BomListRowBffDTO,
  SalesOrderListRowBffDTO,
  PurchaseOrderListRowBffDTO,
  WarehouseStockListRowBffDTO,
  WorkOrderListRowBffDTO,
  JournalEntryListRowBffDTO,
} from '../contracts/index.js';

const toNum = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const toIso = (v: unknown): string | undefined => {
  if (!v) return undefined;
  if (v instanceof Date) return v.toISOString();
  return String(v);
};

// ============================================================================
// 1. MASTER DATA — ITEM LIST ROW VIEWMODEL FORMATTER
// Pre-computes stockHealth, marginPct, and canonical aliases on the server
// ============================================================================
export function formatItemListRow(raw: Record<string, any>): ItemListRowBffDTO {
  const stock = toNum(raw.stock, 0);
  const minStock = toNum(raw.minStock, 0);
  const maxStock = toNum(raw.maxStock, 0);
  const reorderPoint = toNum(raw.reorderPoint, minStock);
  const safetyStock = toNum(raw.safetyStock, minStock);
  const cost = toNum(raw.cost, 0);
  const sellingPrice = toNum(raw.sellingPrice, 0);
  const marginPct = sellingPrice > 0 ? Math.round(((sellingPrice - cost) / sellingPrice) * 1000) / 10 : 0;

  const stockHealth: 'OUT_OF_STOCK' | 'LOW_STOCK' | 'HEALTHY' =
    stock <= 0 ? 'OUT_OF_STOCK' : stock <= Math.max(minStock, reorderPoint) ? 'LOW_STOCK' : 'HEALTHY';

  const category = String(raw.category || 'Finished Good');
  const entityType = String(raw.entityType || category);
  const unit = String(raw.unit || 'NOS');
  const approval = String(raw.approval || 'approved');
  const defaultWarehouse = String(raw.defaultWarehouse || 'WH-01');
  const defaultBin = String(raw.defaultBin || 'A-01');
  const moldCode = String(raw.moldCode || '');
  const hsnCode = String(raw.hsnCode || '');
  const cycleTimeSeconds = toNum(raw.cycleTimeSeconds ?? raw.cycleTime, 0);

  return {
    id: String(raw.id),
    code: String(raw.code || ''),
    name: String(raw.name || ''),
    cat: category,
    category,
    type: entityType,
    entityType,
    unit,
    baseUOM: unit,
    stock,
    minStock,
    maxStock,
    reorderPoint,
    reorderLevel: reorderPoint,
    safetyStock,
    cost,
    standardCost: cost,
    sellingPrice,
    standardSalesPrice: sellingPrice,
    marginPct,
    status: String(raw.status || 'active'),
    approval,
    approvalStatus: approval.charAt(0).toUpperCase() + approval.slice(1),
    stockHealth,
    hsnCode,
    hsCode: hsnCode,
    wh: defaultWarehouse,
    defaultWarehouse,
    defaultBin,
    locationCode: defaultBin,
    plant: String(raw.plant || 'Plant 1 - Hosur'),
    resinType: String(raw.resinType || ''),
    color: String(raw.color || ''),
    itemGroup: String(raw.itemGroup || category),
    moldCode,
    moldToolId: moldCode,
    partWeightGrams: toNum(raw.partWeightGrams, 0),
    runnerWeightGrams: toNum(raw.runnerWeightGrams, 0),
    cavityCount: Math.max(1, Math.trunc(toNum(raw.cavityCount, 1))),
    cycleTimeSeconds,
    standardCycleTime: cycleTimeSeconds,
    supplier: String(raw.supplier || ''),
    leadTime: String(raw.leadTime || '7 Days'),
    lot: raw.lotRaw !== 'false' && raw.lot !== false,
    qc: raw.qcRaw !== 'false' && raw.qc !== false,
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
    updatedAt: toIso(raw.updatedAt),
    _normalized: true,
  };
}

// ============================================================================
// 2. ENGINEERING — BOM LIST ROW VIEWMODEL FORMATTER
// ============================================================================
export function formatBomListRow(raw: Record<string, any>): BomListRowBffDTO {
  return {
    id: String(raw.id),
    itemCode: String(raw.itemCode || ''),
    itemName: String(raw.itemName || raw.itemCode || ''),
    bomVersion: String(raw.bomVersion || 'v1.0'),
    status: String(raw.status || 'approved'),
    componentCount: Math.max(0, Math.trunc(toNum(raw.componentCount, 0))),
    bomClass: 'Standard Production BOM',
    plant: 'Plant 1 - Hosur',
    moldCode: String(raw.moldCode || ''),
    cavityCount: Math.max(1, Math.trunc(toNum(raw.cavityCount, 1))),
    cycleTimeSeconds: toNum(raw.cycleTimeSeconds, 0),
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
    updatedAt: toIso(raw.updatedAt),
  };
}

// ============================================================================
// 3. SALES — SALES ORDER LIST ROW VIEWMODEL FORMATTER
// ============================================================================
export function formatSalesOrderListRow(raw: Record<string, any>): SalesOrderListRowBffDTO {
  return {
    id: String(raw.id),
    soNumber: String(raw.soNumber || ''),
    customerId: String(raw.customerId || ''),
    customerCode: String(raw.customerCode || raw.customerId || ''),
    customerName: String(raw.customerName || raw.customerId || ''),
    customerTier: String(raw.customerTier || 'Tier 1'),
    status: String(raw.status || 'confirmed'),
    totalAmount: toNum(raw.totalAmount, 0),
    lineCount: Math.max(0, Math.trunc(toNum(raw.lineCount, 0))),
    orderDate: raw.orderDate ? String(raw.orderDate) : null,
    deliveryDate: raw.deliveryDate ? String(raw.deliveryDate) : null,
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
    updatedAt: toIso(raw.updatedAt),
  };
}

// ============================================================================
// 4. PROCUREMENT — PURCHASE ORDER LIST ROW VIEWMODEL FORMATTER
// ============================================================================
export function formatPurchaseOrderListRow(raw: Record<string, any>): PurchaseOrderListRowBffDTO {
  // Passthrough-first: spread the raw row so any column the SQL projection
  // selects (e.g. the live `items` JSONB array) flows through automatically.
  // We only normalize/coerce the typed fields on top. This keeps the SQL
  // projection as the SINGLE gate that decides what is fetched, so the
  // formatter can never silently drop a field again.
  return {
    ...raw,
    id: String(raw.id),
    poNumber: String(raw.poNumber || ''),
    supplierId: String(raw.supplierId || ''),
    supplierCode: String(raw.supplierCode || raw.supplierId || ''),
    supplierName: String(raw.supplierName || raw.supplierId || ''),
    status: String(raw.status || 'open'),
    totalAmount: toNum(raw.totalAmount, 0),
    items: Array.isArray(raw.items) ? raw.items : [],
    lineCount: Math.max(0, Math.trunc(toNum(raw.lineCount, 0))),
    orderDate: raw.orderDate ? String(raw.orderDate) : null,
    expectedDeliveryDate: raw.expectedDeliveryDate ? String(raw.expectedDeliveryDate) : null,
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
    updatedAt: toIso(raw.updatedAt),
  };
}

// ============================================================================
// 5. WAREHOUSE — STOCK LIST ROW VIEWMODEL FORMATTER
// ============================================================================
export function formatWarehouseStockRow(raw: Record<string, any>): WarehouseStockListRowBffDTO {
  return {
    id: String(raw.id),
    sku: String(raw.sku || ''),
    name: String(raw.name || ''),
    category: String(raw.category || 'Virgin Polymer'),
    storeType: String(raw.storeType || 'RM'),
    primaryWarehouse: String(raw.primaryWarehouse || 'WH-RM-01'),
    primaryBin: String(raw.primaryBin || 'A1'),
    totalOnHand: toNum(raw.totalOnHand, 0),
    allocatedToProduction: toNum(raw.allocatedToProduction, 0),
    reservedForOrders: toNum(raw.reservedForOrders, 0),
    availableToPromise: toNum(raw.availableToPromise, 0),
    uom: String(raw.uom || 'KG'),
    unitCostInr: toNum(raw.unitCostInr, 0),
    totalValuationInr: toNum(raw.totalValuationInr, 0),
    reorderPointKg: toNum(raw.reorderPointKg, 0),
    status: String(raw.status || 'in_stock'),
    abcClassification: String(raw.abcClassification || 'A'),
    lotCount: Math.max(0, Math.trunc(toNum(raw.lotCount, 0))),
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
  };
}

// ============================================================================
// 6. MANUFACTURING — WORK ORDER LIST ROW VIEWMODEL FORMATTER
// ============================================================================
export function formatWorkOrderListRow(raw: Record<string, any>): WorkOrderListRowBffDTO {
  const targetQty = Math.max(1, Math.trunc(toNum(raw.targetQty, 1)));
  const producedQty = Math.max(0, Math.trunc(toNum(raw.producedQty, 0)));
  const progressPct = Math.min(100, Math.round((producedQty / targetQty) * 100));

  return {
    id: String(raw.id),
    code: String(raw.code || ''),
    itemCode: String(raw.itemCode || ''),
    itemName: String(raw.itemName || raw.itemCode || ''),
    machineId: raw.machineId ? String(raw.machineId) : null,
    machineName: String(raw.machineName || 'Unassigned'),
    targetQty,
    producedQty,
    goodQty: Math.max(0, Math.trunc(toNum(raw.goodQty, 0))),
    rejectionQty: Math.max(0, Math.trunc(toNum(raw.rejectionQty, 0))),
    progressPct,
    status: String(raw.status || 'pending'),
    priority: String(raw.priority || 'normal'),
    startDate: toIso(raw.startDate) ?? null,
    dueDate: toIso(raw.dueDate) ?? null,
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
  };
}

// ============================================================================
// 7. FINANCE — JOURNAL ENTRY LIST ROW VIEWMODEL FORMATTER
// ============================================================================
export function formatJournalEntryListRow(raw: Record<string, any>): JournalEntryListRowBffDTO {
  return {
    id: String(raw.id),
    jeNumber: String(raw.jeNumber || ''),
    jeDate: toIso(raw.jeDate) ?? new Date().toISOString(),
    period: raw.period ? String(raw.period) : null,
    fiscalYear: Math.trunc(toNum(raw.fiscalYear, 2026)),
    jeType: String(raw.jeType || 'MANUAL'),
    status: String(raw.status || 'DRAFT'),
    referenceNumber: raw.referenceNumber ? String(raw.referenceNumber) : null,
    description: String(raw.description || ''),
    totalDebit: toNum(raw.totalDebit, 0),
    totalCredit: toNum(raw.totalCredit, 0),
    lineCount: Math.max(0, Math.trunc(toNum(raw.lineCount, 0))),
    version: Math.max(1, Math.trunc(toNum(raw.version, 1))),
  };
}

