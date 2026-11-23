import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { broadcastLocalMutation } from '@/src/services/realtime/realtimeService';
import { supplierService } from '@/src/services/procurement/supplierService';
import { api } from '@/src/shared/api/http';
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
          if (row) return normalizePurchaseOrder(row);
        } catch {
          try {
            const res = await api.post<any>('/purchase-orders', payload);
            const row = res?.data?.data || res?.data;
            if (row) return normalizePurchaseOrder(row);
          } catch {}
        }
      } else {
        try {
          const res = await api.post<any>('/purchase-orders', payload);
          const row = res?.data?.data || res?.data;
          if (row) return normalizePurchaseOrder(row);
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
        if (Array.isArray(rows)) {
          // Normalize snake_case REST rows -> camelCase view model so every
          // consumer (e.g. SupplierDetailView "Items Supplied") reads one shape.
          return rows.map((r: any) => ({
            ...r,
            id: String(r.id ?? r.priceListId ?? ''),
            priceListId: r.priceListId ?? r.price_list_id ?? r.id,
            supplierId: r.supplierId ?? r.supplier_id,
            supplierName: r.supplierName ?? r.supplier_name,
            groupCategory: r.groupCategory ?? r.group_category,
            itemCode: r.itemCode ?? r.item_code ?? '',
            itemName: r.itemName ?? r.item_name ?? '',
            uom: r.uom ?? 'KG',
            currency: r.currency ?? 'INR',
            unitPrice: Number(r.unitPrice ?? r.unit_price ?? 0),
            effectiveFrom: r.effectiveFrom ?? r.effective_from,
            effectiveTo: r.effectiveTo ?? r.effective_to,
            moq: Number(r.moq ?? 0),
            leadTimeDays: Number(r.leadTimeDays ?? r.lead_time_days ?? 0),
            priceType: r.priceType ?? r.price_type ?? 'Fixed',
            status: r.status ?? 'Active',
          }));
        }
      } catch {}
      return [];
    },
    staleTime: 1000 * 60,
  });
}

// 5b. Save Supplier Price List Mutation — live POST/PATCH, then broadcast on the
// event bus so every screen/tab in the tenant invalidates and refetches.
export function useSaveSupplierPriceList() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (entry: Record<string, any>) => {
      const payload: Record<string, any> = {
        price_list_id: entry.priceListId || entry.price_list_id,
        supplier_id: entry.supplierId || entry.supplier_id,
        supplier_name: entry.supplierName || entry.supplier_name,
        group_category: entry.groupCategory || entry.group_category,
        item_code: entry.itemCode || entry.item_code,
        item_name: entry.itemName || entry.item_name,
        uom: entry.uom,
        currency: entry.currency,
        unit_price: String(entry.unitPrice ?? entry.unit_price ?? 0),
        effective_from: entry.effectiveFrom || entry.effective_from,
        effective_to: entry.effectiveTo || entry.effective_to,
        moq: String(entry.moq ?? 0),
        lead_time_days: Number(entry.leadTimeDays ?? entry.lead_time_days ?? 0),
        price_type: entry.priceType || entry.price_type || 'Fixed',
        index_reference: entry.indexReference || entry.index_reference,
        base_index_value: String(entry.baseIndexValue ?? entry.base_index_value ?? 0),
        adjustment_formula: entry.adjustmentFormula || entry.adjustment_formula,
        freight_included: Boolean(entry.freightIncluded ?? entry.freight_included),
        packing_included: Boolean(entry.packingIncluded ?? entry.packing_included),
        tax_pct: String(entry.taxPct ?? entry.tax_pct ?? 0),
        status: entry.status || 'Active',
        tiers: entry.tiers || [],
      };
      const id = entry.id;
      if (id) {
        const res = await api.patch<any>(`/supplier-price-lists/${encodeURIComponent(id)}`, payload);
        return res?.data?.data || res?.data || entry;
      }
      const res = await api.post<any>('/supplier-price-lists', payload);
      return res?.data?.data || res?.data || entry;
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.procurement.priceLists() });
      broadcastLocalMutation('SUPPLIER_PRICE_LISTS', 'UPDATE', saved);
    },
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
            requestedBy: row.created_by || row.requestedBy || '',
            department: row.department || '',
            plantWarehouse: row.plant_id || '',
            requiredDate: row.required_date || row.requiredDate || new Date().toISOString(),
            priority: row.priority || 'Medium',
            source: row.source || 'Manual',
            currency: row.currency || 'INR',
            estimatedTotal: Number(row.total_estimated_amount || row.estimatedTotal || 0),
            // Budget is not a PR column yet — surface 0 (unknown) rather than a
            // fabricated allocation so the UI never shows fake budget headroom.
            budgetAllocated: Number(row.budget_allocated || 0),
            budgetRemaining: Number(row.budget_remaining || 0),
            budgetExceeded: Boolean(row.budget_exceeded),
            status: row.status || 'pending_approval',
            approvalStatus: row.status === 'approved' ? 'Approved' : 'Pending',
            notes: row.notes || '',
            lines: (row.lines || []).map((l: any, idx: number) => ({
              id: l.id || `line-${idx}`,
              lineNo: idx + 1,
              itemCode: l.item_code || l.itemCode,
              itemName: l.item_name || l.itemName || l.item_code,
              itemCategory: l.item_category || l.itemCategory || '',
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
            poNumber: row.po_id || row.poNumber || '',
            supplierId: row.supplier_id || row.supplierId || '',
            supplierName: row.supplier_name || row.supplierName || '',
            receiptDate: row.received_date || row.receiptDate || new Date().toISOString(),
            // Warehouse/dock/transporter/packing are not GRN columns yet — surface
            // the real value when present, otherwise blank (never a fabricated one).
            warehouse: row.warehouse || row.warehouse_name || '',
            receivingDock: row.receiving_dock || row.receivingDock || '',
            deliveryChallanNo: row.delivery_challan_no || row.deliveryChallanNo || '',
            vehicleNumber: row.vehicle_no || row.vehicleNumber || '',
            transporterName: row.transporter_name || row.transporterName || '',
            packingSlipRef: row.packing_slip_ref || row.packingSlipRef || '',
            status: row.status === 'inwarded' ? 'accepted' : (row.status || 'qc_pending'),
            inspectionStatus: row.status === 'inwarded' ? 'Approved' : 'Pending',
            receivedBy: row.created_by || row.receivedBy || '',
            notes: row.notes || '',
            lines: (row.lines || []).map((l: any, idx: number) => ({
              id: l.id || `line-${idx}`,
              lineNo: idx + 1,
              poLineRef: idx + 1,
              itemCode: l.item_code || l.itemCode,
              itemName: l.item_name || l.itemName || l.item_code,
              itemCategory: l.item_category || l.itemCategory || '',
              orderedQty: Number(l.ordered_qty ?? l.received_qty ?? 0),
              receivedQty: Number(l.received_qty || 0),
              acceptedQty: Number(l.accepted_qty ?? l.received_qty ?? 0),
              rejectedQty: Number(l.rejected_qty || 0),
              uom: l.uom || 'KG',
              unitPrice: Number(l.unit_price || 0),
              totalValue: Number(l.received_qty || 0) * Number(l.unit_price || 0),
              batchNumber: l.lot_number || l.batchNumber || '',
              qualityStatus: l.quality_status || l.qualityStatus || 'pending',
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

// 7b. Save Goods Receipt Note Mutation — live POST/PATCH to /goods-receipt-notes.
// Previously the GRN screen only mutated local React state, so inwarded receipts
// never reached PostgreSQL. This persists the GRN header + lines and invalidates
// the GRN/PO/summary queries so the grids refresh from the server.
export function useSaveGoodsReceiptNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (grn: Record<string, any>) => {
      const payload: Record<string, any> = {
        grn_number: grn.grnNumber || grn.grn_number || grn.id,
        po_id: grn.poNumber || grn.po_id || grn.poId,
        supplier_id: grn.supplierId || grn.supplier_id,
        supplier_invoice_no: grn.supplierInvoiceNo || grn.supplier_invoice_no,
        vehicle_no: grn.vehicleNumber || grn.vehicle_no,
        received_date: grn.receiptDate || grn.received_date || new Date().toISOString().split('T')[0],
        status: grn.status || 'qc_pending',
        total_amount: String(grn.totalAmount ?? grn.total_amount ?? 0),
        notes: grn.notes || '',
        lines: (grn.lines || []).map((l: any) => ({
          item_code: l.itemCode || l.item_code,
          item_name: l.itemName || l.item_name,
          received_qty: Number(l.receivedQty ?? l.currentReceivedQty ?? l.received_qty ?? 0),
          accepted_qty: Number(l.acceptedQty ?? l.accepted_qty ?? 0),
          rejected_qty: Number(l.rejectedQty ?? l.rejected_qty ?? 0),
          uom: l.uom || 'KG',
          unit_price: Number(l.unitPrice ?? l.unit_price ?? 0),
          lot_number: l.lotBatchNumber || l.batchNumber || l.lot_number,
        })),
      };
      const id = grn.id;
      if (id) {
        try {
          const res = await api.patch<any>(`/goods-receipt-notes/${encodeURIComponent(id)}`, payload);
          return res?.data?.data || res?.data || grn;
        } catch {
          const res = await api.post<any>('/goods-receipt-notes', payload);
          return res?.data?.data || res?.data || grn;
        }
      }
      const res = await api.post<any>('/goods-receipt-notes', payload);
      return res?.data?.data || res?.data || grn;
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['procurement', 'goods-receipt-notes'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.procurement.purchaseOrders() });
      queryClient.invalidateQueries({ queryKey: queryKeys.procurement.summary() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      broadcastLocalMutation('GOODS_RECEIPT_NOTES', 'UPDATE', saved);
    },
  });
}

// 7c. Inward a GRN to inventory — transactional backend endpoint that posts the
// received lines to the stock movement ledger, increments item stock and upserts
// the warehouse_stock projection. This is the "send to warehouse" step.
export function useInwardGoodsReceiptNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (grnId: string) => {
      const res = await api.post<any>(`/goods-receipt-notes/${encodeURIComponent(grnId)}/inward`, {});
      return res?.data?.data || res?.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['procurement', 'goods-receipt-notes'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.warehouse.stock() });
      queryClient.invalidateQueries({ queryKey: queryKeys.masterData.items() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    },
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
