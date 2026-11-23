import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { apiClient } from '@/src/shared/api/http';
import { usePlants, useWarehouses, useItems, useMachines } from '@/src/modules/masterdata/api/useMasterData';
import { useBoms } from '@/src/modules/engineering/api/useEngineering';
import type {
  PlantMaster,
  StoreMaster,
  StockTransferItem,
  AssetMoldItem,
  StoreType,
  MaterialType,
} from '@/src/types/stockTransferTypes';
import type { BomMaster } from '@/src/types';

/**
 * Live Stock Transfer & Movement API layer.
 *
 * Every hook below talks to the middleware REST surface registered in
 * `middleware/src/modules/warehouse/routes.ts` (registerResourceRoutes blocks +
 * the dispatch/receipt action endpoints). There are ZERO static seed arrays in
 * this module — the UI is hydrated exclusively from PostgreSQL via the BFF.
 *
 * Conventions mirror `useWarehouse.ts`:
 *  - reads use `apiClient.get` with a try/catch fallback to `[]`
 *  - writes use `apiClient.post` / `apiClient.put` and invalidate the relevant
 *    query keys on success
 */

const BASE = '/api/v1/warehouse';

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function useResourceList<T = any>(key: readonly unknown[], path: string) {
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        const response = await apiClient.get<T[]>(`${BASE}${path}`);
        return response.data || [];
      } catch {
        return [] as T[];
      }
    },
  });
}

function useResourceSave<T = any>(
  path: string,
  invalidateKeys: ReadonlyArray<readonly unknown[]>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (record: Partial<T> & { id?: string }) => {
      try {
        if (record.id) {
          const response = await apiClient.put<T>(`${BASE}${path}/${record.id}`, record);
          return response.data;
        }
        const response = await apiClient.post<T>(`${BASE}${path}`, record);
        return response.data;
      } catch {
        return record as T;
      }
    },
    onSuccess: () => {
      invalidateKeys.forEach((k) => queryClient.invalidateQueries({ queryKey: k }));
    },
  });
}

function useResourceDelete(path: string, invalidateKeys: ReadonlyArray<readonly unknown[]>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await apiClient.delete(`${BASE}${path}/${id}`);
        return id;
      } catch {
        return id;
      }
    },
    onSuccess: () => {
      invalidateKeys.forEach((k) => queryClient.invalidateQueries({ queryKey: k }));
    },
  });
}

// ---------------------------------------------------------------------------
// Stock Transfers (header + lines)
// ---------------------------------------------------------------------------

export function useStockTransferList(filter?: Record<string, any>) {
  return useQuery({
    queryKey: queryKeys.warehouse.stockTransferList(filter),
    queryFn: async () => {
      try {
        const response = await apiClient.get<any[]>(`${BASE}/stock-transfers`, {
          params: filter,
        });
        return response.data || [];
      } catch {
        return [];
      }
    },
  });
}

export function useStockTransferLines(transferId?: string) {
  return useQuery({
    queryKey: queryKeys.warehouse.stockTransferLines({ transferId }),
    enabled: Boolean(transferId),
    queryFn: async () => {
      try {
        const response = await apiClient.get<any[]>(`${BASE}/stock-transfer-lines`, {
          params: { transferId },
        });
        return response.data || [];
      } catch {
        return [];
      }
    },
  });
}

export function useSaveStockTransferRecord() {
  return useResourceSave('/stock-transfers', [
    queryKeys.warehouse.stockTransferList(),
    queryKeys.warehouse.stockLedger(),
  ]);
}

export function useDeleteStockTransferRecord() {
  return useResourceDelete('/stock-transfers', [
    queryKeys.warehouse.stockTransferList(),
  ]);
}

export function useSaveStockTransferLine() {
  return useResourceSave('/stock-transfer-lines', [
    queryKeys.warehouse.stockTransferLines(),
    queryKeys.warehouse.stockTransferList(),
  ]);
}

/** POST /stock-transfers/:id/dispatch — marks IN_TRANSIT and posts OUT ledger movements. */
export function useDispatchTransfer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.post(`${BASE}/stock-transfers/${id}/dispatch`, {});
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.stockTransferList() });
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.stockLedger() });
    },
  });
}

/** POST /stock-transfers/:id/receipt — marks COMPLETED and posts IN ledger movements. */
export function usePostTransferReceipt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.post(`${BASE}/stock-transfers/${id}/receipt`, {});
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.stockTransferList() });
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.stockLedger() });
    },
  });
}

// ---------------------------------------------------------------------------
// Returnable DCs
// ---------------------------------------------------------------------------

export function useReturnableDcs() {
  return useResourceList(queryKeys.warehouse.returnableDcs(), '/returnable-dcs');
}

export function useSaveReturnableDc() {
  return useResourceSave('/returnable-dcs', [queryKeys.warehouse.returnableDcs()]);
}

// ---------------------------------------------------------------------------
// Asset / Mold registry
// ---------------------------------------------------------------------------

export function useAssetMoldRegistry() {
  return useResourceList(queryKeys.warehouse.assetMoldRegistry(), '/asset-mold-registry');
}

export function useSaveAssetMold() {
  return useResourceSave('/asset-mold-registry', [queryKeys.warehouse.assetMoldRegistry()]);
}

// ---------------------------------------------------------------------------
// Transfer shortage notifications
// ---------------------------------------------------------------------------

export function useShortageNotifications() {
  return useResourceList(
    queryKeys.warehouse.shortageNotifications(),
    '/transfer-shortage-notifications',
  );
}

export function useSaveShortageNotification() {
  return useResourceSave('/transfer-shortage-notifications', [
    queryKeys.warehouse.shortageNotifications(),
  ]);
}

// ---------------------------------------------------------------------------
// Maintenance work orders
// ---------------------------------------------------------------------------

export function useMaintenanceWorkOrders() {
  return useResourceList(
    queryKeys.warehouse.maintenanceWorkOrders(),
    '/maintenance-work-orders',
  );
}

export function useSaveMaintenanceWorkOrder() {
  return useResourceSave('/maintenance-work-orders', [
    queryKeys.warehouse.maintenanceWorkOrders(),
  ]);
}

// ---------------------------------------------------------------------------
// Production CMRs (day-wise master production schedules)
// ---------------------------------------------------------------------------

export function useProductionCmrs() {
  return useResourceList(queryKeys.warehouse.productionCmrs(), '/production-cmrs');
}

export function useSaveProductionCmr() {
  return useResourceSave('/production-cmrs', [queryKeys.warehouse.productionCmrs()]);
}

// ---------------------------------------------------------------------------
// Assembly requisitions
// ---------------------------------------------------------------------------

export function useAssemblyRequisitions() {
  return useResourceList(
    queryKeys.warehouse.assemblyRequisitions(),
    '/assembly-requisitions',
  );
}

export function useSaveAssemblyRequisition() {
  return useResourceSave('/assembly-requisitions', [
    queryKeys.warehouse.assemblyRequisitions(),
  ]);
}

// ---------------------------------------------------------------------------
// Deflash requisitions
// ---------------------------------------------------------------------------

export function useDeflashRequisitions() {
  return useResourceList(
    queryKeys.warehouse.deflashRequisitions(),
    '/deflash-requisitions',
  );
}

export function useSaveDeflashRequisition() {
  return useResourceSave('/deflash-requisitions', [
    queryKeys.warehouse.deflashRequisitions(),
  ]);
}

// ---------------------------------------------------------------------------
// Production store returns
// ---------------------------------------------------------------------------

export function useProductionReturns() {
  return useResourceList(
    queryKeys.warehouse.productionReturns(),
    '/production-store-returns',
  );
}

export function useSaveProductionReturn() {
  return useResourceSave('/production-store-returns', [
    queryKeys.warehouse.productionReturns(),
  ]);
}

// ---------------------------------------------------------------------------
// Live master-data adapters
//
// The wizard consumes PlantMaster / StoreMaster / StockTransferItem /
// AssetMoldItem shapes. These hooks read the live master tables (plants,
// warehouses, items, machines, BOMs) and map them into those shapes so the
// wizard renders real data with zero static seed arrays.
// ---------------------------------------------------------------------------

function mapPlantRow(row: any): PlantMaster {
  return {
    id: String(row.id ?? row.code ?? ''),
    name: String(row.name ?? row.plantName ?? ''),
    code: String(row.code ?? row.plantCode ?? row.id ?? ''),
    city: String(row.city ?? ''),
    state: String(row.state ?? ''),
    stateCode: String(row.stateCode ?? row.state_code ?? ''),
    gstin: String(row.gstin ?? ''),
    pincode: String(row.pincode ?? ''),
    address: String(row.address ?? ''),
  };
}

function mapWarehouseRow(row: any): StoreMaster {
  const rawType = String(row.locationType ?? row.location_type ?? row.type ?? '').toUpperCase();
  let type: StoreType = 'RM Store';
  if (rawType.includes('FINISH')) type = 'FG Store';
  else if (rawType.includes('WIP')) type = 'WIP Store';
  else if (rawType.includes('PRODUCTION')) type = 'Production Store';
  else if (rawType.includes('RETURNABLE') || rawType.includes('PACKAGING')) type = 'Returnable Packaging Store';
  else if (rawType.includes('TOOL')) type = 'Tool Room';
  else if (rawType.includes('TRANSIT') || rawType.includes('RECEIVING')) type = 'Transit / Receiving Store';
  else if (rawType.includes('DISPATCH')) type = 'Dispatch Staging';
  else if (rawType.includes('CONSUM')) type = 'Consumables Store';
  else if (rawType.includes('SPARE')) type = 'Spares Store';

  return {
    id: String(row.id ?? row.code ?? ''),
    plantId: String(row.plantId ?? row.plant_id ?? ''),
    name: String(row.name ?? ''),
    code: String(row.code ?? row.id ?? ''),
    type,
    allowedMaterialTypes: ['RM', 'WIP', 'FG', 'CON', 'PCK', 'BOP'] as MaterialType[],
    isTransitStore: rawType.includes('TRANSIT'),
    canIssue: row.canIssue !== false,
    canReceive: row.canReceive !== false,
  };
}

function mapItemRow(row: any): StockTransferItem {
  const rawType = String(row.itemType ?? row.item_type ?? row.category ?? 'RM').toUpperCase();
  let materialType: MaterialType = 'RM';
  if (rawType.includes('FG') || rawType.includes('FINISH')) materialType = 'FG';
  else if (rawType.includes('WIP')) materialType = 'WIP';
  else if (rawType.includes('PACK')) materialType = 'PCK';
  else if (rawType.includes('CONSUM')) materialType = 'CON';
  else if (rawType.includes('BOP')) materialType = 'BOP';

  return {
    id: String(row.id ?? row.sku ?? row.itemCode ?? ''),
    itemCode: String(row.sku ?? row.itemCode ?? row.code ?? ''),
    itemName: String(row.name ?? row.itemName ?? ''),
    materialType,
    batchLotNumber: String(row.batchLotNumber ?? row.batch_lot_number ?? ''),
    uom: String(row.uom ?? 'NOS'),
    availableStock: Number(row.availableStock ?? row.available_stock ?? row.stockOnHand ?? 0),
    transferQty: 0,
    pickLocation: String(row.pickLocation ?? row.binLocation ?? ''),
    standardCost: Number(row.standardCost ?? row.standard_cost ?? row.unitCost ?? 0),
    hsnCode: String(row.hsnCode ?? row.hsn_code ?? ''),
    // Rule #14 (Single Source of Truth): never fabricate a tax rate; fall back to 0.
    gstRatePct: Number(row.gstRatePct ?? row.gst_rate_pct ?? 0),
  };
}

function mapMachineToAsset(row: any): AssetMoldItem {
  return {
    assetId: String(row.id ?? row.machineCode ?? row.code ?? ''),
    moldName: String(row.name ?? row.machineName ?? ''),
    serialNumber: String(row.serialNumber ?? row.serial_number ?? row.id ?? ''),
    assetType: 'Auxiliary Machinery',
    currentShotCount: Number(row.currentShotCount ?? row.current_shot_count ?? 0),
    ratedShotLife: Number(row.ratedShotLife ?? row.rated_shot_life ?? 0),
    maintenanceStatus: 'OK',
    insuranceDeclaredValue: Number(row.insuranceDeclaredValue ?? 0),
    cavities: Number(row.cavities ?? 1),
    tonnageRequired: String(row.tonnageRequired ?? row.tonnage_required ?? ''),
    compatibleMachines: [],
    lastMaintenanceDate: String(row.lastMaintenanceDate ?? row.last_maintenance_date ?? ''),
    imageThumbnail: '',
    transportInstructions: '',
  };
}

/** Live plants mapped to PlantMaster[]. */
export function useLivePlants(): PlantMaster[] {
  const { data = [] } = usePlants();
  return useMemo(() => (data as any[]).map(mapPlantRow), [data]);
}

/** Live warehouses mapped to StoreMaster[]. */
export function useLiveStores(): StoreMaster[] {
  const { data = [] } = useWarehouses();
  return useMemo(() => (data as any[]).map(mapWarehouseRow), [data]);
}

/** Live items mapped to StockTransferItem[]. */
export function useLiveItemsCatalog(): StockTransferItem[] {
  const { data = [] } = useItems({ limit: 500 });
  return useMemo(() => (data as any[]).map(mapItemRow), [data]);
}

/** Live machines mapped to AssetMoldItem[] (asset/mold registry fallback). */
export function useLiveAssetMolds(): AssetMoldItem[] {
  const { data = [] } = useMachines();
  return useMemo(() => (data as any[]).map(mapMachineToAsset), [data]);
}

/** Live engineering BOMs. */
export function useLiveBoms(): BomMaster[] {
  const { data = [] } = useBoms({ limit: 200 });
  return useMemo(() => (data as BomMaster[]) ?? [], [data]);
}
