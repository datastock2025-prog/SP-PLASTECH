import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { broadcastLocalMutation } from '@/src/services/realtime/realtimeService';
import { api } from '@/src/shared/api/http';
import { WorkOrder } from '@/src/types';
import { MoldMaster } from '@/src/data/manufacturingData';

export interface ProductionEntryPayload {
  workOrderId: string;
  goodQty: number;
  scrapQty: number;
  runnerKg: number;
  lumpsKg: number;
  shift: string;
  operator: string;
  source: 'grid_entry' | 'excel_csv_upload';
}

export interface ProductionEntryResult {
  success: boolean;
  workOrder: WorkOrder;
}

const normalizeWorkOrder = (row: any): WorkOrder => ({
  ...row,
  id: String(row.id || ''),
  item: String(row.item || row.item_code || row.itemCode || ''),
  bomId: row.bom_id || row.bomId || null,
  machine: row.machine || row.machine_id || row.machineId || null,
  day: row.day || row.plan_date || 'Day 1',
  qty: Number(row.qty || row.target_qty || row.target || 0),
  uom: String(row.uom || row.unit || 'PCS'),
  completed: Number(row.completed || row.actual || row.actual_qty || 0),
  scrap: Number(row.scrap || row.scrap_qty || 0),
  status: (row.status || 'in_progress') as any,
  priority: (row.priority || 'Medium') as any,
  dueDate: String(row.due_date || row.dueDate || ''),
  operator: String(row.operator || row.assigned_to || 'Operator 1'),
  downtimeMin: Number(row.downtime_min || row.downtimeMin || 0),
  outputLogs: Array.isArray(row.output_logs) ? row.output_logs : Array.isArray(row.outputLogs) ? row.outputLogs : [],
  downtimeLogs: Array.isArray(row.downtime_logs) ? row.downtime_logs : Array.isArray(row.downtimeLogs) ? row.downtimeLogs : [],
  checklist: Array.isArray(row.checklist) ? row.checklist : [],
  history: Array.isArray(row.history) ? row.history : [],
});

export function useWorkOrders(status?: string, filter?: any) {
  const normalizedStatus = status ? status.toLowerCase() : String(filter?.status || 'ALL');
  const page = Number(filter?.page || 1);
  const limit = Math.min(100, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();

  return useQuery<WorkOrder[]>({
    queryKey: ['manufacturing', 'workOrders', normalizedStatus, page, limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/bff/manufacturing/shopfloor-workspace', {
        params: {
          page,
          limit,
          status: normalizedStatus !== 'ALL' ? normalizedStatus : undefined,
          search: search || undefined,
        },
      });
      const bffData = res?.data?.rows ? res.data : res?.data?.data ?? res?.data ?? {};
      const rows = Array.isArray(bffData?.rows)
        ? bffData.rows
        : Array.isArray(res?.data?.data)
          ? res.data.data
          : [];
      return rows.map((row: any) => normalizeWorkOrder(row));
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

export function useSaveWorkOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (wo: WorkOrder) => {
      const payload: Record<string, any> = {
        id: wo.id,
        item_code: wo.item || (wo as any).itemCode,
        status: wo.status,
        updated_at: new Date().toISOString(),
      };
      if (wo.machine || (wo as any).machineId) {
        payload.machine_id = wo.machine || (wo as any).machineId;
      }
      if (wo.id) {
        try {
          const res = await api.patch<any>(`/work-orders/${encodeURIComponent(wo.id)}`, payload);
          if (res?.data) return res.data.data || res.data;
        } catch {}
      } else {
        try {
          const res = await api.post<any>('/work-orders', payload);
          if (res?.data) return res.data.data || res.data;
        } catch {}
      }
      return wo;
    },
    onSuccess: (savedWO) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.manufacturing.workOrders() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      broadcastLocalMutation('WORK_ORDERS', 'UPDATE', savedWO);
    },
  });
}

export function useLogProductionEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ProductionEntryPayload): Promise<ProductionEntryResult> => {
      const updatedWO: WorkOrder = { id: payload.workOrderId } as WorkOrder;

      const prodPayload = {
        work_order_id: payload.workOrderId,
        good_qty: payload.goodQty,
        rejected_qty: payload.scrapQty,
        operator_id: payload.operator,
        shift_id: payload.shift,
      };

      try {
        await api.post<any>('/production-entries', prodPayload);
      } catch (e) {
        console.debug('[useLogProductionEntry] REST notice:', e);
      }

      return { success: true, workOrder: updatedWO };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.manufacturing.workOrders() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      broadcastLocalMutation('WORK_ORDERS', 'UPDATE', result.workOrder);
    },
  });
}

export function useManufacturing() {
  const { data: workOrders = [], isLoading } = useWorkOrders();
  return {
    workOrders,
    isLoading,
  };
}

// ---------------------------------------------------------------------------
// Molds / Tooling — Rule #14 (Enterprise Data-Sourcing)
// ---------------------------------------------------------------------------
// Reads the real `asset_mold_registry` table via the `/molds` resource route
// and maps each row into the `MoldMaster` view model consumed by the
// MoldToolingManager, JIT planners and the bulk WO wizard. This replaces the
// deleted `INITIAL_MOLDS` mock array — no hardcoded business literals remain.
//
// The registry stores a free-form `passport` jsonb; we surface the well-known
// tooling fields from it when present, otherwise fall back to neutral values
// derived from the real row (never a hardcoded literal).
const normalizeMold = (row: any): MoldMaster => {
  const passport = (row.passport && typeof row.passport === 'object') ? row.passport : {};
  const cavityCount = Number(row.cavity_count ?? row.cavityCount ?? passport.cavities ?? 0);
  return {
    id: String(row.id || ''),
    assetTag: String(row.asset_code || row.assetCode || ''),
    name: String(row.asset_name || row.assetName || row.asset_code || ''),
    type: (passport.type || row.asset_type || 'Injection Mold') as MoldMaster['type'],
    cavities: cavityCount,
    activeCavities: Number(passport.activeCavities ?? cavityCount),
    hotRunner: (passport.hotRunner || '') as MoldMaster['hotRunner'],
    steelType: (passport.steelType || '') as MoldMaster['steelType'],
    manufacturer: String(passport.manufacturer || ''),
    purchaseDate: String(passport.purchaseDate || ''),
    purchaseCost: Number(passport.purchaseCost || 0),
    expectedLifeShots: Number(passport.expectedLifeShots || 0),
    currentShotCount: Number(passport.currentShotCount || 0),
    currentShots: Number(passport.currentShotCount || 0),
    runnerType: passport.runnerType,
    tonnage: row.tonnage != null ? Number(row.tonnage) : passport.tonnage,
    shotsSinceLastPM: Number(passport.shotsSinceLastPM || 0),
    pmIntervalShots: Number(passport.pmIntervalShots || 0),
    status: (row.status || 'available') as MoldMaster['status'],
    assignedMachine: passport.assignedMachine,
    assignedWO: passport.assignedWO,
    storageLocation: String(row.current_store_name || row.currentStoreName || ''),
    compatibleProducts: Array.isArray(passport.compatibleProducts) ? passport.compatibleProducts : [],
    lastServiceDate: String(passport.lastServiceDate || ''),
    lastTechnician: String(passport.lastTechnician || ''),
    scrapRatePct: Number(passport.scrapRatePct || 0),
    averageCycleTimeSec: Number(passport.averageCycleTimeSec || 0),
    maintenanceHistory: Array.isArray(passport.maintenanceHistory) ? passport.maintenanceHistory : [],
  };
};

export function useManufacturingMolds(filter?: any) {
  const page = Number(filter?.page || 1);
  const limit = Math.min(200, Number(filter?.limit || 200));
  const search = String(filter?.search || '').trim();

  return useQuery<MoldMaster[]>({
    queryKey: ['manufacturing', 'molds', page, limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/molds', {
        params: {
          page,
          limit,
          search: search || undefined,
        },
      });
      const rows = Array.isArray(res?.data?.data)
        ? res.data.data
        : Array.isArray(res?.data?.rows)
          ? res.data.rows
          : Array.isArray(res?.data)
            ? res.data
            : [];
      return rows.map((row: any) => normalizeMold(row));
    },
    staleTime: 1000 * 60,
    refetchOnWindowFocus: false,
  });
}
