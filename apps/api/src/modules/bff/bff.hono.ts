/**
 * BFF (Backend-For-Frontend) — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated verbatim from the legacy Express `bffRoutes(r)` router. Composes all
 * 8 read-only aggregation endpoints (items-workspace, item detail, BOM, sales,
 * procurement, warehouse, manufacturing, finance ledger, create-item reference)
 * as a single chained Hono app so that `hc<AppType>` can infer route types.
 *
 * Preserves: `UUID_REGEX`, `NO_STORE`, the per-tenant `createItemReferenceCache`
 * (30s TTL), `Server-Timing` headers, and every projector/formatter call.
 *
 * NOTE: the legacy router took only `(r)`; here `auth` is injected into the
 * factory and the shared `honoSession(auth)` bridge resolves the actor.
 */
import { Hono, type Context, type Next } from 'hono';
import { and, asc, desc, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { ctx } from '../../core/query.js';
import { itemRepository } from '../masterdata/items.repository.js';
import {
  BOM_BFF_LIST_COLUMNS,
  SO_BFF_LIST_COLUMNS,
  PO_BFF_LIST_COLUMNS,
  WAREHOUSE_BFF_LIST_COLUMNS,
  WO_BFF_LIST_COLUMNS,
  JE_BFF_LIST_COLUMNS,
} from '../../bff/projectors/index.js';
import {
  formatBomListRow,
  formatSalesOrderListRow,
  formatPurchaseOrderListRow,
  formatWarehouseStockRow,
  formatWorkOrderListRow,
  formatJournalEntryListRow,
} from '../../bff/formatters/index.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = 'no-store, no-cache, must-revalidate';

// Task-04: per-tenant cache for the Create-Item reference payload. Reference
// data (options, plants, warehouses, bins, machines, suppliers) changes rarely,
// so a short TTL collapses repeated wizard opens into a single DB round-trip.
const CREATE_ITEM_REFERENCE_TTL_MS = 30_000;
const createItemReferenceCache = new Map<string, { data: unknown; cachedAt: number }>();

// B3-023: type the guard against Hono's Context/Next instead of `any`, and narrow
// the CASL `can()` args to the ability's own parameter types (no `as any` escape).
const guard = (action: string, subject: string) =>
  async (c: Context, next: Next) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as Parameters<Actor['ability']['can']>[0], subject as Parameters<Actor['ability']['can']>[1])) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

export function buildBffHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ============================================================================
  // 1. MASTER DATA BFF: /api/v1/bff/masterdata/items-workspace
  // Aggregates lean items list + KPI summary + optional governance/warehouse/supplier lookups
  // in 1 HTTP call and 1 read-only database transaction.
  // ============================================================================
  app.get(
    '/bff/masterdata/items-workspace',
    guard('read', 'Item'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, string | undefined>;
      const includeLookups = q.includeLookups === 'true';

      const opts = {
        ...q,
        excludeRejected: q.excludeRejected === 'true',
        // Release gate: downstream consumers pass releasedOnly=true so only
        // approved items are surfaced outside Item Master.
        releasedOnly: q.releasedOnly === 'true',
      };

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          // Single round-trip: rows + tenant-wide KPIs come from ONE query
          // (window FILTER aggregates). Lookups are fetched in parallel only
          // when explicitly requested.
          const [workspace, lookups] = await Promise.all([
            itemRepository.findLeanWorkspace(tx, a.tenantId, opts),
            includeLookups
              ? Promise.all([
                  tx
                    .select({
                      id: schema.warehouses.id,
                      code: schema.warehouses.code,
                      name: schema.warehouses.name,
                    })
                    .from(schema.warehouses)
                    .where(
                      and(
                        eq(schema.warehouses.tenantId, a.tenantId),
                        isNull(schema.warehouses.deletedAt)
                      )
                    )
                    .limit(50),
                  tx
                    .select({
                      id: schema.suppliers.id,
                      code: schema.suppliers.code,
                      name: schema.suppliers.name,
                    })
                    .from(schema.suppliers)
                    .where(
                      and(
                        eq(schema.suppliers.tenantId, a.tenantId),
                        isNull(schema.suppliers.deletedAt)
                      )
                    )
                    .limit(100),
                ]).then(([warehouses, suppliers]) => ({ warehouses, suppliers }))
              : Promise.resolve(undefined),
          ]);

          return {
            data: {
              rows: workspace.data,
              kpis: workspace.kpis,
              ...(lookups ? { lookups } : {}),
            },
            // Envelope meta carries the authoritative total so the client never
            // has to guess the count from the current page length.
            meta: workspace.meta,
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_items;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // On-Demand Full Item Detail BFF: /api/v1/bff/masterdata/items/:id
  // Hydrates all 45+ columns + full metadata JSONB + linked BOM count + recent audit logs
  app.get(
    '/bff/masterdata/items/:id',
    guard('read', 'Item'),
    async (c) => {
      const a = c.get('actor') as Actor;
      const idOrCode = String(c.req.param('id') || '').trim();

      const detail = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          let item = null;
          if (UUID_REGEX.test(idOrCode)) {
            item = await itemRepository.findById(tx, a.tenantId, idOrCode);
          }
          if (!item) {
            item = await itemRepository.findByCode(tx, a.tenantId, idOrCode);
          }
          if (!item) return null;

          const [linkedBoms, recentAudits] = await Promise.all([
            tx
              .select({
                id: schema.billOfMaterials.id,
                bomVersion: schema.billOfMaterials.bomVersion,
                status: schema.billOfMaterials.status,
              })
              .from(schema.billOfMaterials)
              .where(
                and(
                  eq(schema.billOfMaterials.tenantId, a.tenantId),
                  eq(schema.billOfMaterials.itemCode, item.code),
                  isNull(schema.billOfMaterials.deletedAt)
                )
              )
              .limit(10),
            tx
              .select()
              .from(schema.auditLogs)
              .where(
                and(
                  eq(schema.auditLogs.tenantId, a.tenantId),
                  eq(schema.auditLogs.entityType, 'items'),
                  eq(schema.auditLogs.entityId, item.id)
                )
              )
              .orderBy(desc(schema.auditLogs.performedAt))
              .limit(5),
          ]);

          return {
            ...item,
            linkedBoms,
            recentAudits,
          };
        },
        { readOnly: true }
      );

      if (!detail) {
        return c.json({ error: { code: 'NOT_FOUND', message: `Item '${idOrCode}' not found` } }, 404);
      }
      c.header('Cache-Control', NO_STORE);
      return c.json({ data: detail });
    }
  );

  // ============================================================================
  // 2. ENGINEERING & BOM BFF: /api/v1/bff/engineering/bom-workspace
  // Strips heavy `lines` JSONB array from list view; joins items.name & computes componentCount in SQL
  // ============================================================================
  app.get(
    '/bff/engineering/bom-workspace',
    guard('read', 'BillOfMaterial'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, any>;
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(Math.max(1, Number(q.limit || 50)), 100);
      const offset = (page - 1) * limit;

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const conditions: SQL[] = [
            eq(schema.billOfMaterials.tenantId, a.tenantId),
            isNull(schema.billOfMaterials.deletedAt),
          ];
          if (q.status && q.status !== 'ALL') {
            conditions.push(eq(schema.billOfMaterials.status, String(q.status).toLowerCase()));
          }
          if (q.search && String(q.search).trim()) {
            const term = `%${String(q.search).trim()}%`;
            conditions.push(
              or(
                ilike(schema.billOfMaterials.itemCode, term),
                ilike(schema.billOfMaterials.bomVersion, term)
              )!
            );
          }

          const [rows, [kpiRow]] = await Promise.all([
            tx
              .select(BOM_BFF_LIST_COLUMNS)
              .from(schema.billOfMaterials)
              .leftJoin(
                schema.items,
                and(
                  eq(schema.items.code, schema.billOfMaterials.itemCode),
                  eq(schema.items.tenantId, a.tenantId),
                  isNull(schema.items.deletedAt)
                )
              )
              .where(and(...conditions))
              .orderBy(desc(schema.billOfMaterials.updatedAt))
              .limit(limit)
              .offset(offset),
            tx
              .select({
                totalBoms: sql<number>`count(*)::int`,
                approvedBoms: sql<number>`count(*) FILTER (WHERE ${schema.billOfMaterials.status} IN ('approved', 'active'))::int`,
                draftBoms: sql<number>`count(*) FILTER (WHERE ${schema.billOfMaterials.status} = 'draft')::int`,
                pendingReview: sql<number>`count(*) FILTER (WHERE ${schema.billOfMaterials.status} = 'pending')::int`,
              })
              .from(schema.billOfMaterials)
              .where(
                and(
                  eq(schema.billOfMaterials.tenantId, a.tenantId),
                  isNull(schema.billOfMaterials.deletedAt)
                )
              ),
          ]);

          const total = rows.length > 0 ? Number(rows[0]._fullCount ?? rows.length) : Number(kpiRow?.totalBoms ?? 0);

          return {
            data: {
              rows: rows.map((row) => formatBomListRow(row as any)),
              kpis: {
                totalBoms: Number(kpiRow?.totalBoms ?? 0),
                approvedBoms: Number(kpiRow?.approvedBoms ?? 0),
                draftBoms: Number(kpiRow?.draftBoms ?? 0),
                pendingReview: Number(kpiRow?.pendingReview ?? 0),
              },
            },
            meta: {
              mode: 'offset' as const,
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
              hasMore: page * limit < total,
            },
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_bom;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // ============================================================================
  // 3. SALES & DISPATCH BFF: /api/v1/bff/sales/orders-workspace
  // Joins customers in SQL, strips `items` JSONB array, and computes Sales KPIs in 1 round-trip
  // ============================================================================
  app.get(
    '/bff/sales/orders-workspace',
    guard('read', 'SalesOrder'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, any>;
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(Math.max(1, Number(q.limit || 50)), 100);
      const offset = (page - 1) * limit;

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const conditions: SQL[] = [
            eq(schema.salesOrders.tenantId, a.tenantId),
            isNull(schema.salesOrders.deletedAt),
          ];
          if (q.status && q.status !== 'ALL') {
            conditions.push(eq(schema.salesOrders.status, String(q.status).toLowerCase()));
          }
          if (q.search && String(q.search).trim()) {
            const term = `%${String(q.search).trim()}%`;
            conditions.push(
              or(
                ilike(schema.salesOrders.soNumber, term),
                ilike(schema.salesOrders.customerId, term)
              )!
            );
          }

          const [rows, [kpiRow]] = await Promise.all([
            tx
              .select(SO_BFF_LIST_COLUMNS)
              .from(schema.salesOrders)
              .leftJoin(
                schema.customers,
                and(
                  eq(schema.customers.id, schema.salesOrders.customerId),
                  eq(schema.customers.tenantId, a.tenantId),
                  isNull(schema.customers.deletedAt)
                )
              )
              .where(and(...conditions))
              .orderBy(desc(schema.salesOrders.createdAt))
              .limit(limit)
              .offset(offset),
            tx
              .select({
                totalOrders: sql<number>`count(*)::int`,
                confirmedOrders: sql<number>`count(*) FILTER (WHERE ${schema.salesOrders.status} = 'confirmed')::int`,
                dispatchedOrders: sql<number>`count(*) FILTER (WHERE ${schema.salesOrders.status} = 'dispatched')::int`,
                draftOrders: sql<number>`count(*) FILTER (WHERE ${schema.salesOrders.status} = 'draft')::int`,
                totalRevenueInr: sql<number>`coalesce(sum(${schema.salesOrders.totalAmount}::numeric), 0)::float`,
              })
              .from(schema.salesOrders)
              .where(
                and(
                  eq(schema.salesOrders.tenantId, a.tenantId),
                  isNull(schema.salesOrders.deletedAt)
                )
              ),
          ]);

          const total = rows.length > 0 ? Number(rows[0]._fullCount ?? rows.length) : Number(kpiRow?.totalOrders ?? 0);

          return {
            data: {
              rows: rows.map((row) => formatSalesOrderListRow(row as any)),
              kpis: {
                totalOrders: Number(kpiRow?.totalOrders ?? 0),
                confirmedOrders: Number(kpiRow?.confirmedOrders ?? 0),
                dispatchedOrders: Number(kpiRow?.dispatchedOrders ?? 0),
                draftOrders: Number(kpiRow?.draftOrders ?? 0),
                totalRevenueInr: Number(kpiRow?.totalRevenueInr ?? 0),
              },
            },
            meta: {
              mode: 'offset' as const,
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
              hasMore: page * limit < total,
            },
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_sales;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // ============================================================================
  // 4. PROCUREMENT BFF: /api/v1/bff/procurement/po-workspace
  // Joins suppliers in SQL, strips `items` JSONB array, and computes PO/PR KPIs
  // ============================================================================
  app.get(
    '/bff/procurement/po-workspace',
    guard('read', 'PurchaseOrder'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, any>;
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(Math.max(1, Number(q.limit || 50)), 100);
      const offset = (page - 1) * limit;

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const conditions: SQL[] = [
            eq(schema.purchaseOrders.tenantId, a.tenantId),
            isNull(schema.purchaseOrders.deletedAt),
          ];
          if (q.status && q.status !== 'ALL') {
            conditions.push(eq(schema.purchaseOrders.status, String(q.status).toLowerCase()));
          }
          if (q.search && String(q.search).trim()) {
            const term = `%${String(q.search).trim()}%`;
            conditions.push(
              or(
                ilike(schema.purchaseOrders.poNumber, term),
                ilike(schema.purchaseOrders.supplierId, term)
              )!
            );
          }

          const [rows, [kpiRow], [prRow]] = await Promise.all([
            tx
              .select(PO_BFF_LIST_COLUMNS)
              .from(schema.purchaseOrders)
              .leftJoin(
                schema.suppliers,
                and(
                  eq(schema.suppliers.id, schema.purchaseOrders.supplierId),
                  eq(schema.suppliers.tenantId, a.tenantId),
                  isNull(schema.suppliers.deletedAt)
                )
              )
              .where(and(...conditions))
              .orderBy(desc(schema.purchaseOrders.createdAt))
              .limit(limit)
              .offset(offset),
            tx
              .select({
                totalPos: sql<number>`count(*)::int`,
                openPos: sql<number>`count(*) FILTER (WHERE ${schema.purchaseOrders.status} IN ('open', 'approved', 'sent'))::int`,
                receivedPos: sql<number>`count(*) FILTER (WHERE ${schema.purchaseOrders.status} = 'received')::int`,
                totalSpendInr: sql<number>`coalesce(sum(${schema.purchaseOrders.totalAmount}::numeric), 0)::float`,
              })
              .from(schema.purchaseOrders)
              .where(
                and(
                  eq(schema.purchaseOrders.tenantId, a.tenantId),
                  isNull(schema.purchaseOrders.deletedAt)
                )
              ),
            tx
              .select({
                openPrs: sql<number>`count(*) FILTER (WHERE ${schema.purchaseRequisitions.status} IN ('draft', 'pending', 'open'))::int`,
              })
              .from(schema.purchaseRequisitions)
              .where(
                and(
                  eq(schema.purchaseRequisitions.tenantId, a.tenantId),
                  isNull(schema.purchaseRequisitions.deletedAt)
                )
              ),
          ]);

          const total = rows.length > 0 ? Number(rows[0]._fullCount ?? rows.length) : Number(kpiRow?.totalPos ?? 0);

          return {
            data: {
              rows: rows.map((row) => formatPurchaseOrderListRow(row as any)),
              kpis: {
                totalPos: Number(kpiRow?.totalPos ?? 0),
                openPos: Number(kpiRow?.openPos ?? 0),
                receivedPos: Number(kpiRow?.receivedPos ?? 0),
                openPrs: Number(prRow?.openPrs ?? 0),
                totalSpendInr: Number(kpiRow?.totalSpendInr ?? 0),
              },
            },
            meta: {
              mode: 'offset' as const,
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
              hasMore: page * limit < total,
            },
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_procurement;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // ============================================================================
  // 5. WAREHOUSE & INVENTORY BFF: /api/v1/bff/warehouse/stock-workspace
  // Strips `lots` JSONB array, computes lotCount & warehouse valuation KPIs in 1 round-trip
  // ============================================================================
  app.get(
    '/bff/warehouse/stock-workspace',
    guard('read', 'Item'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, any>;
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(Math.max(1, Number(q.limit || 50)), 100);
      const offset = (page - 1) * limit;

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const conditions: SQL[] = [
            eq(schema.warehouseStock.tenantId, a.tenantId),
            isNull(schema.warehouseStock.deletedAt),
          ];
          if (q.search && String(q.search).trim()) {
            const term = `%${String(q.search).trim()}%`;
            conditions.push(
              or(
                ilike(schema.warehouseStock.sku, term),
                ilike(schema.warehouseStock.name, term),
                ilike(schema.warehouseStock.primaryWarehouse, term)
              )!
            );
          }

          const [rows, [kpiRow]] = await Promise.all([
            tx
              .select(WAREHOUSE_BFF_LIST_COLUMNS)
              .from(schema.warehouseStock)
              .where(and(...conditions))
              .orderBy(asc(schema.warehouseStock.sku))
              .limit(limit)
              .offset(offset),
            tx
              .select({
                totalSkus: sql<number>`count(*)::int`,
                lowStockSkus: sql<number>`count(*) FILTER (WHERE ${schema.warehouseStock.totalOnHand}::numeric <= ${schema.warehouseStock.reorderPointKg}::numeric AND ${schema.warehouseStock.totalOnHand}::numeric > 0)::int`,
                outOfStockSkus: sql<number>`count(*) FILTER (WHERE ${schema.warehouseStock.totalOnHand}::numeric <= 0)::int`,
                totalValuationInr: sql<number>`coalesce(sum(${schema.warehouseStock.totalValuationInr}::numeric), 0)::float`,
              })
              .from(schema.warehouseStock)
              .where(
                and(
                  eq(schema.warehouseStock.tenantId, a.tenantId),
                  isNull(schema.warehouseStock.deletedAt)
                )
              ),
          ]);

          const total = rows.length > 0 ? Number(rows[0]._fullCount ?? rows.length) : Number(kpiRow?.totalSkus ?? 0);

          return {
            data: {
              rows: rows.map((row) => formatWarehouseStockRow(row as any)),
              kpis: {
                totalSkus: Number(kpiRow?.totalSkus ?? 0),
                lowStockSkus: Number(kpiRow?.lowStockSkus ?? 0),
                outOfStockSkus: Number(kpiRow?.outOfStockSkus ?? 0),
                totalValuationInr: Number(kpiRow?.totalValuationInr ?? 0),
              },
            },
            meta: {
              mode: 'offset' as const,
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
              hasMore: page * limit < total,
            },
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_warehouse;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // ============================================================================
  // 6. MANUFACTURING SHOPFLOOR BFF: /api/v1/bff/manufacturing/shopfloor-workspace
  // Joins items & machines in SQL and aggregates work order + machine status KPIs
  // ============================================================================
  app.get(
    '/bff/manufacturing/shopfloor-workspace',
    guard('read', 'WorkOrder'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, any>;
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(Math.max(1, Number(q.limit || 50)), 100);
      const offset = (page - 1) * limit;

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const conditions: SQL[] = [
            eq(schema.workOrders.tenantId, a.tenantId),
            isNull(schema.workOrders.deletedAt),
          ];
          if (q.status && q.status !== 'ALL') {
            conditions.push(eq(schema.workOrders.status, String(q.status).toLowerCase()));
          }
          if (q.search && String(q.search).trim()) {
            const term = `%${String(q.search).trim()}%`;
            conditions.push(
              or(
                ilike(schema.workOrders.code, term),
                ilike(schema.workOrders.itemCode, term)
              )!
            );
          }

          const [rows, [woKpi], [machineKpi]] = await Promise.all([
            tx
              .select(WO_BFF_LIST_COLUMNS)
              .from(schema.workOrders)
              .leftJoin(
                schema.items,
                and(
                  eq(schema.items.code, schema.workOrders.itemCode),
                  eq(schema.items.tenantId, a.tenantId),
                  isNull(schema.items.deletedAt)
                )
              )
              .leftJoin(
                schema.machines,
                and(
                  eq(schema.machines.id, schema.workOrders.machineId),
                  eq(schema.machines.tenantId, a.tenantId),
                  isNull(schema.machines.deletedAt)
                )
              )
              .where(and(...conditions))
              .orderBy(desc(schema.workOrders.createdAt))
              .limit(limit)
              .offset(offset),
            tx
              .select({
                totalWorkOrders: sql<number>`count(*)::int`,
                runningWorkOrders: sql<number>`count(*) FILTER (WHERE ${schema.workOrders.status} IN ('running', 'in_progress'))::int`,
                pendingWorkOrders: sql<number>`count(*) FILTER (WHERE ${schema.workOrders.status} = 'pending')::int`,
                completedWorkOrders: sql<number>`count(*) FILTER (WHERE ${schema.workOrders.status} = 'completed')::int`,
              })
              .from(schema.workOrders)
              .where(
                and(
                  eq(schema.workOrders.tenantId, a.tenantId),
                  isNull(schema.workOrders.deletedAt)
                )
              ),
            tx
              .select({
                totalMachines: sql<number>`count(*)::int`,
                runningMachines: sql<number>`count(*) FILTER (WHERE ${schema.machines.status} = 'running')::int`,
              })
              .from(schema.machines)
              .where(
                and(
                  eq(schema.machines.tenantId, a.tenantId),
                  isNull(schema.machines.deletedAt)
                )
              ),
          ]);

          const total = rows.length > 0 ? Number(rows[0]._fullCount ?? rows.length) : Number(woKpi?.totalWorkOrders ?? 0);

          return {
            data: {
              rows: rows.map((row) => formatWorkOrderListRow(row as any)),
              kpis: {
                totalWorkOrders: Number(woKpi?.totalWorkOrders ?? 0),
                runningWorkOrders: Number(woKpi?.runningWorkOrders ?? 0),
                pendingWorkOrders: Number(woKpi?.pendingWorkOrders ?? 0),
                completedWorkOrders: Number(woKpi?.completedWorkOrders ?? 0),
                runningMachines: Number(machineKpi?.runningMachines ?? 0),
                totalMachines: Number(machineKpi?.totalMachines ?? 0),
              },
            },
            meta: {
              mode: 'offset' as const,
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
              hasMore: page * limit < total,
            },
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_mfg;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // ============================================================================
  // 7. FINANCE LEDGER BFF: /api/v1/bff/finance/ledger-workspace
  // Strips `lines` JSONB array from journal entries and aggregates GL/AR/AP KPIs
  // ============================================================================
  app.get(
    '/bff/finance/ledger-workspace',
    guard('read', 'Item'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;
      const q = c.req.query() as Record<string, any>;
      const page = Math.max(1, Number(q.page || 1));
      const limit = Math.min(Math.max(1, Number(q.limit || 50)), 100);
      const offset = (page - 1) * limit;

      const payload = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const conditions: SQL[] = [
            eq(schema.journalEntries.tenantId, a.tenantId),
            isNull(schema.journalEntries.deletedAt),
          ];
          if (q.status && q.status !== 'ALL') {
            conditions.push(eq(schema.journalEntries.status, String(q.status).toUpperCase()));
          }

          const [rows, [jeKpi], [glKpi], [arKpi], [apKpi]] = await Promise.all([
            tx
              .select(JE_BFF_LIST_COLUMNS)
              .from(schema.journalEntries)
              .where(and(...conditions))
              .orderBy(desc(schema.journalEntries.jeDate))
              .limit(limit)
              .offset(offset),
            tx
              .select({
                totalJournalEntries: sql<number>`count(*)::int`,
                postedEntries: sql<number>`count(*) FILTER (WHERE ${schema.journalEntries.status} = 'POSTED')::int`,
                draftEntries: sql<number>`count(*) FILTER (WHERE ${schema.journalEntries.status} = 'DRAFT')::int`,
              })
              .from(schema.journalEntries)
              .where(
                and(
                  eq(schema.journalEntries.tenantId, a.tenantId),
                  isNull(schema.journalEntries.deletedAt)
                )
              ),
            tx
              .select({ totalAccounts: sql<number>`count(*)::int` })
              .from(schema.glAccounts)
              .where(
                and(
                  eq(schema.glAccounts.tenantId, a.tenantId),
                  isNull(schema.glAccounts.deletedAt)
                )
              ),
            tx
              .select({
                totalReceivablesInr: sql<number>`coalesce(sum(${schema.arInvoices.balanceAmount}::numeric), 0)::float`,
              })
              .from(schema.arInvoices)
              .where(
                and(
                  eq(schema.arInvoices.tenantId, a.tenantId),
                  isNull(schema.arInvoices.deletedAt)
                )
              ),
            tx
              .select({
                totalPayablesInr: sql<number>`coalesce(sum(${schema.apInvoices.totalAmount}::numeric), 0)::float`,
              })
              .from(schema.apInvoices)
              .where(
                and(
                  eq(schema.apInvoices.tenantId, a.tenantId),
                  isNull(schema.apInvoices.deletedAt)
                )
              ),
          ]);

          const total =
            rows.length > 0 ? Number(rows[0]._fullCount ?? rows.length) : Number(jeKpi?.totalJournalEntries ?? 0);

          return {
            data: {
              rows: rows.map((row) => formatJournalEntryListRow(row as any)),
              kpis: {
                totalJournalEntries: Number(jeKpi?.totalJournalEntries ?? 0),
                postedEntries: Number(jeKpi?.postedEntries ?? 0),
                draftEntries: Number(jeKpi?.draftEntries ?? 0),
                totalAccounts: Number(glKpi?.totalAccounts ?? 0),
                totalReceivablesInr: Number(arKpi?.totalReceivablesInr ?? 0),
                totalPayablesInr: Number(apKpi?.totalPayablesInr ?? 0),
              },
            },
            meta: {
              mode: 'offset' as const,
              page,
              limit,
              total,
              totalPages: Math.max(1, Math.ceil(total / limit)),
              hasMore: page * limit < total,
            },
          };
        },
        { readOnly: true }
      );

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_finance;dur=${dur}`);
      c.header('Cache-Control', NO_STORE);
      return c.json(payload);
    }
  );

  // ============================================================================
  // 8. CREATE-ITEM REFERENCE BFF: /api/v1/bff/masterdata/create-item-reference
  // Task-04: the Create Item wizard needs slow-changing reference data across all
  // 10 steps (governed options, plants, warehouses, bins, machines, suppliers).
  // Previously each step fired its own request (usePlants/useWarehouses/
  // useSuppliers/useMachines + /master-data/options). This endpoint returns ALL
  // of it in ONE HTTP call and ONE read-only transaction, and caches the payload
  // per-tenant at the BFF layer so repeated wizard opens cost zero DB round-trips.
  // ============================================================================
  app.get(
    '/bff/masterdata/create-item-reference',
    guard('read', 'Item'),
    async (c) => {
      const t0 = performance.now();
      const a = c.get('actor') as Actor;

      const cached = createItemReferenceCache.get(a.tenantId);
      if (cached && Date.now() - cached.cachedAt < CREATE_ITEM_REFERENCE_TTL_MS) {
        const dur = Math.round((performance.now() - t0) * 10) / 10;
        c.header('Server-Timing', `bff_create_item_ref;dur=${dur};desc="cache-hit"`);
        c.header('Cache-Control', NO_STORE);
        return c.json({ data: cached.data, meta: { cached: true } });
      }

      const data = await withDrizzleTx(
        ctx(a),
        async (tx) => {
          const [optionRows, plantRows, warehouseRows, binRows, machineRows, supplierRows] =
            await Promise.all([
              tx
                .select()
                .from(schema.systemParameters)
                .where(
                  and(
                    eq(schema.systemParameters.tenantId, a.tenantId),
                    eq(schema.systemParameters.category, 'MASTER_DATA_OPTIONS'),
                    isNull(schema.systemParameters.deletedAt)
                  )
                ),
              tx
                .select({
                  id: schema.plants.id,
                  code: schema.plants.code,
                  name: schema.plants.name,
                  location: schema.plants.location,
                  isDefault: schema.plants.isDefault,
                })
                .from(schema.plants)
                .where(and(eq(schema.plants.tenantId, a.tenantId), isNull(schema.plants.deletedAt)))
                .orderBy(asc(schema.plants.code)),
              tx
                .select({
                  id: schema.warehouses.id,
                  code: schema.warehouses.code,
                  name: schema.warehouses.name,
                  plantId: schema.warehouses.plantId,
                  locationType: schema.warehouses.locationType,
                })
                .from(schema.warehouses)
                .where(and(eq(schema.warehouses.tenantId, a.tenantId), isNull(schema.warehouses.deletedAt)))
                .orderBy(asc(schema.warehouses.code)),
              tx
                .select({
                  id: schema.warehouseBins.id,
                  warehouseId: schema.warehouseBins.warehouseId,
                  binCode: schema.warehouseBins.binCode,
                  zone: schema.warehouseBins.zone,
                })
                .from(schema.warehouseBins)
                .where(and(eq(schema.warehouseBins.tenantId, a.tenantId), isNull(schema.warehouseBins.deletedAt)))
                .orderBy(asc(schema.warehouseBins.binCode)),
              tx
                .select({
                  id: schema.machines.id,
                  code: schema.machines.code,
                  name: schema.machines.name,
                  brand: schema.machines.brand,
                  tonnage: schema.machines.tonnage,
                  plant: schema.machines.plant,
                })
                .from(schema.machines)
                .where(and(eq(schema.machines.tenantId, a.tenantId), isNull(schema.machines.deletedAt)))
                .orderBy(asc(schema.machines.code)),
              tx
                .select({
                  id: schema.suppliers.id,
                  code: schema.suppliers.code,
                  name: schema.suppliers.name,
                  category: schema.suppliers.category,
                  paymentTerms: schema.suppliers.paymentTerms,
                })
                .from(schema.suppliers)
                .where(and(eq(schema.suppliers.tenantId, a.tenantId), isNull(schema.suppliers.deletedAt)))
                .orderBy(asc(schema.suppliers.code)),
            ]);

          // Governed options: flatten system_parameters rows into a key -> string[]
          // map, then merge live plants into plantScopes (same rule as
          // GET /master-data/options so the two endpoints never disagree).
          const options: Record<string, string[]> = {};
          for (const p of optionRows) {
            try {
              const parsed = JSON.parse(p.paramValue);
              if (Array.isArray(parsed)) options[p.paramKey] = parsed;
            } catch (_) {
              /* ignore malformed option rows */
            }
          }
          const plantScopeSet = new Set<string>(options.plantScopes || []);
          for (const pl of plantRows) {
            if (pl.name) plantScopeSet.add(pl.name);
          }
          options.plantScopes = Array.from(plantScopeSet);

          return {
            options,
            plants: plantRows,
            warehouses: warehouseRows,
            bins: binRows,
            machines: machineRows,
            suppliers: supplierRows,
          };
        },
        { readOnly: true }
      );

      createItemReferenceCache.set(a.tenantId, { data, cachedAt: Date.now() });

      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `bff_create_item_ref;dur=${dur};desc="cache-miss"`);
      c.header('Cache-Control', NO_STORE);
      return c.json({ data, meta: { cached: false } });
    }
  );

  return app;
}
