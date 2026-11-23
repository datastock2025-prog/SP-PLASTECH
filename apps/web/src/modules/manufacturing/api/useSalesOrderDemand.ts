// ============================================================================
// LIVE SALES-ORDER DEMAND — SP-PLASTECH ERP
// ----------------------------------------------------------------------------
// The JIT Production Schedule & Feasibility Engine previously derived "monthly
// SO demand" from the static INITIAL_MONTHLY_PLANS / INITIAL_PLASTIC_SALES_ORDERS
// seed arrays. This hook replaces that with LIVE sales orders pulled from the
// sales-orders API, so the demand KPI reflects real PostgreSQL data.
//
// It also exposes a per-item demand lookup so the composer can show the real
// remaining SO quantity for the selected SKU.
// ============================================================================

import { useQuery } from '@tanstack/react-query';
import { api } from '@/src/shared/api/http';
import { queryKeys } from '@/src/shared/queryKeys';

export interface LiveSalesOrderLine {
  itemCode: string;
  itemName?: string;
  orderedQty: number;
  deliveredQty: number;
  remainingQty: number;
  uom?: string;
}

export interface LiveSalesOrder {
  id: string;
  soNumber: string;
  customer: string;
  status: string;
  orderDate: string;
  deliveryDate: string;
  lines: LiveSalesOrderLine[];
}

function normalizeLine(l: any): LiveSalesOrderLine {
  const ordered = Number(l.orderedQty ?? l.ordered_qty ?? l.quantity ?? l.qty ?? 0) || 0;
  const delivered = Number(l.deliveredQty ?? l.delivered_qty ?? l.dispatchedQty ?? 0) || 0;
  const remaining =
    l.remainingQty !== undefined
      ? Number(l.remainingQty) || 0
      : Math.max(0, ordered - delivered);
  return {
    itemCode: String(l.itemCode || l.item_code || l.item || ''),
    itemName: l.itemName || l.item_name || l.name,
    orderedQty: ordered,
    deliveredQty: delivered,
    remainingQty: remaining,
    uom: l.uom || l.unit || 'PCS',
  };
}

function normalizeSalesOrder(row: any): LiveSalesOrder {
  const rawLines = Array.isArray(row.lines)
    ? row.lines
    : Array.isArray(row.items)
      ? row.items
      : [];
  return {
    id: String(row.soNumber || row.so_number || row.id || ''),
    soNumber: String(row.soNumber || row.so_number || row.id || ''),
    customer: String(row.customerName || row.customer_name || row.customer || row.customerId || ''),
    status: String(row.status || 'draft'),
    orderDate: String(row.orderDate || row.order_date || ''),
    deliveryDate: String(row.deliveryDate || row.delivery_date || ''),
    lines: rawLines.map(normalizeLine),
  };
}

/** Live sales orders (open/confirmed) from the sales-orders API. */
export function useLiveSalesOrders() {
  return useQuery<LiveSalesOrder[]>({
    queryKey: [...queryKeys.sales.orders(), 'live-demand'],
    queryFn: async () => {
      try {
        const res = await api.get<any>('/sales-orders', {
          params: { limit: 200, sortBy: 'created_at', sortOrder: 'desc' },
        });
        const rows = res?.data?.data || res?.data;
        if (Array.isArray(rows)) return rows.map(normalizeSalesOrder);
      } catch (e) {
        console.debug('[useLiveSalesOrders] REST error:', e);
      }
      return [];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

/**
 * Aggregate remaining SO demand per item code for a given month period
 * (e.g. "November 2026"). Only orders whose delivery/order date falls in the
 * period are counted; if no date is present the order is included.
 */
export function aggregateDemandByItem(
  orders: LiveSalesOrder[],
  monthPeriodName: string,
): Record<string, number> {
  const out: Record<string, number> = {};
  const monthKey = monthPeriodNameToKey(monthPeriodName);
  for (const so of orders) {
    const dateKey = (so.deliveryDate || so.orderDate || '').slice(0, 7);
    if (monthKey && dateKey && dateKey !== monthKey) continue;
    for (const line of so.lines) {
      if (!line.itemCode) continue;
      out[line.itemCode] = (out[line.itemCode] || 0) + line.remainingQty;
    }
  }
  return out;
}

/** "November 2026" -> "2026-11" */
export function monthPeriodNameToKey(monthPeriodName: string): string {
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const m = monthPeriodName.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!m) return '';
  const idx = months.indexOf(m[1]);
  if (idx < 0) return '';
  return `${m[2]}-${String(idx + 1).padStart(2, '0')}`;
}
