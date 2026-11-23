/**
 * §1G Rule #16.1 — Manufacturing native chained Hono sub-app.
 *
 * Migrated off the legacy `createRouter` wrappers (`modules/manufacturing/routes.ts` +
 * `modules/manufacturing/reportsRoutes.ts`) onto a native chained Hono sub-app so
 * `hc<AppType>` can infer its route types on the frontend (Rule #16). Same URLs as
 * the legacy `manufacturingRoutes(r)` registration, so the frontend keeps working
 * unchanged.
 *
 * Resource routes (1:1 swap from registerResourceRoutes):
 *   /machines, /molds, /work-orders (+ /work_orders),
 *   /production-entries (+ /production_entries), /downtime-logs (+ /downtime_logs)
 *
 * Custom endpoints:
 *   POST /work-orders/:id/release, POST /work-orders/:id/close (OCC-safe status patch)
 *   GET  /manufacturing/reports/catalog, POST /manufacturing/reports/execute,
 *   POST /manufacturing/reports/export
 */
import { Hono } from 'hono';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { csvCell, type ReportRow } from '../../core/csv.js';
import { patchRow, idCondition, enqueueOutbox, type ScopedTable } from '../../core/query.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import * as zod from '../../schema/zod.js';
import * as fullSchema from '../../schema/index.js';
import { workOrders, stockMovementLedger, items, warehouseStock, billOfMaterials } from '../../schema/business.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const NO_STORE = 'no-store, no-cache, must-revalidate';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

/** RBAC guard — mirrors `can(action, subject)` from middleware/ability.ts. */
const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

/**
 * Work-order `beforeCreate` hook: when the referenced BOM opts into
 * `autoCreateSecondaryWO`, spawn a `-SEC` secondary work order (idempotent).
 */
const workOrderAutoSecHook = async (client: any, a: Actor, data: any, dbInstance?: any) => {
  const db = dbInstance || drizzle(client, { schema: fullSchema });
  if (data.item_code && typeof data.code === 'string' && !data.code.endsWith('-SEC')) {
    try {
      const [bom] = await db
        .select({ lines: billOfMaterials.lines })
        .from(billOfMaterials)
        .where(
          and(
            eq(billOfMaterials.itemCode, data.item_code),
            eq(billOfMaterials.tenantId, a.tenantId),
            isNull(billOfMaterials.deletedAt)
          )
        )
        .limit(1);

      if (bom && Array.isArray(bom.lines)) {
        const meta = bom.lines.find((l: any) => l && typeof l === 'object' && l._bomMeta)?._bomMeta;
        if (meta?.executionToggles?.autoCreateSecondaryWO || meta?.autoCreateSecondaryWO) {
          const secCode = `${data.code}-SEC`;
          const [existingSec] = await db
            .select({ id: workOrders.id })
            .from(workOrders)
            .where(
              and(
                eq(workOrders.code, secCode),
                eq(workOrders.tenantId, a.tenantId),
                isNull(workOrders.deletedAt)
              )
            )
            .limit(1);

          if (!existingSec) {
            await db.insert(workOrders).values({
              // B2-033: `Math.random()` is not collision-safe under concurrency.
              // Use a crypto-random UUID suffix (same pattern as planning.hono.ts).
              id: `wo-sec-${crypto.randomUUID()}`,
              tenantId: a.tenantId,
              plantId: data.plant_id || null,
              code: secCode,
              itemCode: data.item_code,
              machineId: data.machine_id || null,
              targetQty: Number(data.target_qty || 0),
              status: 'pending',
              priority: data.priority || 'normal',
              startDate: data.start_date ? new Date(data.start_date) : new Date(),
              dueDate: data.due_date ? new Date(data.due_date) : null,
              createdBy: a.userId,
              updatedBy: a.userId,
            });
          }
        }
      }
    } catch (err) {
      // B2-033: a failed secondary-WO spawn is a real business error — the BOM
      // explicitly opted into `autoCreateSecondaryWO`, so silently swallowing it
      // leaves the shop floor without the required work order. Surface it so the
      // caller's transaction rolls back and the operator sees the failure.
      throw new AppError(
        500,
        'SECONDARY_WO_FAILED',
        `Failed to auto-create secondary work order for ${data.code}: ${(err as Error)?.message ?? 'unknown error'}`,
      );
    }
  }
  return {};
};

/**
 * Production-entry `beforeCreate` hook: atomically roll up the work order's
 * good/rejection/produced quantities, flip its status, and post the finished-goods
 * stock movement (ledger IN + items stock increment + warehouse_stock upsert).
 */
const productionEntryHook = async (client: any, a: Actor, data: any, dbInstance?: any) => {
  const db = dbInstance || drizzle(client, { schema: fullSchema });
  const good = Number(data.good_qty || 0);
  const rej = Number(data.rejected_qty || 0);
  const total = good + rej;

  // 1. Fetch work order to get item_code and plant_id
  const [wo] = await db
    .select({
      id: workOrders.id,
      item_code: workOrders.itemCode,
      plant_id: workOrders.plantId,
      good_qty: workOrders.goodQty,
      rejection_qty: workOrders.rejectionQty,
      produced_qty: workOrders.producedQty,
      target_qty: workOrders.targetQty,
    })
    .from(workOrders)
    .where(
      and(
        idCondition(workOrders as ScopedTable, data.work_order_id, 'code'),
        eq(workOrders.tenantId, a.tenantId),
        isNull(workOrders.deletedAt)
      )
    )
    .for('update');

  if (wo) {
    const newGood = Number(wo.good_qty || 0) + good;
    const newRej = Number(wo.rejection_qty || 0) + rej;
    const newProd = Number(wo.produced_qty || 0) + total;
    const newStatus = newProd >= Number(wo.target_qty || 0) ? 'completed' : 'in_progress';

    await patchRow(db, workOrders as ScopedTable, a, wo.id, {
      good_qty: newGood,
      rejection_qty: newRej,
      produced_qty: newProd,
      status: newStatus,
    });

    // 2. Post finished goods stock movement ledger entry (movement_type = 'IN')
    if (good > 0) {
      const dateStr = new Date().toISOString().split('T')[0];
      // Audit finding MF-S2: the ledger `itemName` was set to the SKU code (no
      // lookup). Resolve the human-readable item name from the item master so the
      // ledger reads "Battery Container" not "BC-001". Falls back to the code.
      const [itemRow] = await db
        .select({ name: items.name })
        .from(items)
        .where(and(eq(items.code, wo.item_code), eq(items.tenantId, a.tenantId)))
        .limit(1);
      await db.insert(stockMovementLedger).values({
        tenantId: a.tenantId,
        plantId: wo.plant_id || a.activePlantId || null,
        ledgerDate: dateStr,
        docType: 'WORK_ORDER',
        docNumber: wo.id,
        location: 'WH-FG-01',
        sku: wo.item_code,
        itemName: itemRow?.name || wo.item_code,
        movementType: 'IN',
        quantity: String(good),
        qtyIn: String(good),
        uom: 'PCS',
        status: 'CLOSED',
        sourceLocation: 'MFG-FLOOR',
        destinationStore: 'WH-FG-01',
        // MF-N1 (Rule #14): never fabricate an approver name — use the real actor.
        authorizedBy: a.fullName || a.userId,
        createdBy: a.userId,
      });

      // Increment items master live stock
      await db
        .update(items)
        .set({
          stock: sql`${items.stock} + ${good}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(items.code, wo.item_code),
            eq(items.tenantId, a.tenantId)
          )
        );

      // Upsert into warehouse_stock live projection.
      // Audit finding MF-M2: the `targetWhere: isNull(deletedAt)` predicate made
      // Postgres unable to infer the arbiter index (the INSERT leaves deleted_at
      // NULL, so the partial-index predicate never matched) — the upsert silently
      // fell back to a plain INSERT and could raise a unique-violation on the
      // second production entry for the same SKU. Dropped the predicate so the
      // (tenant_id, sku) unique index is used, and added `version + 1` so the
      // projection's OCC counter advances on every roll-up.
      await db
        .insert(warehouseStock)
        .values({
          tenantId: a.tenantId,
          plantId: wo.plant_id || a.activePlantId || null,
          sku: wo.item_code,
          name: itemRow?.name || wo.item_code,
          totalOnHand: String(good),
          availableToPromise: String(good),
          uom: 'PCS',
          primaryWarehouse: 'WH-FG-01',
          primaryBin: 'FG-A1',
        })
        .onConflictDoUpdate({
          target: [warehouseStock.tenantId, warehouseStock.sku],
          set: {
            totalOnHand: sql`${warehouseStock.totalOnHand} + EXCLUDED.total_on_hand`,
            availableToPromise: sql`${warehouseStock.availableToPromise} + EXCLUDED.available_to_promise`,
            version: sql`${warehouseStock.version} + 1`,
            updatedAt: new Date(),
          },
        });
    }

    // §1P.3 — Transactional Outbox: emit PRODUCTION_POSTED in the SAME transaction
    // as the WO roll-up + FG stock movement. Finance consumes it to post the
    // WIP→FG inventory-valuation journal entry (idempotent on source_ref).
    await enqueueOutbox(db, a, {
      eventType: 'PRODUCTION_POSTED',
      aggregateId: wo.id,
      payload: {
        workOrderId: wo.id,
        itemCode: wo.item_code,
        plantId: wo.plant_id || a.activePlantId || null,
        goodQty: good,
        rejectedQty: rej,
        producedQty: total,
        newStatus,
      },
    });
  }

  return {};
};

/**
 * Work-order lifecycle actions (release / close). Registered BEFORE the
 * `/work-orders` resource route so the static `/:id/release` and `/:id/close`
 * paths win over the `:id` param route (ROUTE-ORDER FIX).
 */
function buildWorkOrderLifecycleApp() {
  /**
   * Audit finding MF-M3: release/close are Tier-1 status flips (release emits
   * WO_RELEASED, which Warehouse/Finance consume to reserve components and accrue
   * WIP) but had NO incoming idempotency and NO status precondition — a retried
   * release re-emitted WO_RELEASED, and a close on an already-closed WO still
   * flipped it. Both now carry `idempotencyMiddleware()`, take a `FOR UPDATE` row
   * lock (so concurrent release/close serialise), and assert the expected source
   * status before writing.
   */
  const patchStatus = (status: string, allowedFrom: string[]) => async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');
    const row = await tx(a, async (db) => {
      // MF-M3: lock the WO row so a concurrent release/close cannot interleave.
      const [current] = await db
        .select({ id: workOrders.id, status: workOrders.status })
        .from(workOrders)
        .where(and(idCondition(workOrders as ScopedTable, id, 'code'), eq(workOrders.tenantId, a.tenantId), isNull(workOrders.deletedAt)))
        .limit(1)
        .for('update');
      if (!current) throw new AppError(404, 'NOT_FOUND', 'Work order not found');
      // MF-M3: only a WO in an allowed source status may transition.
      if (!allowedFrom.includes(String(current.status))) {
        throw new AppError(409, 'INVALID_STATE', `Work order is ${current.status}; cannot transition to ${status}`);
      }
      const patched = await patchRow(db, workOrders as ScopedTable, a, id, { status }, undefined, { naturalKey: 'code' });
      // §1P.3 — Transactional Outbox: emit WO_RELEASED in the SAME transaction as
      // the status flip. Warehouse consumes it to reserve/issue components;
      // Finance consumes it to accrue WIP. A rolled-back release never emits one.
      if (status === 'in_progress' && patched) {
        await enqueueOutbox(db, a, {
          eventType: 'WO_RELEASED',
          aggregateId: (patched as any).id ?? id,
          payload: {
            workOrderId: (patched as any).id ?? id,
            code: (patched as any).code ?? null,
            itemCode: (patched as any).item_code ?? (patched as any).itemCode ?? null,
            targetQty: (patched as any).target_qty ?? (patched as any).targetQty ?? null,
            plantId: a.activePlantId || null,
          },
        });
      }
      return patched;
    });
    c.header('X-Invalidate', 'work_orders');
    return c.json({ data: row });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/work-orders/:id/release', idempotencyMiddleware(), guard('update', 'WorkOrder'), patchStatus('in_progress', ['draft', 'planned', 'released']))
    .post('/work-orders/:id/close', idempotencyMiddleware(), guard('update', 'WorkOrder'), patchStatus('closed', ['in_progress', 'released']));
}

/**
 * Manufacturing reports sub-app (catalog / execute / export). Registered BEFORE
 * the resource routes so the static `/manufacturing/reports/*` paths win.
 */
function buildManufacturingReportsApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/manufacturing/reports/catalog', guard('read', 'WorkOrder'), async (c) => {
      const category = c.req.query('category');
      const filtered = category && category !== 'ALL'
        ? ENTERPRISE_PRODUCTION_REPORTS_CATALOG.filter((rep) => rep.category === category)
        : ENTERPRISE_PRODUCTION_REPORTS_CATALOG;
      c.header('Cache-Control', NO_STORE);
      return c.json({
        data: filtered,
        meta: {
          total: ENTERPRISE_PRODUCTION_REPORTS_CATALOG.length,
          workOrdersCount: ENTERPRISE_PRODUCTION_REPORTS_CATALOG.filter((rep) => rep.category === 'WORK_ORDERS').length,
          receiptsCount: ENTERPRISE_PRODUCTION_REPORTS_CATALOG.filter((rep) => rep.category === 'RECEIPTS').length,
          issuesTransfersCount: ENTERPRISE_PRODUCTION_REPORTS_CATALOG.filter((rep) => rep.category === 'ISSUES_TRANSFERS').length,
          qualityCount: ENTERPRISE_PRODUCTION_REPORTS_CATALOG.filter((rep) => rep.category === 'QUALITY').length,
          oeeCount: ENTERPRISE_PRODUCTION_REPORTS_CATALOG.filter((rep) => rep.category === 'OEE').length,
        },
      });
    })
    .post('/manufacturing/reports/execute', guard('read', 'WorkOrder'), async (c) => {
      const a = c.get('actor') as Actor;
      const body = (await c.req.json().catch(() => ({}))) as any;
      const { reportCode = 'RMFG1221B02T01' } = body;
      // Audit finding MF-S1: `limit`/`page` came straight from an unvalidated body
      // and were passed to `.limit()` — a client could send `limit: 1e9` (unbounded
      // scan) or a negative/NaN value. Clamp to a sane 1..500 window and a >=1 page.
      const limit = Math.min(500, Math.max(1, Number(body.limit) || 50));
      const page = Math.max(1, Number(body.page) || 1);
      const t0 = Date.now();

      const result = await tx(a, async (db: any) => {
        // 1. QC & REJECTION REPORTS (RMFG1244, RMFG1241, RMFG1247, RMFG1248)
        if (reportCode.startsWith('RMFG124')) {
          const rows = await db
            .select()
            .from(fullSchema.qcInspections)
            .where(and(eq(fullSchema.qcInspections.tenantId, a.tenantId), isNull(fullSchema.qcInspections.deletedAt)))
            .limit(Number(limit))
            .orderBy(desc(fullSchema.qcInspections.createdAt));

          const totalChecked = rows.reduce((acc: number, r: ReportRow) => acc + Number(r.sampleSize || r.checkedQty || 0), 0);
          const totalRejected = rows.reduce((acc: number, r: ReportRow) => acc + Number(r.defectsFound || r.rejectedQty || 0), 0);

          return {
            rows,
            summary: {
              totalRows: rows.length,
              totalChecked,
              totalPassed: Math.max(0, totalChecked - totalRejected),
              totalRejected,
            },
          };
        }

        // 2. OEE & TELEMETRY REPORTS (RMFG125001TGMS, RMFG125001TSP)
        if (reportCode.startsWith('RMFG1250')) {
          const machines = await db
            .select()
            .from(fullSchema.machines)
            .where(and(eq(fullSchema.machines.tenantId, a.tenantId), isNull(fullSchema.machines.deletedAt)))
            .limit(Number(limit));

          return {
            rows: machines,
            summary: {
              totalRows: machines.length,
              activeMachines: machines.filter((m: ReportRow) => m.status === 'running' || m.status === 'RUNNING').length,
            },
          };
        }

        // 3. ISSUES & TRANSFERS (RMFG1223B01T02, RMFG1230A01T01)
        if (reportCode.startsWith('RMFG1223') || reportCode.startsWith('RMFG1230')) {
          const stockRows = await db
            .select()
            .from(fullSchema.warehouseStock)
            .where(and(eq(fullSchema.warehouseStock.tenantId, a.tenantId), isNull(fullSchema.warehouseStock.deletedAt)))
            .limit(Number(limit))
            .orderBy(desc(fullSchema.warehouseStock.updatedAt));

          return {
            rows: stockRows,
            summary: {
              totalRows: stockRows.length,
              totalOnHand: stockRows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalOnHand || 0), 0),
            },
          };
        }

        // 4. WORK ORDERS, SCHEDULES & PRODUCTION RECEIPTS (Default: RMFG1221, RMFG1254, RMFG1202, RMFG1224)
        const woRows = await db
          .select()
          .from(fullSchema.workOrders)
          .where(and(eq(fullSchema.workOrders.tenantId, a.tenantId), isNull(fullSchema.workOrders.deletedAt)))
          .limit(Number(limit))
          .orderBy(desc(fullSchema.workOrders.createdAt));

        const totalOrdered = woRows.reduce((acc: number, r: ReportRow) => acc + Number(r.targetQty || 0), 0);
        const totalProduced = woRows.reduce((acc: number, r: ReportRow) => acc + Number(r.producedQty || r.goodQty || 0), 0);
        const totalRejected = woRows.reduce((acc: number, r: ReportRow) => acc + Number(r.rejectionQty || 0), 0);

        return {
          rows: woRows,
          summary: {
            totalRows: woRows.length,
            totalOrdered,
            totalProduced,
            totalRejected,
            totalBalance: Math.max(0, totalOrdered - totalProduced),
          },
        };
      }) as { rows: ReportRow[]; summary: ReportRow };

      c.header('Cache-Control', NO_STORE);
      return c.json({
        data: result.rows,
        summary: result.summary,
        meta: {
          reportCode,
          page: Number(page),
          limit: Number(limit),
          total: result.rows.length,
          executionTimeMs: Date.now() - t0,
        },
      });
    })
    .post('/manufacturing/reports/export', guard('read', 'WorkOrder'), async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as any;
      const {
        reportCode = 'RMFG1221B02T01',
        reportName = 'Production (PRD) Report',
        format = 'CSV',
        rows = [],
      } = body;

      if (String(format).toUpperCase() === 'CSV') {
        let csvContent = `Report: ${reportName} (${reportCode})\nGenerated On: ${new Date().toISOString()}\n\n`;
        if (Array.isArray(rows) && rows.length > 0) {
          const headers = Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object');
          csvContent += headers.join(',') + '\n';
          for (const r of rows) {
            // B2-035: neutralise spreadsheet formula injection (OWASP) — a cell
            // beginning with = + - @ TAB CR is executed as a formula by Excel/
            // Sheets/LibreOffice. `csvCell` prefixes an apostrophe + RFC-4180 quotes.
            csvContent += headers.map((h) => csvCell(r[h])).join(',') + '\n';
          }
        }
        c.header('Content-Type', 'text/csv; charset=utf-8');
        c.header('Content-Disposition', `attachment; filename="${reportCode}.csv"`);
        return c.body(csvContent);
      }

      return c.json({
        data: {
          reportCode,
          reportName,
          format,
          exportedCount: Array.isArray(rows) ? rows.length : 0,
          generatedAt: new Date().toISOString(),
        },
      });
    });
}

/**
 * §1G Rule #16.1 — Manufacturing native chained Hono sub-app.
 * Composes the reports + lifecycle custom sub-apps and the resource routes.
 * Static paths are registered BEFORE the `:id` param routes (ROUTE-ORDER FIX).
 */
export function buildManufacturingHonoApp(auth: Auth) {
  const machineColumns = ['id', 'code', 'name', 'tonnage', 'plant', 'status', 'brand', 'model', 'hourly_rate', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'];
  const moldColumns = ['id', 'asset_code', 'asset_name', 'asset_type', 'status', 'current_plant_id', 'current_plant_name', 'current_store_id', 'current_store_name', 'cavity_count', 'tonnage', 'last_transfer_date', 'passport', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'];
  const woColumns = ['id', 'code', 'item_code', 'machine_id', 'target_qty', 'produced_qty', 'good_qty', 'rejection_qty', 'status', 'priority', 'start_date', 'due_date', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'];
  const prodEntryColumns = [
    'id', 'tenant_id', 'plant_id', 'work_order_id', 'machine_id', 'operator_id',
    'shift_id', 'entry_timestamp', 'shots_produced', 'good_qty', 'rejected_qty',
    'rejection_reason_code', 'regrind_kg_generated', 'version', 'created_at', 'updated_at'
  ];
  const downtimeColumns = [
    'id', 'tenant_id', 'plant_id', 'machine_id', 'start_time', 'end_time',
    'duration_minutes', 'category', 'reason_code', 'comments', 'version', 'created_at', 'updated_at'
  ];

  const workOrderConfig = {
    subject: 'WorkOrder' as const,
    table: 'work_orders',
    columns: woColumns,
    searchColumns: ['code', 'item_code', 'status', 'priority'],
    sortAllowlist: ['created_at', 'updated_at', 'code', 'target_qty', 'start_date', 'due_date'],
    createSchema: zod.workOrderCreateSchema,
    updateSchema: zod.workOrderUpdateSchema,
    beforeCreate: workOrderAutoSecHook,
  };

  const prodEntryConfig = {
    subject: 'WorkOrder' as const,
    table: 'production_entries',
    columns: prodEntryColumns,
    searchColumns: ['work_order_id', 'machine_id', 'operator_id', 'shift_id'],
    sortAllowlist: ['created_at', 'updated_at', 'entry_timestamp', 'good_qty'],
    createSchema: zod.insertProductionEntrySchema,
    updateSchema: zod.updateProductionEntrySchema,
    beforeCreate: productionEntryHook,
  };

  const downtimeConfig = {
    subject: 'Machine' as const,
    table: 'downtime_logs',
    columns: downtimeColumns,
    searchColumns: ['machine_id', 'category', 'reason_code', 'comments'],
    sortAllowlist: ['created_at', 'updated_at', 'start_time', 'duration_minutes'],
    createSchema: zod.insertDowntimeLogSchema,
    updateSchema: zod.updateDowntimeLogSchema,
  };

  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildManufacturingReportsApp())
    .route('/', buildWorkOrderLifecycleApp())
    .route('/', registerResourceRoutesHono('/machines', {
      subject: 'Machine',
      table: 'machines',
      columns: machineColumns,
      searchColumns: ['code', 'name', 'brand', 'model', 'plant'],
      sortAllowlist: ['created_at', 'updated_at', 'code', 'name', 'tonnage', 'hourly_rate'],
      createSchema: zod.machineCreateSchema,
      updateSchema: zod.machineUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/molds', {
      subject: 'Machine',
      table: 'asset_mold_registry',
      columns: moldColumns,
      searchColumns: ['asset_code', 'asset_name', 'asset_type', 'status'],
      sortAllowlist: ['created_at', 'updated_at', 'asset_code', 'asset_name', 'status'],
      createSchema: zod.assetMoldCreateSchema,
      updateSchema: zod.assetMoldUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/work-orders', workOrderConfig))
    .route('/', registerResourceRoutesHono('/work_orders', workOrderConfig))
    .route('/', registerResourceRoutesHono('/production-entries', prodEntryConfig))
    .route('/', registerResourceRoutesHono('/production_entries', prodEntryConfig))
    .route('/', registerResourceRoutesHono('/downtime-logs', downtimeConfig))
    .route('/', registerResourceRoutesHono('/downtime_logs', downtimeConfig));
}

/**
 * Certified Production (PRD) report catalog — 15 reports across 5 categories.
 * Exported so the frontend / tests can reference the same SSOT.
 */
export const ENTERPRISE_PRODUCTION_REPORTS_CATALOG = [
  // 1. WORK ORDERS & SCHEDULES (4 Reports)
  {
    reportCode: 'RMFG1221B02T01',
    reportName: 'Work Order List - By Resource & BOM Material Issue',
    pdfFileName: 'Work Order List.pdf',
    category: 'WORK_ORDERS',
    subCategory: 'Shopfloor Work Orders',
    description: 'Resource-grouped work order register detailing finished good receipt targets alongside BOM resin/masterbatch issue quantities.',
    requiredFilters: ['dateRange', 'plant', 'resource', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1221D01T01',
    reportName: 'Work Order List (1) - Issue vs Receipt Matrix',
    pdfFileName: 'Work Order List (1).pdf',
    category: 'WORK_ORDERS',
    subCategory: 'Material-to-FG Matrix',
    description: 'Dual-column work order matrix comparing issued polymer stock codes and grades against molded component receipt quantities.',
    requiredFilters: ['dateRange', 'plant', 'resource', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1254A01T01',
    reportName: 'Production Schedule List',
    pdfFileName: 'Production Schedule List.pdf',
    category: 'WORK_ORDERS',
    subCategory: 'Master Production Schedule',
    description: 'Master production schedule tracking scheduled, adjusted, and processed quantities with BOM requirement and transfer balances.',
    requiredFilters: ['dateRange', 'plant', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1202A01T01',
    reportName: 'Outstanding Receipts (Pending WO Balance)',
    pdfFileName: 'Outstanding Receipts.pdf',
    category: 'WORK_ORDERS',
    subCategory: 'Open Work Order Backlog',
    description: 'Resource and customer-grouped backlog of open work orders detailing days overdue, target quantity to produce, received quantity, and pending balance.',
    requiredFilters: ['dateRange', 'plant', 'resource', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },

  // 2. PRODUCTION RECEIPTS (2 Reports)
  {
    reportCode: 'RMFG1224AM02T01',
    reportName: 'Production Receipt List - Shift & Cycle Time Log',
    pdfFileName: 'Production Receipt List.pdf',
    category: 'RECEIPTS',
    subCategory: 'PRN Shift Output Register',
    description: 'Shift-wise Production Receipt Note (PRN) log capturing machine resource, WO#, downtime, received/rejected qty, cycle time (sec), and running hours.',
    requiredFilters: ['dateRange', 'plant', 'resource', 'shift', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1224D01T14',
    reportName: 'Production Receipt List (1) - By Customer & Lot#',
    pdfFileName: 'Production Receipt List (1).pdf',
    category: 'RECEIPTS',
    subCategory: 'Customer Lot Traceability',
    description: 'Customer-grouped production receipt register tracking operator staff, WO#, stock code, grade, revision, lot#, package#, dock location, and received qty.',
    requiredFilters: ['dateRange', 'plant', 'customer', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },

  // 3. ISSUES & TRANSFERS (2 Reports)
  {
    reportCode: 'RMFG1223B01T02',
    reportName: 'Production Issue List (Raw Material Issues)',
    pdfFileName: 'Production Issue List.pdf',
    category: 'ISSUES_TRANSFERS',
    subCategory: 'Resin & Masterbatch Issues',
    description: 'Chronological shopfloor material issue register detailing staff issuer, work order, customer allocation, resin stock code, UOM, and kgs issued.',
    requiredFilters: ['dateRange', 'plant', 'itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1230A01T01',
    reportName: 'Transfer List - By Date (Inter-Store Resin Transfer)',
    pdfFileName: 'Transfer List-By Date.pdf',
    category: 'ISSUES_TRANSFERS',
    subCategory: 'Store-to-Line Transfers',
    description: 'Date-grouped inter-store material transfer register tracking Transfer#, source plant, destination unit store, polymer grade, qty to transfer, and received qty.',
    requiredFilters: ['dateRange', 'plant', 'store', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },

  // 4. QUALITY & REJECTIONS (5 Reports)
  {
    reportCode: 'RMFG1244AM01T02',
    reportName: 'QC List (Detailed Lot Inspection Register)',
    pdfFileName: 'QC List.pdf',
    category: 'QUALITY',
    subCategory: 'In-Process & Final QC',
    description: 'Detailed Quality Control (QC#) inspection register recording inspector staff, reference date, molded item, model/mold code, lot#, checked, passed, and rejected units.',
    requiredFilters: ['dateRange', 'plant', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1241AM01XT01',
    reportName: 'QC List Summary - By Customer',
    pdfFileName: 'QC List Summary - By Customer.pdf',
    category: 'QUALITY',
    subCategory: 'Customer Quality Rollup',
    description: 'Customer-wise consolidated QC inspection summary aggregating total checked, passed, and rejected quantities across battery container and automotive SKUs.',
    requiredFilters: ['dateRange', 'plant', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1241AM01XT02',
    reportName: 'QC List Summary - By Customer (1) (Unit-II Consolidated)',
    pdfFileName: 'QC List Summary - By Customer (1).pdf',
    category: 'QUALITY',
    subCategory: 'Plant Unit-II QC Rollup',
    description: 'Unit-II customer quality rollup for EXIDE and UNO MINDA P-II molded assemblies with 100% first-pass yield verification.',
    requiredFilters: ['dateRange', 'plant', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1248AM01T02',
    reportName: 'Rejection List (PR) - By Customer',
    pdfFileName: 'Rejection List(PR) - By Customer.pdf',
    category: 'QUALITY',
    subCategory: 'Production Receipt Rejections',
    description: 'Customer-grouped production receipt (PRN#) rejection audit log detailing defect reason, rejection type, lot#, operator staff, and rejected quantity.',
    requiredFilters: ['dateRange', 'plant', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG1247AM01T02',
    reportName: 'Rejection List (QC) - By Customer',
    pdfFileName: 'Rejection List(QC) - By Customer.pdf',
    category: 'QUALITY',
    subCategory: 'QC Gate Rejections',
    description: 'Quality gate (QC#) rejection register by customer capturing molding defects (short shot, flash, sink mark, warpage), lot#, and rejected quantities.',
    requiredFilters: ['dateRange', 'plant', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },

  // 5. OEE & TELEMETRY (2 Reports)
  {
    reportCode: 'RMFG125001TGMS',
    reportName: 'OEE Report (A2)(L) - Resource Daily Matrix',
    pdfFileName: 'OEE Report(A2)(L).pdf',
    category: 'OEE',
    subCategory: 'Machine Daily OEE Matrix',
    description: 'Multi-day IMM resource OEE matrix comparing Planned Hours, Available Hours, Accepted Qty, Availability%, Planned Qty, Produced Qty, Production%, Quality%, and OEE%.',
    requiredFilters: ['dateRange', 'plant', 'resource', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
  {
    reportCode: 'RMFG125001TSP',
    reportName: 'OEE Report (I)(A2)(L) - Item & Shift Telemetry',
    pdfFileName: 'OEE Report(I)(A2)(L).pdf',
    category: 'OEE',
    subCategory: 'Shift & Cycle Telemetry',
    description: 'Granular shift-level OEE telemetry by IMM machine and item detailing Available Time, DownTime, RunTime, CycleTime(Sec), Parts/Min, Target vs Produced Qty, PPM, and 3-factor OEE%.',
    requiredFilters: ['dateRange', 'plant', 'resource', 'shift', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
  },
];
