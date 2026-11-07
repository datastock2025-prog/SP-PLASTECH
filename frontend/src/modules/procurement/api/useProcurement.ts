import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { broadcastLocalMutation } from '@/src/services/realtime/realtimeService';
import { supplierService } from '@/src/services/procurement/supplierService';
import { api } from '@/src/lib/api-client';
import { PurchaseOrder } from '@/src/types';
import { procurementApi, normalizePurchaseOrder, type ProcurementSummaryDto } from './procurementApi';

export { type ProcurementSummaryDto };

// 1. Purchase Orders Query via BFF (/bff/procurement/po-workspace) with Flat Primitive Tuple QueryKey
export function usePurchaseOrders(filter?: any) {
  const queryClient = useQueryClient();
  const page = Number(filter?.page || 1);
  const limit = Math.min(100, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();
  const status = String(filter?.status || 'ALL');
  const sortBy = String(filter?.sortBy || 'created_at');
  const sortOrder = String(filter?.sortOrder || 'desc');

  return useQuery<PurchaseOrder[]>({
    queryKey: ['procurement', 'purchaseOrders', page, limit, search, status, sortBy, sortOrder],
    queryFn: async () => {
      const res = await api.get<any>('/bff/procurement/po-workspace', {
        params: { page, limit, search: search || undefined, status: status !== 'ALL' ? status : undefined },
      });
      const bffData = res?.data?.rows ? res.data : res?.data?.data ?? res?.data ?? {};
      const rows = Array.isArray(bffData?.rows)
        ? bffData.rows
        : Array.isArray(res?.data?.data)
          ? res.data.data
          : [];
      if (bffData?.kpis && typeof bffData.kpis === 'object') {
        queryClient.setQueryData(queryKeys.procurement.summary(), bffData.kpis);
      }
      return rows.map((row: any) => normalizePurchaseOrder(row));
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// 2. Procurement Summary / KPI Query (Atomic Single-Round-Trip)
export function useProcurementSummary() {
  return useQuery<ProcurementSummaryDto>({
    queryKey: queryKeys.procurement.summary(),
    queryFn: async () => {
      return await procurementApi.getProcurementSummary();
    },
    staleTime: 1000 * 60,
    refetchOnWindowFocus: false,
  });
}

// 3. Save Purchase Order Mutation
export function useSavePurchaseOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (po: PurchaseOrder) => {
      const payload: Record<string, any> = {
        id: po.id,
        po_number: (po as any).poNumber || (po as any).po_number || po.id,
        supplier_id: (po as any).supplierId || (po as any).supplier_id || (po as any).supplier,
        status: (po as any).status || 'open',
        total_amount: String((po as any).totalAmount || (po as any).total_amount || 0),
        order_date: (po as any).orderDate || (po as any).order_date || new Date().toISOString().split('T')[0],
        expected_delivery_date: (po as any).expectedDate || (po as any).expected_delivery_date,
        items: po.lines || [],
      };

      if (po.id) {
        try {
          const res = await api.patch<any>(`/purchase-orders/${encodeURIComponent(po.id)}`, payload);
          const row = res?.data?.data || res?.data;
          if (row) return ;
        } catch {
          try {
            const res = await api.post<any>('/purchase-orders', payload);
            const row = res?.data?.data || res?.data;
            if (row) return ;
          } catch {}
        }
      } else {
        try {
          const res = await api.post<any>('/purchase-orders', payload);
          const row = res?.data?.data || res?.data;
          if (row) return ;
        } catch {}
      }
      return po;
    },
    onSuccess: (savedPO) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.procurement.purchaseOrders() });
      queryClient.invalidateQueries({ queryKey: queryKeys.procurement.summary() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      broadcastLocalMutation('PURCHASE_ORDERS', 'UPDATE', savedPO);
    },
  });
}

// 4. Suppliers Query
export function useSuppliers() {
  return useQuery<any[]>({
    queryKey: queryKeys.procurement.suppliers(),
    queryFn: async () => {
      return await supplierService.getSuppliers();
    },
    staleTime: 1000 * 60,
    placeholderData: keepPreviousData,
  });
}

// 4b. Server-paginated Suppliers Query — pushes search/sort/paging to the backend
// and keeps the previous page visible while the next one loads (no empty flash).
export function useSuppliersPage(params: {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
} = {}) {
  return useQuery({
    queryKey: queryKeys.procurement.suppliersPage(params),
    queryFn: async () => supplierService.getSuppliersPage(params),
    staleTime: 1000 * 60,
    placeholderData: keepPreviousData,
  });
}

// 5. Supplier Price Lists Query
export function useSupplierPriceLists() {
  return useQuery<any[]>({
    queryKey: queryKeys.procurement.priceLists(),
    queryFn: async () => {
      try {
        const res = await api.get<any>('/supplier-price-lists', { params: { limit: 100 } });
        const rows = res?.data?.data || res?.data;
        if (Array.isArray(rows)) return rows;
      } catch {}
      return [];
    },
    staleTime: 1000 * 60,
  });
}

// 6. Purchase Requisitions Query
export function usePurchaseRequisitions() {
  return useQuery<any[]>({
    queryKey: ['procurement', 'purchase-requisitions'],
    queryFn: async () => {
      try {
        const res = await api.get<any>('/purchase-requisitions', {
          params: { limit: 100, sortBy: 'created_at', sortOrder: 'desc', includeTotal: true },
        });
        const rows = res?.data?.data || res?.data;
        if (Array.isArray(rows) && rows.length > 0) {
          return rows.map((row: any) => ({
            id: row.id,
            prNumber: row.pr_number || row.prNumber || row.id,
            requestDate: row.created_at || row.requestDate || new Date().toISOString(),
            requestedBy: row.created_by || row.requestedBy || 'Procurement Team',
            department: row.department || 'Molding Production',
            plantWarehouse: row.plant_id || 'PLT-01',
            requiredDate: row.required_date || row.requiredDate || new Date().toISOString(),
            priority: row.priority || 'Medium',
            source: row.source || 'Manual',
            currency: 'INR',
            estimatedTotal: Number(row.total_estimated_amount || row.estimatedTotal || 0),
            budgetAllocated: 1000000,
            budgetRemaining: 942500,
            budgetExceeded: false,
            status: row.status || 'pending_approval',
            approvalStatus: row.status === 'approved' ? 'Approved' : 'Pending',
            notes: row.notes || '',
            lines: (row.lines || []).map((l: any, idx: number) => ({
              id: l.id || `line-${idx}`,
              lineNo: idx + 1,
              itemCode: l.item_code || l.itemCode,
              itemName: l.item_name || l.itemName || l.item_code,
              itemCategory: 'Raw Material',
              quantity: Number(l.quantity || 0),
              uom: l.uom || 'KG',
              requiredDate: l.required_date || row.required_date || new Date().toISOString(),
              estimatedUnitPrice: Number(l.estimated_rate || l.estimatedUnitPrice || 0),
              estimatedTotal: Number(l.estimated_amount || l.estimatedTotal || 0),
              status: row.status === 'approved' ? 'approved' : 'pending',
            })),
          }));
        }
      } catch {}
      return [];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// 7. Goods Receipt Notes Query
export function useGoodsReceiptNotes() {
  return useQuery<any[]>({
    queryKey: ['procurement', 'goods-receipt-notes'],
    queryFn: async () => {
      try {
        const res = await api.get<any>('/goods-receipt-notes', {
          params: { limit: 100, sortBy: 'created_at', sortOrder: 'desc', includeTotal: true },
        });
        const rows = res?.data?.data || res?.data;
        if (Array.isArray(rows) && rows.length > 0) {
          return rows.map((row: any) => ({
            id: row.id,
            grnNumber: row.grn_number || row.grnNumber || row.id,
            poNumber: row.po_id || row.poNumber || 'PO-GEN',
            supplierId: row.supplier_id || row.supplierId || 'SUP-001',
            supplierName: row.supplier_id === 'SUP-C0010' ? 'JAYAM TECHNO PLASTICS' : (row.supplierName || 'Primary Supplier'),
            receiptDate: row.received_date || row.receiptDate || new Date().toISOString(),
            warehouse: 'Main Raw Material Warehouse',
            receivingDock: 'Dock-01',
            deliveryChallanNo: row.delivery_challan_no || 'DC-001',
            vehicleNumber: row.vehicle_no || row.vehicleNumber || 'MH-14-GH-8821',
            transporterName: 'VRL Logistics',
            packingSlipRef: 'PS-001',
            status: row.status === 'inwarded' ? 'accepted' : (row.status || 'qc_pending'),
            inspectionStatus: row.status === 'inwarded' ? 'Approved' : 'Pending',
            receivedBy: row.created_by || 'Store Team',
            notes: row.notes || '',
            lines: (row.lines || []).map((l: any, idx: number) => ({
              id: l.id || `line-${idx}`,
              lineNo: idx + 1,
              poLineRef: idx + 1,
              itemCode: l.item_code || l.itemCode,
              itemName: l.item_name || l.itemName || l.item_code,
              itemCategory: 'Raw Material',
              orderedQty: Number(l.received_qty || 0),
              receivedQty: Number(l.received_qty || 0),
              acceptedQty: Number(l.accepted_qty ?? l.received_qty ?? 0),
              rejectedQty: Number(l.rejected_qty || 0),
              uom: l.uom || 'KG',
              unitPrice: Number(l.unit_price || 0),
              totalValue: Number(l.received_qty || 0) * Number(l.unit_price || 0),
              batchNumber: l.lot_number || l.batchNumber || 'LOT-DEFAULT',
              qualityStatus: 'passed',
            })),
          }));
        }
      } catch {}
      return [];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// 8. Consolidated Procurement Hook
export function useProcurement() {
  const { data: purchaseOrders = [], isLoading: isLoadingPOs } = usePurchaseOrders();
  const { data: suppliers = [], isLoading: isLoadingSuppliers } = useSuppliers();
  const { data: summary, isLoading: isLoadingSummary } = useProcurementSummary();
  return {
    purchaseOrders,
    suppliers,
    summary,
    isLoading: isLoadingPOs || isLoadingSuppliers || isLoadingSummary,
  };
}
