import { sql } from 'drizzle-orm';
import {
  items,
  billOfMaterials,
  salesOrders,
  customers,
  purchaseOrders,
  suppliers,
  warehouseStock,
  workOrders,
  machines,
  journalEntries,
} from '../../schema/business.js';

// ============================================================================
// 1. MASTER DATA — ITEM LIST LEAN SQL PROJECTION
// Excludes heavy JSONB blobs (documents, conversions, qualityTestParams, notes)
// and extracts only scalar UI badges directly in PostgreSQL.
// ============================================================================
export const ITEM_BFF_LIST_COLUMNS = {
  id: items.id,
  code: items.code,
  name: items.name,
  category: items.category,
  entityType: items.entityType,
  unit: items.unit,
  stock: items.stock,
  minStock: items.minStock,
  maxStock: items.maxStock,
  reorderPoint: items.reorderPoint,
  safetyStock: items.safetyStock,
  cost: items.cost,
  sellingPrice: items.sellingPrice,
  approval: items.approval,
  status: items.status,
  partWeightGrams: items.partWeightGrams,
  runnerWeightGrams: items.runnerWeightGrams,
  cavityCount: items.cavityCount,
  cycleTime: items.cycleTime,
  cycleTimeSeconds: items.cycleTimeSeconds,
  moldCode: items.moldCode,
  itemGroup: items.itemGroup,
  resinType: items.resinType,
  color: items.color,
  hsnCode: items.hsnCode,
  supplier: items.supplier,
  leadTime: items.leadTime,
  defaultWarehouse: items.defaultWarehouse,
  defaultBin: items.defaultBin,
  version: items.version,
  updatedAt: items.updatedAt,
  createdAt: items.createdAt,
  plant: sql<string>`coalesce(${items.metadata}->>'plant', 'Plant 1 - Hosur')`,
  lotRaw: sql<string>`coalesce(${items.metadata}->>'lot', 'true')`,
  qcRaw: sql<string>`coalesce(${items.metadata}->>'qc', 'true')`,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

// ============================================================================
// 2. ENGINEERING — BOM LIST LEAN SQL PROJECTION (Joined with items)
// Strips raw `lines` JSONB array from list payload; computes componentCount in SQL
// ============================================================================
export const BOM_BFF_LIST_COLUMNS = {
  id: billOfMaterials.id,
  itemCode: billOfMaterials.itemCode,
  itemName: sql<string>`coalesce(${items.name}, ${billOfMaterials.itemCode})`,
  bomVersion: billOfMaterials.bomVersion,
  status: billOfMaterials.status,
  componentCount: sql<number>`CASE WHEN jsonb_typeof(${billOfMaterials.lines}) = 'array' THEN jsonb_array_length(${billOfMaterials.lines}) ELSE 0 END`,
  moldCode: sql<string>`coalesce(${items.moldCode}, '')`,
  cavityCount: sql<number>`coalesce(${items.cavityCount}, 1)`,
  cycleTimeSeconds: sql<string>`coalesce(${items.cycleTimeSeconds}, 0)::text`,
  version: billOfMaterials.version,
  updatedAt: billOfMaterials.updatedAt,
  createdAt: billOfMaterials.createdAt,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

// ============================================================================
// 3. SALES — SALES ORDER LIST LEAN SQL PROJECTION (Joined with customers)
// Strips `items` JSONB array from list payload; resolves customerName in SQL
// ============================================================================
export const SO_BFF_LIST_COLUMNS = {
  id: salesOrders.id,
  soNumber: salesOrders.soNumber,
  customerId: salesOrders.customerId,
  customerCode: sql<string>`coalesce(${customers.code}, ${salesOrders.customerId})`,
  customerName: sql<string>`coalesce(${customers.name}, ${salesOrders.customerId})`,
  customerTier: sql<string>`coalesce(${customers.tier}, 'Tier 1')`,
  status: salesOrders.status,
  totalAmount: salesOrders.totalAmount,
  lineCount: sql<number>`CASE WHEN jsonb_typeof(${salesOrders.items}) = 'array' THEN jsonb_array_length(${salesOrders.items}) ELSE 0 END`,
  orderDate: salesOrders.orderDate,
  deliveryDate: salesOrders.deliveryDate,
  version: salesOrders.version,
  updatedAt: salesOrders.updatedAt,
  createdAt: salesOrders.createdAt,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

// ============================================================================
// 4. PROCUREMENT — PURCHASE ORDER LIST LEAN SQL PROJECTION (Joined with suppliers)
// Strips `items` JSONB array from list payload; resolves supplierName in SQL
// ============================================================================
export const PO_BFF_LIST_COLUMNS = {
  id: purchaseOrders.id,
  poNumber: purchaseOrders.poNumber,
  supplierId: purchaseOrders.supplierId,
  supplierCode: sql<string>`coalesce(${suppliers.code}, ${purchaseOrders.supplierId})`,
  supplierName: sql<string>`coalesce(${suppliers.name}, ${purchaseOrders.supplierId})`,
  status: purchaseOrders.status,
  totalAmount: purchaseOrders.totalAmount,
  // Live line items: the PO detail view renders `po.lines`, so the workspace
  // payload must carry the real `items` JSONB array (not just a count).
  items: purchaseOrders.items,
  lineCount: sql<number>`CASE WHEN jsonb_typeof(${purchaseOrders.items}) = 'array' THEN jsonb_array_length(${purchaseOrders.items}) ELSE 0 END`,
  orderDate: purchaseOrders.orderDate,
  expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
  version: purchaseOrders.version,
  updatedAt: purchaseOrders.updatedAt,
  createdAt: purchaseOrders.createdAt,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

// ============================================================================
// 5. WAREHOUSE — STOCK LIST LEAN SQL PROJECTION
// Strips `lots` JSONB array from list payload; computes lotCount in SQL
// ============================================================================
export const WAREHOUSE_BFF_LIST_COLUMNS = {
  id: warehouseStock.id,
  sku: warehouseStock.sku,
  name: warehouseStock.name,
  category: warehouseStock.category,
  storeType: warehouseStock.storeType,
  primaryWarehouse: warehouseStock.primaryWarehouse,
  primaryBin: warehouseStock.primaryBin,
  totalOnHand: warehouseStock.totalOnHand,
  allocatedToProduction: warehouseStock.allocatedToProduction,
  reservedForOrders: warehouseStock.reservedForOrders,
  availableToPromise: warehouseStock.availableToPromise,
  uom: warehouseStock.uom,
  unitCostInr: warehouseStock.unitCostInr,
  totalValuationInr: warehouseStock.totalValuationInr,
  reorderPointKg: warehouseStock.reorderPointKg,
  status: warehouseStock.status,
  abcClassification: warehouseStock.abcClassification,
  lotCount: sql<number>`CASE WHEN jsonb_typeof(${warehouseStock.lots}) = 'array' THEN jsonb_array_length(${warehouseStock.lots}) ELSE 0 END`,
  version: warehouseStock.version,
  updatedAt: warehouseStock.updatedAt,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

// ============================================================================
// 6. MANUFACTURING — WORK ORDER LIST LEAN SQL PROJECTION (Joined with items & machines)
// ============================================================================
export const WO_BFF_LIST_COLUMNS = {
  id: workOrders.id,
  code: workOrders.code,
  itemCode: workOrders.itemCode,
  itemName: sql<string>`coalesce(${items.name}, ${workOrders.itemCode})`,
  machineId: workOrders.machineId,
  machineName: sql<string>`coalesce(${machines.name}, ${workOrders.machineId}, 'Unassigned')`,
  targetQty: workOrders.targetQty,
  producedQty: workOrders.producedQty,
  goodQty: workOrders.goodQty,
  rejectionQty: workOrders.rejectionQty,
  status: workOrders.status,
  priority: workOrders.priority,
  startDate: workOrders.startDate,
  dueDate: workOrders.dueDate,
  version: workOrders.version,
  updatedAt: workOrders.updatedAt,
  createdAt: workOrders.createdAt,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

// ============================================================================
// 7. FINANCE — JOURNAL ENTRY LIST LEAN SQL PROJECTION
// Strips `lines` JSONB array from list payload; computes lineCount in SQL
// ============================================================================
export const JE_BFF_LIST_COLUMNS = {
  id: journalEntries.id,
  jeNumber: journalEntries.jeNumber,
  jeDate: journalEntries.jeDate,
  period: journalEntries.period,
  fiscalYear: journalEntries.fiscalYear,
  jeType: journalEntries.jeType,
  status: journalEntries.status,
  referenceNumber: journalEntries.referenceNumber,
  description: journalEntries.description,
  totalDebit: journalEntries.totalDebit,
  totalCredit: journalEntries.totalCredit,
  lineCount: sql<number>`CASE WHEN jsonb_typeof(${journalEntries.lines}) = 'array' THEN jsonb_array_length(${journalEntries.lines}) ELSE 0 END`,
  version: journalEntries.version,
  updatedAt: journalEntries.updatedAt,
  _fullCount: sql<number>`count(*) OVER()::int`,
};

