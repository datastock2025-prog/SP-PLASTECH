// ============================================================================
// MASTERDATA MODULE: PUBLIC API
// Modular Monolithic Architecture â€” apps/web/src/modules/masterdata/index.ts
// ============================================================================

export { MasterDataViews, masterDataRoutes } from './routes';

export {
  useItems,
  useItemCount,
  usePaginatedItems,
  useItemCatalogStats,
  useSaveItem,
  useDeleteItem,
  useApproveItem,
  useRejectItem,
  useBulkImportItems,
  useMoldTools,
  useWarehouses,
  useCreateWarehouse,
  useCreateWarehouseBin,
  useSuppliers,
  useCreateSupplier,
  usePlants,
  useGovernanceAuditHistory,
  useGovernanceChangeRequests,
} from './api/useMasterData';
export { masterDataGovernanceService } from './api/masterDataGovernanceService';

// CIRC-001 leaf normaliser — exposed via the public API so other modules never
// reach into masterdata internals (layering rule `module-internals-are-private`).
export { normalizeItemMaster } from './normalizeItem';

export type {
  ItemContract,
  UpdateItemContract,
} from '@/packages/contracts/masterdata';
export type {
  CreateItemFormValues,
  UpdateItemFormValues,
} from './model/masterDataSchemas';
