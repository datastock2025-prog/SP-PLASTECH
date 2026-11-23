// ============================================================================
// Engineering — Bill of Materials endpoints + Zod schemas.
// §1G Rule #7 — domain concerns live in the domain module, NOT in the shared
// transport. These schemas + endpoints were previously declared inside the
// legacy `src/lib/api-client.ts`; they now live here and use the ONE canonical
// HTTP client (`@/src/shared/api/http`).
// ============================================================================
import { z } from 'zod';
import { api } from '@/src/shared/api/http';

const numericField = (def: number = 0) =>
  z.preprocess((val) => {
    if (val === null || val === undefined || val === '') return def;
    const num = Number(val);
    return isNaN(num) ? def : num;
  }, z.number().default(def));

const stringField = (def: string = '') =>
  z.preprocess((val) => {
    if (val === null || val === undefined) return def;
    return String(val);
  }, z.string().default(def));

const booleanField = (def: boolean = true) =>
  z.preprocess((val) => {
    if (val === null || val === undefined) return def;
    if (typeof val === 'boolean') return val;
    if (val === 'true' || val === '1' || val === 1) return true;
    if (val === 'false' || val === '0' || val === 0) return false;
    return Boolean(val);
  }, z.boolean().default(def));

export const ItemMasterSchema = z.object({
  id: stringField(),
  code: z.string().min(1, 'Item Code is required'),
  name: z.string().min(1, 'Item Name is required'),
  category: stringField('Finished Good'),
  cat: stringField(),
  type: stringField('Finished Good'),
  stock: z.union([z.string(), z.number()]).default('0'),
  avail: z.union([z.string(), z.number()]).default('0'),
  wh: stringField('FG_WH_A'),
  plant: stringField('Plant 1 - Pimpri Auto-Hub'),
  lot: booleanField(true),
  qc: booleanField(true),
  status: stringField('active'),
  baseUOM: stringField('PCS'),
  base_uom: stringField(),
  desc: stringField(''),
  icon: stringField('◇'),
  approval: stringField('approved'),
  approval_status: stringField(),
  cost: numericField(0),
  standardCost: numericField(0),
  standard_cost: numericField(),
  sellingPrice: numericField(0),
  minStock: numericField(100),
  maxStock: numericField(5000),
  reorderPoint: numericField(500),
  reorderLevel: z.union([z.string(), z.number()]).optional(),
  reorder_level: z.union([z.string(), z.number()]).optional(),
  safetyStock: z.union([z.string(), z.number()]).optional(),
  safety_stock: z.union([z.string(), z.number()]).optional(),
  valuationMethod: stringField('FIFO'),
  valuation_method: stringField(),
  leadTime: stringField(),
  lead_time: stringField(),
  supplier: stringField(),
  cavityCount: numericField(1),
  cavity_count: numericField(),
  cycleTimeSec: numericField(0),
  cycleTime: numericField(),
  cycle_time: numericField(),
  cycle_time_seconds: numericField(),
  standardCycleTime: numericField(),
  partWeightGrams: numericField(),
  part_weight_grams: numericField(),
  netWeightGrams: numericField(),
  runnerWeightGrams: numericField(),
  runner_weight_grams: numericField(),
  shotWeightGrams: numericField(),
  shot_weight_grams: numericField(),
  moldToolId: stringField(),
  mold_tool_id: stringField(),
  mold_code: stringField(),
  resinType: stringField(),
  resin_type: stringField(),
  polymerGrade: stringField(),
  color: stringField(),
  hsnCode: stringField(),
  hsn_code: stringField(),
  itemGroup: stringField(),
  item_group: stringField(),
  imageUrl: stringField(),
  image_url: stringField(),
  technicalDocUrl: stringField(),
  technical_doc_url: stringField(),
  processingMethod: stringField(),
  processing_method: stringField(),
  defaultWarehouse: stringField(),
  default_warehouse: stringField(),
  defaultBin: stringField(),
  default_bin: stringField(),
  createdOn: stringField(),
}).passthrough();

export type ItemMasterDto = z.infer<typeof ItemMasterSchema>;

export const PaginatedItemsResponseSchema = z.object({
  items: z.array(ItemMasterSchema),
  totalCount: z.number(),
  page: z.number(),
  limit: z.number(),
  hasMore: z.boolean(),
});

export type PaginatedItemsResponse = z.infer<typeof PaginatedItemsResponseSchema>;

export const BomSchema = z.object({
  id: stringField(),
  item_code: stringField(),
  itemCode: stringField(),
  parent: stringField(),
  parentName: stringField(),
  version: z.union([z.string(), z.number()]).transform((v) => String(v || '1.0')).default('1.0'),
  status: stringField('draft'),
  components: z.array(z.any()).default([]),
  lines: z.array(z.any()).default([]),
  created_at: z.any().optional(),
  updated_at: z.any().optional(),
}).passthrough();

export type BomDto = z.infer<typeof BomSchema>;

function unpackBomRow(row: any): BomDto {
  const rawLines = Array.isArray(row.lines)
    ? row.lines
    : Array.isArray(row.components)
      ? row.components
      : [];
  const meta =
    rawLines.find((l: any) => l && typeof l === 'object' && l._bomMeta)?._bomMeta ||
    row._bomMeta ||
    {};
  const cleanLines = rawLines
    .filter((l: any) => !(l && l._bomMetaOnly))
    .map((l: any) => {
      if (!l || typeof l !== 'object') return l;
      const { _bomMeta, ...rest } = l;
      return rest;
    });

  return BomSchema.parse({
    ...meta,
    ...row,
    item_code: row.item_code || row.itemCode || meta.parent || '',
    parent: row.item_code || row.itemCode || meta.parent || '',
    parentName: meta.parentName || meta.bomName || row.parentName || row.item_code || '',
    version: row.bom_version || meta.bomVersion || (typeof row.version === 'string' ? row.version : `${row.version || '1.0'}`),
    status: row.status || meta.status || 'draft',
    lines: cleanLines,
    components: cleanLines,
  });
}

export const bomEndpoints = {
  async getBoms(): Promise<BomDto[]> {
    try {
      const res = await api.get<any>('/bill-of-materials', {
        params: { limit: 100, sortBy: 'created_at', sortOrder: 'desc' },
      });
      const rows = res?.data?.data || res?.data;
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map(unpackBomRow);
      }
    } catch (e) {
      console.warn('[bomEndpoints.getBoms] Direct REST note:', e);
    }
    return [];
  },

  async getBomById(id: string): Promise<BomDto | null> {
    try {
      const res = await api.get<any>(`/bill-of-materials/${encodeURIComponent(id)}`);
      const row = res?.data?.data || res?.data;
      if (row && typeof row === 'object' && row.id) {
        return unpackBomRow(row);
      }
    } catch (e: any) {
      if (e?.status === 404 || e?.code === 'NOT_FOUND') return null;
      console.warn('[bomEndpoints.getBomById] Direct REST note:', e);
    }
    return null;
  },

  async saveBom(bom: Partial<BomDto>): Promise<BomDto> {
    const b: any = bom;
    const rawLines = Array.isArray(b.lines) ? [...b.lines] : Array.isArray(b.components) ? [...b.components] : [];
    const cleanLines = rawLines.filter((l: any) => !(l && l._bomMetaOnly));
    const bomMeta = {
      parent: b.item_code || b.itemCode || b.parent,
      parentName: b.parentName || b.bomName,
      bomName: b.bomName || b.parentName,
      bomVersion: b.bom_version || b.bomVersion || b.version || '1.0',
      mfgCategory: b.mfgCategory || 'Formula / Recipe BOM',
      executionToggles: b.executionToggles || {
        multiLevelEnabled: Boolean(b.multiLevelEnabled),
        allowSubstitutes: Boolean(b.allowSubstitutes),
        allowRegrind: Boolean(b.allowRegrind),
        requireQualityInspection: Boolean(b.requireQualityInspection),
        requireCustomerApproval: Boolean(b.requireCustomerApproval),
        autoCreateSecondaryWO: Boolean(b.autoCreateSecondaryWO),
      },
      multiLevelEnabled: b.multiLevelEnabled,
      allowSubstitutes: b.allowSubstitutes,
      allowRegrind: b.allowRegrind,
      requireQualityInspection: b.requireQualityInspection,
      requireCustomerApproval: b.requireCustomerApproval,
      autoCreateSecondaryWO: b.autoCreateSecondaryWO,
      cycleTimeSource: b.cycleTimeSource,
      defaultInputLocation: b.defaultInputLocation,
      defaultWipLocation: b.defaultWipLocation,
      defaultFgLocation: b.defaultFgLocation,
      defaultSecondaryLocation: b.defaultSecondaryLocation,
      secondaryOperations: b.secondaryOperations || [],
      routingResources: b.routingResources || [],
      scrapConfig: b.scrapConfig,
      qualityConfig: b.qualityConfig,
      documents: b.documents || [],
      costRollup: b.costRollup,
      batchSize: b.batchSize,
      batchUOM: b.batchUOM || b.baseUOM,
      yieldPct: b.yieldPct,
      scrapPct: b.scrapPct,
      processType: b.processType,
      standardCost: b.standardCost,
      routings: b.routings || [],
      machineMoldReqs: b.machineMoldReqs,
    };
    cleanLines.push({ _bomMetaOnly: true, _bomMeta: bomMeta });

    const payload: Record<string, any> = {
      ...b,
      id: b.id,
      item_code: b.item_code || b.itemCode || b.parent,
      bom_version: b.bom_version || b.bomVersion || b.version || '1.0',
      status: b.status || 'draft',
      lines: cleanLines,
    };

    if (b.id) {
      try {
        const res = await api.patch<any>(`/bill-of-materials/${encodeURIComponent(b.id)}`, payload);
        const row = res?.data?.data || res?.data;
        if (row && typeof row === 'object') {
          return unpackBomRow(row);
        }
      } catch (patchErr: any) {
        // A brand-new BOM carries a generated id (bomCode) but does not exist
        // server-side yet, so the PATCH fails (404 not-found, or 400
        // VERSION_REQUIRED because there is no OCC version to match). Fall back
        // to a create (POST) for ANY PATCH failure — a genuine update conflict
        // would still be surfaced by the subsequent POST if it also fails.
        console.warn('[saveBom] PATCH failed, falling back to POST', {
          id: b.id,
          status: patchErr?.status,
          code: patchErr?.code,
          message: patchErr?.message,
        });
        const postRes = await api.post<any>('/bill-of-materials', payload);
        const postRow = postRes?.data?.data || postRes?.data;
        if (postRow && typeof postRow === 'object') {
          return unpackBomRow(postRow);
        }
        throw patchErr;
      }
    } else {
      const postRes = await api.post<any>('/bill-of-materials', payload);
      const postRow = postRes?.data?.data || postRes?.data;
      if (postRow && typeof postRow === 'object') {
        return unpackBomRow(postRow);
      }
    }

    throw new Error('Failed to save Bill of Materials: no data returned from server');
  },

  async deleteBom(id: string): Promise<boolean> {
    try {
      await api.delete(`/bill-of-materials/${encodeURIComponent(id)}`);
      return true;
    } catch {
      return false;
    }
  },

  async explodeBom(id: string, qty: number = 1): Promise<any> {
    const res = await api.get<any>(`/bill-of-materials/${id}/explode?qty=${qty}`);
    return res?.data?.data || res?.data || res;
  },

  async releaseBom(id: string): Promise<any> {
    const res = await api.post<any>(`/bill-of-materials/${id}/release`, {});
    return res?.data?.data || res?.data || res;
  },

  async getBomLines(bomId: string): Promise<any[]> {
    try {
      const res = await api.get<any>('/bom-lines', {
        params: { 'where[bom_id]': bomId, limit: 100, sortBy: 'line_no', sortOrder: 'asc' },
      });
      const rows = res?.data?.data || res?.data;
      if (Array.isArray(rows)) return rows;
    } catch {}
    return [];
  },

  async saveBomLine(line: Record<string, any>): Promise<any> {
    if (line.id) {
      try {
        const res = await api.patch<any>(`/bom-lines/${encodeURIComponent(line.id)}`, line);
        const row = res?.data?.data || res?.data;
        if (row) return row;
      } catch {}
    }
    const res = await api.post<any>('/bom-lines', line);
    return res?.data?.data || res?.data || line;
  },

  async deleteBomLine(id: string): Promise<boolean> {
    try {
      await api.delete(`/bom-lines/${encodeURIComponent(id)}`);
      return true;
    } catch {
      return false;
    }
  },
};
