import { z } from 'zod';

// ============================================================================
// SHARED BFF PAGINATION & ENVELOPE SCHEMAS
// ============================================================================

export const BffPaginationMetaSchema = z.object({
  mode: z.enum(['offset', 'cursor']).default('offset'),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(50),
  total: z.number().int().min(0).default(0),
  totalPages: z.number().int().min(1).default(1),
  hasMore: z.boolean().default(false),
  nextCursor: z.string().nullable().optional(),
});

export type BffPaginationMeta = z.infer<typeof BffPaginationMetaSchema>;

// ============================================================================
// 1. MASTER DATA (ITEMS WORKSPACE) BFF CONTRACTS
// ============================================================================

export const ItemStockHealthEnum = z.enum(['OUT_OF_STOCK', 'LOW_STOCK', 'HEALTHY']);

export const ItemListRowBffSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  cat: z.string(),
  category: z.string(),
  type: z.string(),
  entityType: z.string(),
  unit: z.string(),
  baseUOM: z.string(),
  stock: z.number(),
  minStock: z.number(),
  maxStock: z.number(),
  reorderPoint: z.number(),
  reorderLevel: z.number(),
  safetyStock: z.number(),
  cost: z.number(),
  standardCost: z.number(),
  sellingPrice: z.number(),
  standardSalesPrice: z.number(),
  marginPct: z.number(),
  status: z.string(),
  approval: z.string(),
  approvalStatus: z.string(),
  stockHealth: ItemStockHealthEnum,
  hsnCode: z.string(),
  hsCode: z.string(),
  wh: z.string(),
  defaultWarehouse: z.string(),
  defaultBin: z.string(),
  locationCode: z.string(),
  plant: z.string(),
  resinType: z.string(),
  color: z.string(),
  itemGroup: z.string(),
  moldCode: z.string(),
  moldToolId: z.string(),
  partWeightGrams: z.number(),
  runnerWeightGrams: z.number(),
  cavityCount: z.number(),
  cycleTimeSeconds: z.number(),
  standardCycleTime: z.number(),
  supplier: z.string(),
  leadTime: z.string(),
  lot: z.boolean(),
  qc: z.boolean(),
  version: z.number(),
  updatedAt: z.string().optional(),
  _normalized: z.boolean().default(true),
});

export type ItemListRowBffDTO = z.infer<typeof ItemListRowBffSchema>;

export const ItemCatalogKpiBffSchema = z.object({
  total: z.number(),
  finishedGoods: z.number(),
  rawMaterials: z.number(),
  masterbatch: z.number(),
  regrind: z.number(),
  pending: z.number(),
  drafts: z.number(),
  rejected: z.number(),
  lowStock: z.number(),
  active: z.number(),
});

export type ItemCatalogKpiBffDTO = z.infer<typeof ItemCatalogKpiBffSchema>;

export const ItemsWorkspaceBffResponseSchema = z.object({
  data: z.object({
    rows: z.array(ItemListRowBffSchema),
    kpis: ItemCatalogKpiBffSchema,
    lookups: z
      .object({
        options: z.record(z.string(), z.array(z.string())).optional(),
        warehouses: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })).optional(),
        suppliers: z.array(z.object({ id: z.string(), code: z.string(), name: z.string() })).optional(),
      })
      .optional(),
  }),
  meta: BffPaginationMetaSchema,
});

export type ItemsWorkspaceBffResponse = z.infer<typeof ItemsWorkspaceBffResponseSchema>;

// ============================================================================
// 2. ENGINEERING & BOM WORKSPACE BFF CONTRACTS
// ============================================================================

export const BomListRowBffSchema = z.object({
  id: z.string(),
  itemCode: z.string(),
  itemName: z.string(),
  bomVersion: z.string(),
  status: z.string(),
  componentCount: z.number(),
  bomClass: z.string(),
  plant: z.string(),
  moldCode: z.string(),
  cavityCount: z.number(),
  cycleTimeSeconds: z.number(),
  version: z.number(),
  updatedAt: z.string().optional(),
});

export type BomListRowBffDTO = z.infer<typeof BomListRowBffSchema>;

export const BomWorkspaceKpiBffSchema = z.object({
  totalBoms: z.number(),
  approvedBoms: z.number(),
  draftBoms: z.number(),
  pendingReview: z.number(),
});

export type BomWorkspaceKpiBffDTO = z.infer<typeof BomWorkspaceKpiBffSchema>;

export const BomWorkspaceBffResponseSchema = z.object({
  data: z.object({
    rows: z.array(BomListRowBffSchema),
    kpis: BomWorkspaceKpiBffSchema,
  }),
  meta: BffPaginationMetaSchema,
});

export type BomWorkspaceBffResponse = z.infer<typeof BomWorkspaceBffResponseSchema>;

// ============================================================================
// 3. SALES & DISPATCH WORKSPACE BFF CONTRACTS
// ============================================================================

export const SalesOrderListRowBffSchema = z.object({
  id: z.string(),
  soNumber: z.string(),
  customerId: z.string(),
  customerCode: z.string(),
  customerName: z.string(),
  customerTier: z.string(),
  status: z.string(),
  totalAmount: z.number(),
  lineCount: z.number(),
  orderDate: z.string().nullable(),
  deliveryDate: z.string().nullable(),
  version: z.number(),
  updatedAt: z.string().optional(),
});

export type SalesOrderListRowBffDTO = z.infer<typeof SalesOrderListRowBffSchema>;

export const SalesWorkspaceKpiBffSchema = z.object({
  totalOrders: z.number(),
  confirmedOrders: z.number(),
  dispatchedOrders: z.number(),
  draftOrders: z.number(),
  totalRevenueInr: z.number(),
});

export type SalesWorkspaceKpiBffDTO = z.infer<typeof SalesWorkspaceKpiBffSchema>;

// ============================================================================
// 4. PROCUREMENT WORKSPACE BFF CONTRACTS
// ============================================================================

export const PurchaseOrderListRowBffSchema = z.object({
  id: z.string(),
  poNumber: z.string(),
  supplierId: z.string(),
  supplierCode: z.string(),
  supplierName: z.string(),
  status: z.string(),
  totalAmount: z.number(),
  // Live line items: the PO detail view renders `po.lines`, so the workspace
  // payload must carry the real `items` JSONB array (not just a count).
  items: z.array(z.record(z.string(), z.any())).optional(),
  lineCount: z.number(),
  orderDate: z.string().nullable(),
  expectedDeliveryDate: z.string().nullable(),
  version: z.number(),
  updatedAt: z.string().optional(),
});

export type PurchaseOrderListRowBffDTO = z.infer<typeof PurchaseOrderListRowBffSchema>;

export const ProcurementWorkspaceKpiBffSchema = z.object({
  totalPos: z.number(),
  openPos: z.number(),
  receivedPos: z.number(),
  openPrs: z.number(),
  totalSpendInr: z.number(),
});

export type ProcurementWorkspaceKpiBffDTO = z.infer<typeof ProcurementWorkspaceKpiBffSchema>;

// ============================================================================
// 5. WAREHOUSE & INVENTORY WORKSPACE BFF CONTRACTS
// ============================================================================

export const WarehouseStockListRowBffSchema = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string(),
  category: z.string(),
  storeType: z.string(),
  primaryWarehouse: z.string(),
  primaryBin: z.string(),
  totalOnHand: z.number(),
  allocatedToProduction: z.number(),
  reservedForOrders: z.number(),
  availableToPromise: z.number(),
  uom: z.string(),
  unitCostInr: z.number(),
  totalValuationInr: z.number(),
  reorderPointKg: z.number(),
  status: z.string(),
  abcClassification: z.string(),
  lotCount: z.number(),
  version: z.number(),
});

export type WarehouseStockListRowBffDTO = z.infer<typeof WarehouseStockListRowBffSchema>;

export const WarehouseWorkspaceKpiBffSchema = z.object({
  totalSkus: z.number(),
  lowStockSkus: z.number(),
  outOfStockSkus: z.number(),
  totalValuationInr: z.number(),
});

export type WarehouseWorkspaceKpiBffDTO = z.infer<typeof WarehouseWorkspaceKpiBffSchema>;

// ============================================================================
// 6. MANUFACTURING SHOPFLOOR WORKSPACE BFF CONTRACTS
// ============================================================================

export const WorkOrderListRowBffSchema = z.object({
  id: z.string(),
  code: z.string(),
  itemCode: z.string(),
  itemName: z.string(),
  machineId: z.string().nullable(),
  machineName: z.string(),
  targetQty: z.number(),
  producedQty: z.number(),
  goodQty: z.number(),
  rejectionQty: z.number(),
  progressPct: z.number(),
  status: z.string(),
  priority: z.string(),
  startDate: z.string().nullable(),
  dueDate: z.string().nullable(),
  version: z.number(),
});

export type WorkOrderListRowBffDTO = z.infer<typeof WorkOrderListRowBffSchema>;

export const ManufacturingWorkspaceKpiBffSchema = z.object({
  totalWorkOrders: z.number(),
  runningWorkOrders: z.number(),
  pendingWorkOrders: z.number(),
  completedWorkOrders: z.number(),
  runningMachines: z.number(),
  totalMachines: z.number(),
});

export type ManufacturingWorkspaceKpiBffDTO = z.infer<typeof ManufacturingWorkspaceKpiBffSchema>;

// ============================================================================
// 7. FINANCE LEDGER WORKSPACE BFF CONTRACTS
// ============================================================================

export const JournalEntryListRowBffSchema = z.object({
  id: z.string(),
  jeNumber: z.string(),
  jeDate: z.string(),
  period: z.string().nullable(),
  fiscalYear: z.number(),
  jeType: z.string(),
  status: z.string(),
  referenceNumber: z.string().nullable(),
  description: z.string(),
  totalDebit: z.number(),
  totalCredit: z.number(),
  lineCount: z.number(),
  version: z.number(),
});

export type JournalEntryListRowBffDTO = z.infer<typeof JournalEntryListRowBffSchema>;

export const FinanceWorkspaceKpiBffSchema = z.object({
  totalJournalEntries: z.number(),
  postedEntries: z.number(),
  draftEntries: z.number(),
  totalAccounts: z.number(),
  totalReceivablesInr: z.number(),
  totalPayablesInr: z.number(),
});

export type FinanceWorkspaceKpiBffDTO = z.infer<typeof FinanceWorkspaceKpiBffSchema>;

