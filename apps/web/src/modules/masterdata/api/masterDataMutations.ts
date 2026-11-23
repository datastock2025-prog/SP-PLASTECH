// ============================================================================
// MASTER-DATA MUTATION BRIDGE — SP-PLASTECH ERP
// ----------------------------------------------------------------------------
// The master-data screens (MachineMasterViews, BomMasterViews, ItemMasterViews)
// emit *frontend* domain objects (MachineMaster / BomMaster / ItemMaster) whose
// shape differs from the REST API contract (machines/items/bill-of-materials).
// These helpers translate the UI object into the exact API payload and POST /
// PATCH it, so the previously no-op `onCreateMachine` / `onCreateBom` /
// `onCreateItem` sinks persist to PostgreSQL instead of silently dropping data.
//
// No mock/static data: every value comes from the caller (live UI state).
// ============================================================================

import { api } from '@/src/shared/api/http';
import type { MachineMaster, BomMaster, ItemMaster } from '../../../types';

/** Parse a tonnage string like "250T" / "250" into an integer (default 1). */
function parseTonnage(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(1, Math.round(raw));
  const m = String(raw ?? '').match(/(\d+(?:\.\d+)?)/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 1;
}

/**
 * Map a UI MachineMaster into the machines API payload.
 * API contract (insertMachineSchema): { id?, code, name, tonnage(int), plant,
 * status, brand, model, hourly_rate, plant_id? }
 */
export function toMachineApiPayload(m: MachineMaster): Record<string, any> {
  const id = m.id || m.code || `IMM-${Date.now()}`;
  return {
    id,
    code: m.code || id,
    name: m.name,
    tonnage: parseTonnage(m.tonnage),
    plant: (m as any).plant || m.line || 'Plant 1',
    status: m.status || 'idle',
    brand: (m as any).brand || m.type || 'Injection Molding Machine',
    model: (m as any).model || m.line || '',
    hourly_rate: typeof m.hourlyRate === 'number' ? m.hourlyRate : 0,
  };
}

/** Persist a machine (create or update) to /machines. Returns the saved row. */
export async function persistMachine(m: MachineMaster): Promise<any> {
  const payload = toMachineApiPayload(m);
  const res = await api.post<any>('/machines', payload);
  return res?.data?.data ?? res?.data ?? payload;
}

/** Delete a machine by id from /machines. */
export async function removeMachine(id: string): Promise<void> {
  await api.delete(`/machines/${encodeURIComponent(id)}`);
}

/**
 * Map a UI BomMaster into the bill-of-materials API payload.
 * API contract (insertBillOfMaterialsSchema): { id?, item_code, bom_version,
 * status, lines[], plant_id? }. Lines carry componentItemCode + quantityPerUnit.
 */
export function toBomApiPayload(b: BomMaster): Record<string, any> {
  const itemCode = b.itemCode || b.parent;
  const lines = (b.lines || []).map((l: any, idx: number) => ({
    lineNo: l.sequence ?? idx + 1,
    componentItemCode: l.item || l.componentItemCode,
    componentItemName: l.name || l.componentItemName || l.item,
    category: l.category || 'Raw Material',
    quantityPerUnit: Number(l.qty ?? l.quantityPerUnit ?? 0),
    uom: l.uom || 'KG',
    scrapPct: Number(l.scrapPct ?? l.scrap ?? 0),
    isCritical: Boolean(l.isCritical),
    notes: l.instructions || l.notes || '',
  }));
  return {
    id: b.id,
    item_code: itemCode,
    bom_version: b.version || b.revision || 'v1.0',
    status: b.status || 'draft',
    lines,
  };
}

/** Persist a BOM (create or update) to /bill-of-materials. Returns saved row. */
export async function persistBom(b: BomMaster): Promise<any> {
  const payload = toBomApiPayload(b);
  const res = await api.post<any>('/bill-of-materials', payload);
  return res?.data?.data ?? res?.data ?? payload;
}

/** Delete a BOM by id from /bill-of-materials. */
export async function removeBom(id: string): Promise<void> {
  await api.delete(`/bill-of-materials/${encodeURIComponent(id)}`);
}

/**
 * Map a UI ItemMaster into the items API payload.
 * API contract (itemCreateSchema): { code, name, category, entityType, unit,
 * stock, ... }. The UI uses `type`/`cat`/`baseUOM`; translate to API names.
 */
export function toItemApiPayload(i: ItemMaster): Record<string, any> {
  const t = String(i.type || '');
  const entityType =
    t === 'Finished Good' || t === 'Finished Goods'
      ? 'finished_good'
      : t === 'Semi-Finished Good' || t === 'Semi-Finished' || t === 'WIP'
        ? 'semi_finished'
        : 'raw_material';
  return {
    code: i.code,
    name: i.name,
    category: i.category || i.cat || i.itemGroup || 'General',
    entityType,
    unit: i.baseUOM || 'KG',
    stock: Number(i.stock ?? 0) || 0,
    minStock: Number(i.minStock ?? 0) || 0,
    maxStock: Number(i.maxStock ?? 0) || 0,
    reorderPoint: Number(i.reorderPoint ?? 0) || 0,
    cost: Number(i.cost ?? i.standardCost ?? 0) || 0,
    sellingPrice: Number(i.sellingPrice ?? 0) || 0,
    status: i.status || 'active',
    // NOTE: `approval` is intentionally NOT sent. The server owns this field —
    // it is written only by the approval workflow decision route
    // (POST /approval-requests/:id/decide), which enforces SoD + the
    // admin-configured approver steps. A new SKU starts as 'draft' server-side.
    routingDestination: i.routingDestination,
    partWeightGrams: i.partWeightGrams,
    runnerWeightGrams: i.runnerWeightGrams,
    cavityCount: i.cavityCount,
    cycleTimeSeconds: i.cycleTimeSec ?? i.cycleTime,
    moldCode: i.moldToolId,
    description: i.description || i.desc,
    itemGroup: i.itemGroup,
    resinType: i.resinType,
    color: i.color,
    hsnCode: i.hsnCode || i.hsCode,
    supplier: i.supplier,
    leadTime: i.leadTime,
    defaultWarehouse: i.wh,
    defaultBin: i.defaultLocation,
  };
}

/** Persist an item (create or update) to /items. Returns the saved row. */
export async function persistItem(i: ItemMaster): Promise<any> {
  const payload = toItemApiPayload(i);
  if (i.id) {
    const res = await api.patch<any>(`/items/${encodeURIComponent(i.id)}`, payload);
    return res?.data?.data ?? res?.data ?? payload;
  }
  const res = await api.post<any>('/items', payload);
  return res?.data?.data ?? res?.data ?? payload;
}

/** Delete an item by code from /items. */
export async function removeItem(code: string): Promise<void> {
  await api.delete(`/items/${encodeURIComponent(code)}`);
}
