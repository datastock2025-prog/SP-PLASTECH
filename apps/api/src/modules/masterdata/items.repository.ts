import { eq, and, isNull, sql, desc, asc, or, ilike, inArray, getTableColumns, SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { items, auditLogs } from '../../schema/business.js';
import { decodeCursor, encodeCursor, type PaginationMeta } from '../../core/pagination.js';
import { ITEM_BFF_LIST_COLUMNS } from '../../bff/projectors/index.js';
import { formatItemListRow } from '../../bff/formatters/index.js';
import type { ItemListRowBffDTO } from '../../bff/contracts/index.js';

// Fields a client must never set (tenancy, identity, OCC, audit, soft delete)
const PROTECTED_FIELDS = [
  'id', 'tenantId', 'version', 'deletedAt', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy',
  'tenant_id', 'deleted_at', 'created_at', 'updated_at', 'created_by', 'updated_by',
] as const;

const NUMERIC_FIELDS = new Set([
  'stock', 'minStock', 'maxStock', 'reorderPoint', 'cost', 'sellingPrice',
  'partWeightGrams', 'runnerWeightGrams', 'cavityCount', 'cycleTime',
  'cycleTimeSeconds', 'safetyStock'
]);

const EXTENDED_METADATA_KEYS = [
  'plant', 'type', 'mfi', 'density', 'moistureLimit', 'moistureSensitive', 'polymerGrade',
  'additivePercentage', 'masterbatchDosage', 'carrierResin', 'heatStability',
  'packagingStandard', 'boxDimensions', 'unitsPerPack', 'machineCompat', 'spareClass',
  'regrind', 'samplingPlan', 'approvedLab', 'qualityTestParams', 'coaRequired',
  'lot', 'qc', 'expiryControlled', 'fefoPicking', 'shelfLifeDays',
  'purchaseUOM', 'salesUOM', 'stockUOM', 'productionUOM', 'conversions',
  'priceTier', 'salesMoq', 'purchaseMoq', 'gstRate',
  'workflowRoute', 'workflowPriority', 'creationNotes', 'documents',
  'approvedBy', 'approvedOn', 'rejectedBy', 'rejectedOn', 'rejectedReason',
  'isWip', 'isDol', 'isAssembly', 'isDeflash', 'shotWeightGrams', 'netWeightGrams',
] as const;

function normalizeInputWithMetadata(
  raw: Record<string, any> | undefined,
  existingMetadata?: Record<string, any> | null
): Record<string, any> {
  if (!raw) return {};
  const d: Record<string, any> = { ...raw };

  // Map frontend ItemMaster aliases to DB columns if DB column not explicitly set
  if (d.category === undefined && d.cat !== undefined) d.category = d.cat;
  if (d.entityType === undefined && d.type !== undefined) d.entityType = d.type;
  if (d.unit === undefined && d.baseUOM !== undefined) d.unit = d.baseUOM;
  if (d.description === undefined && d.desc !== undefined) d.description = d.desc;
  if (d.defaultWarehouse === undefined && d.wh !== undefined) d.defaultWarehouse = d.wh;
  if (d.defaultBin === undefined && d.locationCode !== undefined) d.defaultBin = d.locationCode;
  if (d.reorderPoint === undefined && d.reorderLevel !== undefined) d.reorderPoint = d.reorderLevel;
  if (d.moldCode === undefined && (d.moldToolId !== undefined || d.machineCompat !== undefined)) {
    d.moldCode = d.moldToolId || d.machineCompat;
  }
  if (d.hsnCode === undefined && d.hsCode !== undefined) d.hsnCode = d.hsCode;
  if (d.cost === undefined && (d.standardCost !== undefined || d.standardPurchasePrice !== undefined)) {
    d.cost = d.standardCost ?? d.standardPurchasePrice;
  }
  if (d.sellingPrice === undefined && (d.standardSalesPrice !== undefined || d.price !== undefined)) {
    d.sellingPrice = d.standardSalesPrice ?? d.price;
  }
  if (d.cycleTime === undefined && d.standardCycleTime !== undefined) d.cycleTime = d.standardCycleTime;
  if (d.cycleTimeSeconds === undefined && (d.standardCycleTime !== undefined || d.cycleTime !== undefined)) {
    d.cycleTimeSeconds = d.standardCycleTime ?? d.cycleTime;
  }
  if (d.imageUrl === undefined && d.itemImage !== undefined) d.imageUrl = d.itemImage;
  if (d.technicalDocUrl === undefined && Array.isArray(d.documents) && d.documents.length > 0) {
    d.technicalDocUrl = d.documents[0]?.url || d.documents[0]?.link || '';
  }

  // Merge extended attributes into metadata JSONB
  const mergedMeta: Record<string, any> = {
    ...(typeof existingMetadata === 'object' && existingMetadata !== null ? existingMetadata : {}),
    ...(typeof d.metadata === 'object' && d.metadata !== null ? d.metadata : {}),
  };

  for (const key of EXTENDED_METADATA_KEYS) {
    if (d[key] !== undefined) {
      mergedMeta[key] = d[key];
    }
  }

  if (Object.keys(mergedMeta).length > 0) {
    d.metadata = mergedMeta;
  }

  return d;
}

function hydrateItemRow(row: any): ItemRow {
  if (!row) return row;
  const { deletedAt: _deletedAt, _fullCount, ...cleanRow } = row;
  const meta = (typeof cleanRow.metadata === 'object' && cleanRow.metadata !== null) ? cleanRow.metadata : {};
  return {
    ...meta,
    ...cleanRow,
    // Keep metadata.type and metadata.plant accessible at top level
    type: meta.type || cleanRow.entityType || 'Finished Good',
    plant: meta.plant || cleanRow.plant || 'Plant 1 - Pimpri Auto-Hub',
  } as ItemRow;
}

function sanitize<T extends Record<string, any>>(data: T | undefined): Partial<T> {
  const out: Record<string, any> = {};
  const columns = items as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(data ?? {})) {
    if ((PROTECTED_FIELDS as readonly string[]).includes(k)) continue;
    if (!(k in columns) || v === undefined) continue; // reject unknown fields
    if (NUMERIC_FIELDS.has(k)) {
      if (typeof v === 'number') {
        out[k] = isNaN(v) ? '0' : String(v);
      } else if (typeof v === 'string') {
        const cleaned = v.replace(/[^0-9.-]/g, '');
        out[k] = cleaned && !isNaN(Number(cleaned)) ? cleaned : '0';
      } else {
        out[k] = '0';
      }
      if (k === 'cavityCount') {
        out[k] = Math.max(1, Math.round(Number(out[k])) || 1);
      }
    } else {
      out[k] = typeof v === 'string' ? v.trim() : v;
    }
  }
  return out as Partial<T>;
}

const SORTABLE = new Set([
  'code', 'name', 'category', 'status', 'approval', 'stock', 'cost', 'sellingPrice', 'createdAt', 'updatedAt',
]);

export type ItemRow = typeof items.$inferSelect;
export type NewItemInput = typeof items.$inferInsert;

export interface ItemListOptions {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  itemType?: string;
  status?: string;
  approval?: string;
  /** When true, hide rejected items (used for non-admin callers). */
  excludeRejected?: boolean;
  /**
   * Release gate: when true, only items whose approval is 'approved'/'released'
   * are returned. Downstream screens (BOM, procurement, warehouse, sales) MUST
   * pass this so unapproved items never leak out of Item Master.
   */
  releasedOnly?: boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  plantId?: string;
  cursor?: string;
  mode?: 'cursor' | 'offset';
}

export interface ItemSummaryMetrics {
  total: number;
  finishedGoods: number;
  rawMaterials: number;
  masterbatch: number;
  regrind: number;
  pending: number;
  drafts: number;
  rejected: number;
  lowStock: number;
  active: number;
  /** Per-canonical-type counts so the KPI chip row can show all 10 item types. */
  byType: Record<string, number>;
}

const IS_MASTERBATCH = sql`(${items.entityType} = 'Masterbatch' OR ${items.category} = 'Masterbatch')`;
const IS_REGRIND = sql`(NOT ${IS_MASTERBATCH} AND (${items.entityType} = 'Regrind' OR ${items.category} IN ('Regrind', 'Purge & Lumps Recovery')))`;
const IS_RAW_MATERIAL = sql`(NOT ${IS_MASTERBATCH} AND NOT ${IS_REGRIND} AND (${items.entityType} IN ('Raw Material', 'Raw Materials', 'Packaging Material', 'Consumable') OR ${items.category} IN ('Raw Material', 'Raw Materials', 'Virgin Raw Polymer', 'Packaging & Boxes', 'Consumables & Tooling Spares')))`;
const IS_FINISHED_GOOD = sql`(NOT ${IS_MASTERBATCH} AND NOT ${IS_REGRIND} AND NOT ${IS_RAW_MATERIAL})`;

/**
 * Canonical 10 item types (wizard order). Each maps to a mutually-exclusive
 * predicate so the per-type counts sum to `total` (no double counting).
 * The 4 legacy buckets (Finished Good / Raw Material / Masterbatch / Regrind)
 * keep their existing predicates; the remaining 6 are matched on entityType
 * (falling back to category) and exclude the legacy buckets.
 */
const CANONICAL_ITEM_TYPES = [
  'Raw Material',
  'Additive',
  'Masterbatch',
  'Colorant',
  'Regrind',
  'Semi-Finished Good',
  'Finished Good',
  'Packing',
  'Spare Part',
  'Consumable',
] as const;

function typePredicate(type: string): SQL {
  switch (type) {
    case 'Masterbatch':
      return IS_MASTERBATCH;
    case 'Regrind':
      return IS_REGRIND;
    case 'Raw Material':
      return IS_RAW_MATERIAL;
    case 'Finished Good':
      return IS_FINISHED_GOOD;
    default: {
      // Remaining 6 types: match entityType (or category) and exclude the
      // legacy buckets so counts stay mutually exclusive.
      const match = sql`(${items.entityType} = ${type} OR ${items.category} = ${type})`;
      return sql`(NOT ${IS_MASTERBATCH} AND NOT ${IS_REGRIND} AND NOT ${IS_RAW_MATERIAL} AND ${match})`;
    }
  }
}

export class DrizzleItemRepository {
  /**
   * Aggregate Metrics: executes a single round-trip query calculating all status metrics
   */
  async getSummary(db: NodePgDatabase<any>, tenantId: string): Promise<ItemSummaryMetrics> {
    // One round-trip: status metrics + a per-canonical-type count for all 10 types.
    const typeCountSelect: Record<string, SQL<number>> = {};
    for (const t of CANONICAL_ITEM_TYPES) {
      typeCountSelect[`t_${t}`] = sql<number>`count(*) FILTER (WHERE ${typePredicate(t)})::int`;
    }

    const [summary] = await db
      .select({
        total: sql<number>`count(*)::int`,
        finishedGoods: sql<number>`count(*) FILTER (WHERE ${IS_FINISHED_GOOD})::int`,
        rawMaterials: sql<number>`count(*) FILTER (WHERE ${IS_RAW_MATERIAL})::int`,
        masterbatch: sql<number>`count(*) FILTER (WHERE ${IS_MASTERBATCH})::int`,
        regrind: sql<number>`count(*) FILTER (WHERE ${IS_REGRIND})::int`,
        pending: sql<number>`count(*) FILTER (WHERE ${items.approval} = 'pending')::int`,
        drafts: sql<number>`count(*) FILTER (WHERE ${items.approval} = 'draft')::int`,
        rejected: sql<number>`count(*) FILTER (WHERE ${items.approval} = 'rejected')::int`,
        lowStock: sql<number>`count(*) FILTER (WHERE ${items.stock} <= 0 OR ${items.status} = 'low' OR ${items.stock} <= ${items.reorderPoint})::int`,
        active: sql<number>`count(*) FILTER (WHERE ${items.status} = 'active' AND (${items.approval} IS NULL OR ${items.approval} IN ('approved', 'released')))::int`,
        ...typeCountSelect,
      })
      .from(items)
      .where(and(eq(items.tenantId, tenantId), isNull(items.deletedAt)));

    if (!summary) {
      return {
        total: 0,
        finishedGoods: 0,
        rawMaterials: 0,
        masterbatch: 0,
        regrind: 0,
        pending: 0,
        drafts: 0,
        rejected: 0,
        lowStock: 0,
        active: 0,
        byType: Object.fromEntries(CANONICAL_ITEM_TYPES.map((t) => [t, 0])),
      };
    }

    const byType: Record<string, number> = {};
    for (const t of CANONICAL_ITEM_TYPES) {
      byType[t] = Number((summary as any)[`t_${t}`] ?? 0);
    }

    return { ...(summary as any), byType } as ItemSummaryMetrics;
  }

  /**
   * Dual-Engine Item Catalog (Keyset Cursor for infinite virtual streaming + Indexed Offset for compliance page jumping)
   */
  async findPaginated(
    db: NodePgDatabase<any>,
    tenantId: string,
    opts: ItemListOptions = {}
  ): Promise<{ data: ItemRow[]; meta: PaginationMeta }> {
    const isCursorMode = opts.cursor !== undefined || opts.mode === 'cursor';
    const limit = Math.min(100, Math.max(1, Number(opts.limit || 20)));

    const conditions: SQL[] = [
      eq(items.tenantId, tenantId),
      isNull(items.deletedAt),
    ];

    if (opts.plantId) {
      conditions.push(eq(items.plantId, opts.plantId));
    }
    if (opts.category && opts.category !== 'All') {
      conditions.push(eq(items.category, opts.category));
    }
    if (opts.itemType) {
      if (opts.itemType === 'Finished Good') {
        conditions.push(IS_FINISHED_GOOD);
      } else if (opts.itemType === 'Raw Material') {
        conditions.push(IS_RAW_MATERIAL);
      } else if (opts.itemType === 'Masterbatch') {
        conditions.push(IS_MASTERBATCH);
      } else if (opts.itemType === 'Regrind') {
        conditions.push(IS_REGRIND);
      }
    }
    if (opts.status && opts.status !== 'ALL') {
      conditions.push(eq(items.status, opts.status));
    }
    if (opts.approval && opts.approval !== 'ALL') {
      conditions.push(eq(items.approval, opts.approval));
    } else if (opts.excludeRejected) {
      // Non-admins must never see rejected items; enforced in SQL so pagination
      // counts and page sizes stay correct (no client-side page shrinking).
      conditions.push(sql`(${items.approval} IS NULL OR ${items.approval} <> 'rejected')`);
    }
    if (opts.search && opts.search.trim()) {
      const q = `%${opts.search.trim()}%`;
      conditions.push(
        or(
          ilike(items.code, q),
          ilike(items.name, q),
          ilike(items.description, q),
          ilike(items.moldCode, q),
          ilike(items.supplier, q)
        )!
      );
    }

    // Engine 1: Keyset Cursor Seek (O(1) seek for high-throughput infinite virtualization)
    if (isCursorMode) {
      const cursor = decodeCursor(opts.cursor);
      if (cursor) {
        conditions.push(
          sql`(${items.createdAt}, ${items.id}) < (${cursor.t}::timestamptz, ${cursor.id}::uuid)`
        );
      }

      // Query limit + 1 to detect hasMore in single round-trip without count overhead
      const rows = await db
        .select()
        .from(items)
        .where(and(...conditions))
        .orderBy(desc(items.createdAt), desc(items.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const data = (hasMore ? rows.slice(0, limit) : rows).map(hydrateItemRow) as ItemRow[];
      const last = data[data.length - 1];
      const nextCursor =
        hasMore && last
          ? encodeCursor({ t: new Date(last.createdAt).toISOString(), id: last.id })
          : null;

      return {
        data,
        meta: {
          mode: 'cursor',
          limit,
          hasMore,
          nextCursor,
        },
      };
    }

    // Engine 2: Indexed Offset-Limit (Allows arbitrary middle-page jumping, e.g. "Page 47")
    const page = Math.max(1, Number(opts.page || 1));
    const offset = (page - 1) * limit;
    const whereClause = and(...conditions);

    // Sort order (allowlist only)
    const sortKey = opts.sortBy && SORTABLE.has(opts.sortBy) ? opts.sortBy : 'createdAt';
    const sortField = (items as any)[sortKey];
    const orderFn = opts.sortOrder === 'asc' ? asc : desc;

    // Single-pass query: full schema rows + window function count(*) OVER()
    const rows = await db
      .select({
        ...getTableColumns(items),
        _fullCount: sql<number>`count(*) OVER()::int`,
      })
      .from(items)
      .where(whereClause)
      .orderBy(orderFn(sortField))
      .limit(limit)
      .offset(offset);

    let total = 0;
    if (rows.length > 0) {
      total = Number(rows[0]._fullCount ?? rows.length);
    } else if (offset > 0) {
      // Fallback count only when requesting an out-of-bounds page (offset > 0 and 0 rows returned)
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(items)
        .where(whereClause);
      total = Number(count || 0);
    }

    return {
      data: rows.map(hydrateItemRow) as ItemRow[],
      meta: {
        mode: 'offset',
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        hasMore: page * limit < total,
      },
    };
  }

  /**
   * BFF Lean Paginated List:
   * Projects only scalar table columns + SQL JSONB path scalars (`ITEM_BFF_LIST_COLUMNS`)
   * and formats rows on the server via `formatItemListRow` (~93% smaller payload).
   */
  async findLeanPaginated(
    db: NodePgDatabase<any>,
    tenantId: string,
    opts: ItemListOptions = {}
  ): Promise<{ data: ItemListRowBffDTO[]; meta: PaginationMeta }> {
    const limit = Math.min(Math.max(1, Number(opts.limit || 50)), 100);
    const page = Math.max(1, Number(opts.page || 1));
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [eq(items.tenantId, tenantId), isNull(items.deletedAt)];

    if (opts.plantId) {
      conditions.push(eq(items.plantId, opts.plantId));
    }
    if (opts.category && opts.category !== 'All' && opts.category !== 'ALL') {
      conditions.push(eq(items.category, opts.category));
    }
    if (opts.itemType && opts.itemType !== 'ALL') {
      if (opts.itemType === 'Finished Good') {
        conditions.push(IS_FINISHED_GOOD);
      } else if (opts.itemType === 'Raw Material') {
        conditions.push(IS_RAW_MATERIAL);
      } else if (opts.itemType === 'Masterbatch') {
        conditions.push(IS_MASTERBATCH);
      } else if (opts.itemType === 'Regrind') {
        conditions.push(IS_REGRIND);
      } else {
        conditions.push(or(eq(items.entityType, opts.itemType), eq(items.category, opts.itemType))!);
      }
    }
    if (opts.status && opts.status !== 'ALL') {
      conditions.push(eq(items.status, opts.status.toLowerCase()));
    }
    if (opts.approval && opts.approval !== 'ALL') {
      conditions.push(eq(items.approval, opts.approval.toLowerCase()));
    } else if (opts.excludeRejected) {
      conditions.push(sql`(${items.approval} IS NULL OR ${items.approval} <> 'rejected')`);
    }
    if (opts.releasedOnly) {
      // Release gate: only approved/released items may leave Item Master.
      conditions.push(sql`${items.approval} IN ('approved', 'released')`);
    }
    if (opts.search && opts.search.trim()) {
      const q = `%${opts.search.trim()}%`;
      // All five columns are trigram-indexed (code/name/moldCode/supplier in
      // 20261031000006, description in 20261109000000) so ILIKE '%..%' stays
      // index-assisted instead of a sequential scan.
      conditions.push(
        or(
          ilike(items.code, q),
          ilike(items.name, q),
          ilike(items.description, q),
          ilike(items.moldCode, q),
          ilike(items.supplier, q)
        )!
      );
    }

    const whereClause = and(...conditions);
    const sortKey = opts.sortBy && SORTABLE.has(opts.sortBy) ? opts.sortBy : 'createdAt';
    const sortField = (items as any)[sortKey];
    const orderFn = opts.sortOrder === 'asc' ? asc : desc;

    const rows = await db
      .select({
        ...ITEM_BFF_LIST_COLUMNS,
        // Authoritative filtered total via a window aggregate — evaluated once
        // per query, so the client never has to guess the count from page length.
        _fullCount: sql<number>`count(*) OVER()::int`,
      })
      .from(items)
      .where(whereClause)
      .orderBy(orderFn(sortField))
      .limit(limit)
      .offset(offset);

    let total = 0;
    if (rows.length > 0) {
      total = Number((rows[0] as any)._fullCount ?? rows.length);
    } else if (offset > 0) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(items)
        .where(whereClause);
      total = Number(count || 0);
    }

    return {
      data: rows.map((r) => formatItemListRow(r as any)),
      meta: {
        mode: 'offset',
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        hasMore: page * limit < total,
      },
    };
  }

  /**
   * BFF Workspace (single round-trip):
   * Returns the lean paginated page AND the tenant-wide KPI summary in ONE query.
   *
   * The KPI aggregates are computed with `count(*) FILTER (...)` window functions
   * over the tenant partition, so they are evaluated once per query regardless of
   * page size — no second `getSummary` round-trip, no N+1.
   *
   * NOTE: KPIs are intentionally tenant-wide (not filtered by the active search)
   * so the header chips stay stable while the user filters the grid.
   */
  async findLeanWorkspace(
    db: NodePgDatabase<any>,
    tenantId: string,
    opts: ItemListOptions = {}
  ): Promise<{ data: ItemListRowBffDTO[]; meta: PaginationMeta; kpis: ItemSummaryMetrics }> {
    const limit = Math.min(Math.max(1, Number(opts.limit || 50)), 100);
    const page = Math.max(1, Number(opts.page || 1));
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [eq(items.tenantId, tenantId), isNull(items.deletedAt)];

    if (opts.plantId) {
      conditions.push(eq(items.plantId, opts.plantId));
    }
    if (opts.category && opts.category !== 'All' && opts.category !== 'ALL') {
      conditions.push(eq(items.category, opts.category));
    }
    if (opts.itemType && opts.itemType !== 'ALL') {
      if (opts.itemType === 'Finished Good') {
        conditions.push(IS_FINISHED_GOOD);
      } else if (opts.itemType === 'Raw Material') {
        conditions.push(IS_RAW_MATERIAL);
      } else if (opts.itemType === 'Masterbatch') {
        conditions.push(IS_MASTERBATCH);
      } else if (opts.itemType === 'Regrind') {
        conditions.push(IS_REGRIND);
      } else {
        conditions.push(or(eq(items.entityType, opts.itemType), eq(items.category, opts.itemType))!);
      }
    }
    if (opts.status && opts.status !== 'ALL') {
      conditions.push(eq(items.status, opts.status.toLowerCase()));
    }
    if (opts.approval && opts.approval !== 'ALL') {
      conditions.push(eq(items.approval, opts.approval.toLowerCase()));
    } else if (opts.excludeRejected) {
      conditions.push(sql`(${items.approval} IS NULL OR ${items.approval} <> 'rejected')`);
    }
    if (opts.releasedOnly) {
      // Release gate: only approved/released items may leave Item Master.
      conditions.push(sql`${items.approval} IN ('approved', 'released')`);
    }
    if (opts.search && opts.search.trim()) {
      const q = `%${opts.search.trim()}%`;
      conditions.push(
        or(
          ilike(items.code, q),
          ilike(items.name, q),
          ilike(items.description, q),
          ilike(items.moldCode, q),
          ilike(items.supplier, q)
        )!
      );
    }

    const whereClause = and(...conditions);
    const sortKey = opts.sortBy && SORTABLE.has(opts.sortBy) ? opts.sortBy : 'createdAt';
    const sortField = (items as any)[sortKey];
    const orderFn = opts.sortOrder === 'asc' ? asc : desc;

    // Tenant-wide KPI partition (independent of the filtered page conditions).
    const tenantPartition = sql`PARTITION BY ${items.tenantId}`;

    // Per-canonical-type window aggregates so the KPI chip row can show all 10
    // item types without a second round-trip.
    const typeKpiSelect: Record<string, SQL<number>> = {};
    for (const t of CANONICAL_ITEM_TYPES) {
      typeKpiSelect[`_kpiType_${t}`] = sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${typePredicate(t)}) OVER (${tenantPartition})::int`;
    }

    const rows = await db
      .select({
        ...ITEM_BFF_LIST_COLUMNS,
        // Authoritative filtered total (respects search/filters) via a window
        // aggregate — evaluated once per query, no second COUNT round-trip.
        _fullCount: sql<number>`count(*) OVER()::int`,
        // Tenant-wide KPI aggregates (window FILTER over the tenant partition).
        _kpiTotal: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL) OVER (${tenantPartition})::int`,
        _kpiFinishedGoods: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${IS_FINISHED_GOOD}) OVER (${tenantPartition})::int`,
        _kpiRawMaterials: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${IS_RAW_MATERIAL}) OVER (${tenantPartition})::int`,
        _kpiMasterbatch: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${IS_MASTERBATCH}) OVER (${tenantPartition})::int`,
        _kpiRegrind: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${IS_REGRIND}) OVER (${tenantPartition})::int`,
        _kpiPending: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${items.approval} = 'pending') OVER (${tenantPartition})::int`,
        _kpiDrafts: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${items.approval} = 'draft') OVER (${tenantPartition})::int`,
        _kpiRejected: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${items.approval} = 'rejected') OVER (${tenantPartition})::int`,
        _kpiLowStock: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND (${items.stock} <= 0 OR ${items.status} = 'low' OR ${items.stock} <= ${items.reorderPoint})) OVER (${tenantPartition})::int`,
        _kpiActive: sql<number>`count(*) FILTER (WHERE ${items.deletedAt} IS NULL AND ${items.status} = 'active' AND (${items.approval} IS NULL OR ${items.approval} IN ('approved', 'released'))) OVER (${tenantPartition})::int`,
        ...typeKpiSelect,
      })
      .from(items)
      .where(whereClause)
      .orderBy(orderFn(sortField))
      .limit(limit)
      .offset(offset);

    let total = 0;
    if (rows.length > 0) {
      total = Number((rows[0] as any)._fullCount ?? rows.length);
    } else if (offset > 0) {
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(items)
        .where(whereClause);
      total = Number(count || 0);
    }

    // KPIs come from the window columns; when the page is empty (offset beyond
    // the last row) fall back to the dedicated single-query summary.
    let kpis: ItemSummaryMetrics;
    if (rows.length > 0) {
      const r = rows[0] as any;
      const byType: Record<string, number> = {};
      for (const t of CANONICAL_ITEM_TYPES) {
        byType[t] = Number(r[`_kpiType_${t}`] ?? 0);
      }
      kpis = {
        total: Number(r._kpiTotal ?? 0),
        finishedGoods: Number(r._kpiFinishedGoods ?? 0),
        rawMaterials: Number(r._kpiRawMaterials ?? 0),
        masterbatch: Number(r._kpiMasterbatch ?? 0),
        regrind: Number(r._kpiRegrind ?? 0),
        pending: Number(r._kpiPending ?? 0),
        drafts: Number(r._kpiDrafts ?? 0),
        rejected: Number(r._kpiRejected ?? 0),
        lowStock: Number(r._kpiLowStock ?? 0),
        active: Number(r._kpiActive ?? 0),
        byType,
      };
    } else {
      kpis = await this.getSummary(db, tenantId);
    }

    return {
      data: rows.map((r) => formatItemListRow(r as any)),
      meta: {
        mode: 'offset',
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        hasMore: page * limit < total,
      },
      kpis,
    };
  }

  /**
   * Find single item by ID with multi-tenant isolation
   */
  async findById(db: NodePgDatabase<any>, tenantId: string, id: string): Promise<ItemRow | null> {
    const [row] = await db
      .select()
      .from(items)
      .where(and(eq(items.tenantId, tenantId), eq(items.id, id), isNull(items.deletedAt)))
      .limit(1);

    return row ? hydrateItemRow(row) : null;
  }

  /**
   * Find single item by Code with multi-tenant isolation
   */
  async findByCode(db: NodePgDatabase<any>, tenantId: string, code: string): Promise<ItemRow | null> {
    const [row] = await db
      .select()
      .from(items)
      .where(and(eq(items.tenantId, tenantId), eq(items.code, code), isNull(items.deletedAt)))
      .limit(1);

    return row ? hydrateItemRow(row) : null;
  }

  /**
   * Create SKU with multi-tenant assignment and audit stamping
   */
  async create(
    db: NodePgDatabase<any>,
    tenantId: string,
    data: Partial<NewItemInput>,
    actorId: string
  ): Promise<ItemRow> {
    const normalized = normalizeInputWithMetadata(data as any, null);
    const clean = sanitize(normalized);
    const [created] = await db
      .insert(items)
      .values({
        ...clean,
        code: String(clean.code ?? '').trim(),
        name: String(clean.name ?? '').trim(),
        category: clean.category!,
        tenantId,
        createdBy: actorId,
        updatedBy: actorId,
        version: 1,
      } as any)
      .returning();

    const hydrated = hydrateItemRow(created);
    try {
      await db.insert(auditLogs).values({
        tenantId,
        entityType: 'items',
        entityId: created.code || created.id,
        action: 'CREATE',
        changedFields: Object.keys(clean),
        oldValues: null,
        newValues: hydrated as any,
        performedBy: actorId,
      });
    } catch (_) {}

    return hydrated;
  }

  /**
   * Update SKU with OCC (Optimistic Concurrency Control) version check
   */
  async update(
    db: NodePgDatabase<any>,
    tenantId: string,
    id: string,
    expectedVersion: number,
    data: Partial<NewItemInput>,
    actorId: string
  ): Promise<ItemRow | null> {
    const existing = await this.findById(db, tenantId, id);
    const normalized = normalizeInputWithMetadata(data as any, (existing as any)?.metadata);
    const clean = sanitize(normalized);
    const [updated] = await db
      .update(items)
      .set({
        ...clean,
        updatedBy: actorId,
        version: sql`${items.version} + 1`,
        updatedAt: new Date(),
      } as any)
      .where(
        and(
          eq(items.tenantId, tenantId),
          eq(items.id, id),
          eq(items.version, expectedVersion),
          isNull(items.deletedAt)
        )
      )
      .returning();

    if (!updated) return null;
    const hydrated = hydrateItemRow(updated);
    try {
      const action =
        (data as any)?.approval === 'approved' && existing?.approval !== 'approved'
          ? 'APPROVE'
          : (data as any)?.approval === 'rejected' && existing?.approval !== 'rejected'
          ? 'REJECT'
          : 'UPDATE';
      const changedFields = Object.keys(clean).filter(
        (k) => JSON.stringify((existing as any)?.[k]) !== JSON.stringify((updated as any)?.[k])
      );
      await db.insert(auditLogs).values({
        tenantId,
        entityType: 'items',
        entityId: updated.code || updated.id,
        action,
        changedFields: changedFields.length ? changedFields : Object.keys(clean),
        oldValues: (existing as any) ?? null,
        newValues: hydrated as any,
        performedBy: actorId,
      });
    } catch (_) {}

    return hydrated;
  }

  /**
   * Soft delete SKU
   */
  async softDelete(
    db: NodePgDatabase<any>,
    tenantId: string,
    id: string,
    actorId: string
  ): Promise<boolean> {
    const existing = await this.findById(db, tenantId, id);
    const [deleted] = await db
      .update(items)
      .set({
        deletedAt: new Date(),
        updatedBy: actorId,
      })
      .where(and(eq(items.tenantId, tenantId), eq(items.id, id), isNull(items.deletedAt)))
      .returning({ id: items.id, code: items.code });

    if (deleted) {
      try {
        await db.insert(auditLogs).values({
          tenantId,
          entityType: 'items',
          entityId: deleted.code || deleted.id,
          action: 'DELETE',
          changedFields: ['deletedAt'],
          oldValues: (existing as any) ?? null,
          newValues: { deletedAt: new Date().toISOString() },
          performedBy: actorId,
        });
      } catch (_) {}
    }

    return Boolean(deleted);
  }
}

export const itemRepository = new DrizzleItemRepository();
