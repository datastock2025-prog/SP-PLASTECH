import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/src/shared/api/http';
import type {
  ItemsWorkspaceBffResponse,
  BomWorkspaceBffResponse,
  SalesOrderListRowBffDTO,
  SalesWorkspaceKpiBffDTO,
  PurchaseOrderListRowBffDTO,
  ProcurementWorkspaceKpiBffDTO,
  WarehouseStockListRowBffDTO,
  WarehouseWorkspaceKpiBffDTO,
  WorkOrderListRowBffDTO,
  ManufacturingWorkspaceKpiBffDTO,
  JournalEntryListRowBffDTO,
  FinanceWorkspaceKpiBffDTO,
  BffPaginationMeta,
} from '@/packages/contracts/bff';

// ============================================================================
// END-TO-END BFF (BACKEND FOR FRONTEND) CLIENT & TANSTACK QUERY v5 HOOKS
// Single round-trip screen hydration + server-side SQL projection & formatting
// ============================================================================

export const bffApi = {
  async getItemsWorkspace(params: Record<string, any> = {}): Promise<ItemsWorkspaceBffResponse> {
    const res = await api.get<any>('/bff/masterdata/items-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as ItemsWorkspaceBffResponse;
  },

  async getItemFullDetail(idOrCode: string): Promise<any> {
    const res = await api.get<any>(`/bff/masterdata/items/${encodeURIComponent(idOrCode)}`);
    return res?.data?.data ?? res?.data;
  },

  async getBomWorkspace(params: Record<string, any> = {}): Promise<BomWorkspaceBffResponse> {
    const res = await api.get<any>('/bff/engineering/bom-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as BomWorkspaceBffResponse;
  },

  async getSalesWorkspace(params: Record<string, any> = {}): Promise<{
    data: { rows: SalesOrderListRowBffDTO[]; kpis: SalesWorkspaceKpiBffDTO };
    meta: BffPaginationMeta;
  }> {
    const res = await api.get<any>('/bff/sales/orders-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as any;
  },

  async getProcurementWorkspace(params: Record<string, any> = {}): Promise<{
    data: { rows: PurchaseOrderListRowBffDTO[]; kpis: ProcurementWorkspaceKpiBffDTO };
    meta: BffPaginationMeta;
  }> {
    const res = await api.get<any>('/bff/procurement/po-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as any;
  },

  async getWarehouseWorkspace(params: Record<string, any> = {}): Promise<{
    data: { rows: WarehouseStockListRowBffDTO[]; kpis: WarehouseWorkspaceKpiBffDTO };
    meta: BffPaginationMeta;
  }> {
    const res = await api.get<any>('/bff/warehouse/stock-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as any;
  },

  async getManufacturingWorkspace(params: Record<string, any> = {}): Promise<{
    data: { rows: WorkOrderListRowBffDTO[]; kpis: ManufacturingWorkspaceKpiBffDTO };
    meta: BffPaginationMeta;
  }> {
    const res = await api.get<any>('/bff/manufacturing/shopfloor-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as any;
  },

  async getFinanceWorkspace(params: Record<string, any> = {}): Promise<{
    data: { rows: JournalEntryListRowBffDTO[]; kpis: FinanceWorkspaceKpiBffDTO };
    meta: BffPaginationMeta;
  }> {
    const res = await api.get<any>('/bff/finance/ledger-workspace', { params });
    return (res?.data?.rows ? res : res?.data) as any;
  },
};

// ── Hover / Action Detail Prefetcher (0ms Modal & Drawer Opening) ───────────
export function usePrefetchItemDetailBff() {
  const queryClient = useQueryClient();
  return useCallback(
    (idOrCode?: string) => {
      if (!idOrCode) return;
      void queryClient.prefetchQuery({
        queryKey: ['masterData', 'itemDetail', idOrCode],
        queryFn: () => bffApi.getItemFullDetail(idOrCode),
        staleTime: 1000 * 60 * 5,
      });
    },
    [queryClient]
  );
}

// ── Domain Workspace BFF Hooks (Flat Primitive Tuple QueryKeys) ─────────────

export function useBomWorkspaceBff(params: { page?: number; limit?: number; search?: string; status?: string } = {}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 50));
  const search = params.search?.trim() || '';
  const status = params.status || 'ALL';

  return useQuery({
    queryKey: ['bff', 'engineering', 'bomWorkspace', page, limit, search, status] as const,
    queryFn: () => bffApi.getBomWorkspace({ page, limit, search, status }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

export function useSalesWorkspaceBff(params: { page?: number; limit?: number; search?: string; status?: string } = {}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 50));
  const search = params.search?.trim() || '';
  const status = params.status || 'ALL';

  return useQuery({
    queryKey: ['bff', 'sales', 'ordersWorkspace', page, limit, search, status] as const,
    queryFn: () => bffApi.getSalesWorkspace({ page, limit, search, status }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

export function useProcurementWorkspaceBff(
  params: { page?: number; limit?: number; search?: string; status?: string } = {}
) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 50));
  const search = params.search?.trim() || '';
  const status = params.status || 'ALL';

  return useQuery({
    queryKey: ['bff', 'procurement', 'poWorkspace', page, limit, search, status] as const,
    queryFn: () => bffApi.getProcurementWorkspace({ page, limit, search, status }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

export function useWarehouseWorkspaceBff(params: { page?: number; limit?: number; search?: string } = {}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 50));
  const search = params.search?.trim() || '';

  return useQuery({
    queryKey: ['bff', 'warehouse', 'stockWorkspace', page, limit, search] as const,
    queryFn: () => bffApi.getWarehouseWorkspace({ page, limit, search }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

export function useManufacturingWorkspaceBff(
  params: { page?: number; limit?: number; search?: string; status?: string } = {}
) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 50));
  const search = params.search?.trim() || '';
  const status = params.status || 'ALL';

  return useQuery({
    queryKey: ['bff', 'manufacturing', 'shopfloorWorkspace', page, limit, search, status] as const,
    queryFn: () => bffApi.getManufacturingWorkspace({ page, limit, search, status }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

export function useFinanceWorkspaceBff(params: { page?: number; limit?: number; status?: string } = {}) {
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(1, params.limit || 50));
  const status = params.status || 'ALL';

  return useQuery({
    queryKey: ['bff', 'finance', 'ledgerWorkspace', page, limit, status] as const,
    queryFn: () => bffApi.getFinanceWorkspace({ page, limit, status }),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
}

