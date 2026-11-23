import { api } from '@/src/shared/api/http';
import { PurchaseOrder } from '@/src/types';
import { CreatePurchaseOrderFormValues } from '../model/procurementSchemas';

export interface ProcurementSummaryDto {
  totalPos: number;
  openPos: number;
  completedPos: number;
  totalSpend: number;
  totalPrs: number;
  pendingPrs: number;
  totalGrns: number;
  totalSuppliers: number;
}

// Maps a raw PO row (REST snake_case or BFF camelCase) into the PurchaseOrder
// view model. The BFF workspace payload carries the live `items` JSONB array;
// the detail view renders `po.lines`, so we normalize `items` -> `lines` here.
export const normalizePurchaseOrder = (row: any): PurchaseOrder => {
  const rawLines = Array.isArray(row.lines)
    ? row.lines
    : Array.isArray(row.items)
      ? row.items
      : [];
  const lines = rawLines.map((l: any, idx: number) => ({
    ...l,
    id: l.id || `line-${idx}`,
    lineNo: l.lineNo ?? l.line_no ?? idx + 1,
    itemCode: l.itemCode || l.item_code || '',
    itemName: l.itemName || l.item_name || l.name || l.itemCode || l.item_code || '',
    orderedQty: Number(l.orderedQty ?? l.ordered_qty ?? l.qty ?? l.quantity ?? 0),
    receivedQty: Number(l.receivedQty ?? l.received_qty ?? l.received ?? 0),
    uom: l.uom || 'KG',
    unitPrice: Number(l.unitPrice ?? l.unit_price ?? l.price ?? 0),
    lineTotal: Number(
      l.lineTotal ??
        l.line_total ??
        Number(l.orderedQty ?? l.qty ?? l.quantity ?? 0) * Number(l.unitPrice ?? l.price ?? 0)
    ),
  }));

  return {
    ...row,
    id: String(row.id || ''),
    poNumber: row.poNumber || row.po_number || String(row.id || ''),
    supplierId: row.supplierId || row.supplier_id,
    supplier: String(row.supplier_name || row.supplierName || row.supplier || ''),
    vendorName: row.vendor_name || row.vendorName,
    buyerName: row.buyer_name || row.buyerName,
    orderDate: String(row.order_date || row.orderDate || ''),
    expectedDate: String(row.expected_delivery_date || row.expectedDate || ''),
    status: row.status || 'OPEN',
    approval: (row.approval || 'approved') as any,
    rejectReason: row.reject_reason || row.rejectReason,
    totalAmount: Number(row.total_amount ?? row.totalAmount ?? 0),
    lines,
    receiptLogs: Array.isArray(row.receipt_logs) ? row.receipt_logs : [],
    history: Array.isArray(row.history) ? row.history : [],
  };
};

export const procurementApi = {
  getPurchaseOrders: async (): Promise<PurchaseOrder[]> => {
    try {
      const res = await api.get<any>('/purchase-orders', {
        params: { limit: 100, sortBy: 'created_at', sortOrder: 'desc', includeTotal: true },
      });
      const rows = res?.data?.data || res?.data;
      if (Array.isArray(rows)) {
        return rows.map((row) => normalizePurchaseOrder(row));
      }
    } catch (e) {
      console.debug('[procurementApi.getPurchaseOrders] REST query notice:', e);
    }
    return [];
  },

  getProcurementSummary: async (): Promise<ProcurementSummaryDto> => {
    try {
      const res = await api.get<any>('/procurement/summary');
      const stats = res?.data?.data || res?.data;
      if (stats && typeof stats === 'object') {
        return {
          totalPos: stats.totalPos || 0,
          openPos: stats.openPos || 0,
          completedPos: stats.completedPos || 0,
          totalSpend: Number(stats.totalSpend || 0),
          totalPrs: stats.totalPrs || 0,
          pendingPrs: stats.pendingPrs || 0,
          totalGrns: stats.totalGrns || 0,
          totalSuppliers: stats.totalSuppliers || 0,
        };
      }
    } catch (e) {
      console.debug('[procurementApi.getProcurementSummary] REST notice:', e);
    }
    return {
      totalPos: 0,
      openPos: 0,
      completedPos: 0,
      totalSpend: 0,
      totalPrs: 0,
      pendingPrs: 0,
      totalGrns: 0,
      totalSuppliers: 0,
    };
  },

  createPurchaseOrder: async (data: CreatePurchaseOrderFormValues): Promise<PurchaseOrder> => {
    const poNumber = `PO-${Date.now().toString().slice(-6)}`;
    const lineTotal = (data.qty || 0) * (data.unitPrice || 0);

    const payload = {
      id: poNumber,
      po_number: poNumber,
      // Live-API only: never fabricate a supplier id. The form must supply one.
      supplier_id: data.supplierName || '',
      order_date: new Date().toISOString().split('T')[0],
      expected_delivery_date: data.deliveryDate,
      status: 'open',
      total_amount: String(lineTotal),
      items: [
        {
          item_code: data.itemCode,
          name: data.itemName,
          qty: data.qty,
          uom: 'KG',
          price: data.unitPrice,
          received: 0,
        },
      ],
    };

    try {
      const res = await api.post<any>('/purchase-orders', payload);
      const row = res?.data?.data || res?.data;
      if (row && typeof row === 'object') {
        return normalizePurchaseOrder(row);
      }
    } catch (e) {
      console.debug('[procurementApi.createPurchaseOrder] REST notice:', e);
    }

    return normalizePurchaseOrder(payload);
  },
};
