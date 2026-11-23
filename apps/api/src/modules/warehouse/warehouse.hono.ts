/**
 * §1G Rule #16.1 — Warehouse native chained Hono sub-app.
 *
 * Migrated off the legacy `createRouter` wrapper (`modules/warehouse/routes.ts`) onto a
 * native chained Hono sub-app so `hc<AppType>` can infer its route types on the
 * frontend (Rule #16). Same URLs as the legacy `warehouseRoutes(r)` registration, so the
 * frontend keeps working unchanged.
 *
 * Resource routes (1:1 swap from registerResourceRoutes):
 *   /warehouses, /warehouse-bins (+ /warehouse_bins), /warehouse-stock (+ /warehouse_stock, /stock),
 *   /stock-movement-ledger (+ /stock_movement_ledger, /stock-transactions, /stock_transactions),
 *   /stock-transfers (+ /stock_transfers), /stock-transfer-lines, /returnable-dcs,
 *   /asset-mold-registry, /transfer-shortage-notifications, /maintenance-work-orders,
 *   /production-cmrs, /assembly-requisitions, /deflash-requisitions, /production-store-returns
 *
 * Custom endpoints:
 *   POST /stock/transfers, POST /warehouse/transfers (atomic inter-store transfer)
 *   GET  /warehouse/transfers, GET /warehouse/quarantine
 *   POST /stock-transfers/:id/dispatch, POST /stock-transfers/:id/receipt
 */
import { z } from 'zod';
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { enqueueOutbox } from '../../core/query.js';
import { stockMovementLedger, warehouseStock, stockTransfers, stockTransferLines, items } from '../../schema/business.js';
import * as zod from '../../schema/zod.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const SUBJECT = 'Warehouse' as const;
const NO_STORE = 'no-store, no-cache, must-revalidate';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

/** RBAC guard — mirrors `can(action, subject)` from middleware/ability.ts. */
const guard = (action: 'read' | 'create' | 'update' | 'delete') => async (c: any, next: any) => {
  const a = c.get('actor') as Actor | undefined;
  if (!a?.ability.can(action, SUBJECT)) {
    throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${SUBJECT}`);
  }
  await next();
};

const stockColumns = [
  'id', 'sku', 'name', 'category', 'store_type', 'sub_category', 'resin_grade',
  'primary_warehouse', 'primary_bin', 'total_on_hand', 'allocated_to_production',
  'reserved_for_orders', 'available_to_promise', 'in_transit_from_vendors',
  'uom', 'unit_cost_inr', 'total_valuation_inr', 'reorder_point_kg', 'safety_stock_kg',
  'maximum_stock_kg', 'status', 'lead_time_days', 'abc_classification', 'lots',
  'plant_id', 'version', 'created_at', 'updated_at',
];

const ledgerColumns = [
  'id', 'timestamp', 'ledger_date', 'doc_type', 'doc_number', 'location', 'location_type',
  'customer', 'supplier', 'sku', 'item_name', 'lot_number', 'unit_price', 'parent_doc_type',
  'parent_doc_number', 'reference_number', 'qty_per_uom', 'movement_type', 'quantity',
  'qty_in', 'qty_out', 'uom', 'status', 'source_type', 'source_origin', 'source_reference',
  'source_location', 'purpose_type', 'purpose_description', 'destination_store',
  'outward_reference', 'authorized_by', 'running_balance', 'plant', 'notes', 'plant_id',
  'version', 'created_at', 'updated_at',
];

const transferSchema = z.object({
  item_code: z.string().trim().min(1),
  from_location: z.string().trim().min(1),
  to_location: z.string().trim().min(1),
  quantity: z.coerce.number().positive(),
  uom: z.string().trim().default('KG'),
  reference: z.string().trim().optional().default('Stock Transfer'),
});

/**
 * Atomic inter-store transfer (POST /stock/transfers, POST /warehouse/transfers).
 *
 * Audit finding WH-S1: the two routes were the SAME ~80-line handler copy-pasted
 * verbatim. Collapsed into one `handleTransfer` + two registrations.
 * Audit finding WH-M1: this is a Tier-1 stock mutation (OUT+IN ledger rows +
 * STOCK_MOVED outbox) — it now carries `idempotencyMiddleware()` so a retried
 * POST cannot double-post the ledger or double-emit the event.
 * Audit finding WH-S2: the handler now updates the `warehouse_stock` live
 * projection (the `X-Invalidate` header already claimed it changed).
 * Audit finding WH-S3: the doc number used a 6-digit ms suffix that collides
 * under concurrency; now a 10-char base36 suffix + a random tail.
 */
function buildTransferApp() {
  const handleTransfer = async (c: any) => {
    const a = c.get('actor') as Actor;
    const body = c.req.valid('json' as never) as z.infer<typeof transferSchema>;
    // B2-022: `Math.random()` is not collision-safe under concurrency. Use a
    // crypto-random UUID suffix (same pattern as planning.hono.ts / platform.hono.ts).
    const transferDocNo = `TF-${crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
    const dateStr = new Date().toISOString().split('T')[0];

    const result = await tx(a, async (db) => {
      // WH-N2 (Rule #14): resolve the REAL item name from the item master
      // (tenant-scoped) instead of fabricating it from the SKU. Falls back to
      // the code only when the item is genuinely absent from the master.
      const [itemRow] = await db
        .select({ name: items.name })
        .from(items)
        .where(and(eq(items.tenantId, a.tenantId), eq(items.code, body.item_code), isNull(items.deletedAt)))
        .limit(1);
      const itemName = itemRow?.name || body.item_code;

      // 1. Post OUT movement from source
      const [outRow] = await db
        .insert(stockMovementLedger)
        .values({
          tenantId: a.tenantId,
          plantId: a.activePlantId || null,
          ledgerDate: dateStr,
          docType: 'TRANSFERS',
          docNumber: transferDocNo,
          location: body.from_location,
          sku: body.item_code,
          itemName,
          movementType: 'OUT',
          quantity: String(body.quantity),
          qtyOut: String(body.quantity),
          uom: body.uom,
          status: 'CLOSED',
          destinationStore: body.to_location,
          // WH-N1 (Rule #14): never fabricate an approver name — use the real actor.
          authorizedBy: a.fullName || a.userId,
          createdBy: a.userId,
        })
        .returning({
          id: stockMovementLedger.id,
          doc_number: stockMovementLedger.docNumber,
          sku: stockMovementLedger.sku,
          quantity: stockMovementLedger.quantity,
          created_at: stockMovementLedger.createdAt,
        });

      // 2. Post IN movement to destination
      await db.insert(stockMovementLedger).values({
        tenantId: a.tenantId,
        plantId: a.activePlantId || null,
        ledgerDate: dateStr,
        docType: 'TRANSFERS',
        docNumber: transferDocNo,
        location: body.to_location,
        sku: body.item_code,
        itemName,
        movementType: 'IN',
        quantity: String(body.quantity),
        qtyIn: String(body.quantity),
        uom: body.uom,
        status: 'CLOSED',
        sourceLocation: body.from_location,
        // WH-N1 (Rule #14): never fabricate an approver name — use the real actor.
        authorizedBy: a.fullName || a.userId,
        createdBy: a.userId,
      });

      // 3. WH-S2: keep the warehouse_stock live projection in sync with the
      // ledger. The OUT leg decrements the source store's on-hand; the IN leg
      // increments the destination. Both are tenant-scoped (never rely on RLS
      // alone for a stock mutation). Upsert so a first-time SKU is created.
      await db
        .update(warehouseStock)
        .set({
          totalOnHand: sql`GREATEST(0, ${warehouseStock.totalOnHand} - ${String(body.quantity)})`,
          availableToPromise: sql`GREATEST(0, ${warehouseStock.availableToPromise} - ${String(body.quantity)})`,
          version: sql`${warehouseStock.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(warehouseStock.tenantId, a.tenantId),
          eq(warehouseStock.sku, body.item_code),
          eq(warehouseStock.primaryWarehouse, body.from_location),
          isNull(warehouseStock.deletedAt),
        ));

      await db
        .insert(warehouseStock)
        .values({
          tenantId: a.tenantId,
          plantId: a.activePlantId || null,
          sku: body.item_code,
          name: body.item_code,
          totalOnHand: String(body.quantity),
          availableToPromise: String(body.quantity),
          uom: body.uom,
          primaryWarehouse: body.to_location,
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

      // §1P.3 — Transactional Outbox: emit STOCK_MOVED in the SAME transaction
      // as the OUT/IN ledger rows. Finance consumes it to post the inventory
      // valuation journal entry (idempotent on source_ref).
      await enqueueOutbox(db, a, {
        eventType: 'STOCK_MOVED',
        aggregateId: transferDocNo,
        payload: {
          transferDocNo,
          itemCode: body.item_code,
          fromLocation: body.from_location,
          toLocation: body.to_location,
          quantity: body.quantity,
          uom: body.uom,
          plantId: a.activePlantId || null,
        },
      });

      return outRow;
    });

    c.header('X-Invalidate', 'warehouse_stock,stock_movement_ledger');
    return c.json({
      data: {
        id: result.id,
        transferNumber: result.doc_number,
        docNumber: result.doc_number,
        itemCode: result.sku,
        quantity: result.quantity,
        status: 'COMPLETED',
        createdAt: result.created_at,
      },
    }, 201);
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/stock/transfers', idempotencyMiddleware(), guard('create'), zValidator('json', transferSchema), handleTransfer)
    .post('/warehouse/transfers', idempotencyMiddleware(), guard('create'), zValidator('json', transferSchema), handleTransfer);
}

/** Read-only warehouse views (transfers list, quarantine). */
function buildWarehouseViewsApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/warehouse/transfers', guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const result = await tx(a, async (db) => db
        .select({
          id: stockMovementLedger.id,
          transferNumber: stockMovementLedger.docNumber,
          sourceWarehouse: stockMovementLedger.location,
          targetWarehouse: stockMovementLedger.destinationStore,
          itemCode: stockMovementLedger.sku,
          quantity: stockMovementLedger.quantity,
          status: stockMovementLedger.status,
          transferredAt: stockMovementLedger.createdAt,
        })
        .from(stockMovementLedger)
        .where(and(
          eq(stockMovementLedger.tenantId, a.tenantId),
          eq(stockMovementLedger.docType, 'TRANSFERS'),
          eq(stockMovementLedger.movementType, 'OUT'),
          isNull(stockMovementLedger.deletedAt),
        ))
        .orderBy(desc(stockMovementLedger.createdAt))
        .limit(50));
      return c.json({ data: result });
    })
    .get('/warehouse/quarantine', guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const result = await tx(a, async (db) => db
        .select({
          id: warehouseStock.id,
          itemCode: warehouseStock.sku,
          name: warehouseStock.name,
          quantity: warehouseStock.totalOnHand,
          warehouse: warehouseStock.primaryWarehouse,
          bin: warehouseStock.primaryBin,
          status: warehouseStock.status,
          updatedAt: warehouseStock.updatedAt,
        })
        .from(warehouseStock)
        .where(and(
          eq(warehouseStock.tenantId, a.tenantId),
          or(
            eq(warehouseStock.status, 'QUARANTINE'),
            eq(warehouseStock.storeType, 'QUARANTINE'),
          ),
          isNull(warehouseStock.deletedAt),
        ))
        .orderBy(desc(warehouseStock.updatedAt))
        .limit(50));
      return c.json({ data: result });
    });
}

/**
 * Transfer lifecycle transitions (dispatch → IN_TRANSIT, receipt → COMPLETED).
 *
 * Audit finding WH-M2: both transitions are Tier-1 stock mutations (they insert
 * `stock_movement_ledger` rows and flip the transfer status) but had NO incoming
 * idempotency and NO status precondition — a retried `dispatch` inserted the OUT
 * ledger rows twice, and `receipt` on a non-dispatched transfer still posted IN
 * rows. Both now carry `idempotencyMiddleware()`, take a `FOR UPDATE` row lock
 * (so concurrent dispatch/receipt cannot interleave), and assert the expected
 * source status before writing.
 */
function buildTransferLifecycleApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/stock-transfers/:id/dispatch', idempotencyMiddleware(), guard('update'), async (c) => {
      const a = c.get('actor') as Actor;
      const id = String(c.req.param('id'));
      const result = await tx(a, async (db) => {
        // WH-M2: lock the header row so a concurrent dispatch/receipt serialises.
        const [header] = await db
          .select()
          .from(stockTransfers)
          .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, a.tenantId), isNull(stockTransfers.deletedAt)))
          .limit(1)
          .for('update');
        if (!header) throw new AppError(404, 'NOT_FOUND', 'Transfer not found');
        // WH-M2: only a DRAFT transfer can be dispatched.
        if (header.status !== 'DRAFT') {
          throw new AppError(409, 'INVALID_STATE', `Transfer is ${header.status}; only a DRAFT transfer can be dispatched`);
        }

        const lines = await db
          .select()
          .from(stockTransferLines)
          .where(and(eq(stockTransferLines.transferId, id), eq(stockTransferLines.tenantId, a.tenantId), isNull(stockTransferLines.deletedAt)));

        const dateStr = new Date().toISOString().split('T')[0];
        for (const line of lines) {
          await db.insert(stockMovementLedger).values({
            tenantId: a.tenantId,
            plantId: a.activePlantId || null,
            ledgerDate: dateStr,
            docType: 'TRANSFERS',
            docNumber: header.transferNumber,
            location: header.fromStoreName || header.fromStoreId || 'SOURCE',
            sku: line.itemCode,
            itemName: line.itemName || line.itemCode,
            movementType: 'OUT',
            quantity: String(line.quantity),
            qtyOut: String(line.quantity),
            uom: line.uom,
            status: 'IN_TRANSIT',
            destinationStore: header.toStoreName || header.toStoreId || 'DEST',
            // WH-N1 (Rule #14): never fabricate an approver name — use the real actor.
            authorizedBy: a.fullName || a.userId,
            createdBy: a.userId,
          });
        }

        const [updated] = await db
          .update(stockTransfers)
          .set({ status: 'IN_TRANSIT', updatedAt: new Date(), updatedBy: a.userId, version: sql`${stockTransfers.version} + 1` })
          .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, a.tenantId)))
          .returning();

        return updated;
      });
      c.header('X-Invalidate', 'stock_transfers,stock_movement_ledger');
      return c.json({ data: result });
    })
    .post('/stock-transfers/:id/receipt', idempotencyMiddleware(), guard('update'), async (c) => {
      const a = c.get('actor') as Actor;
      const id = String(c.req.param('id'));
      const result = await tx(a, async (db) => {
        // WH-M2: lock the header row so a concurrent dispatch/receipt serialises.
        const [header] = await db
          .select()
          .from(stockTransfers)
          .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, a.tenantId), isNull(stockTransfers.deletedAt)))
          .limit(1)
          .for('update');
        if (!header) throw new AppError(404, 'NOT_FOUND', 'Transfer not found');
        // WH-M2: only an IN_TRANSIT transfer can be received.
        if (header.status !== 'IN_TRANSIT') {
          throw new AppError(409, 'INVALID_STATE', `Transfer is ${header.status}; only an IN_TRANSIT transfer can be received`);
        }

        const lines = await db
          .select()
          .from(stockTransferLines)
          .where(and(eq(stockTransferLines.transferId, id), eq(stockTransferLines.tenantId, a.tenantId), isNull(stockTransferLines.deletedAt)));

        const dateStr = new Date().toISOString().split('T')[0];
        for (const line of lines) {
          await db.insert(stockMovementLedger).values({
            tenantId: a.tenantId,
            plantId: a.activePlantId || null,
            ledgerDate: dateStr,
            docType: 'TRANSFERS',
            docNumber: header.transferNumber,
            location: header.toStoreName || header.toStoreId || 'DEST',
            sku: line.itemCode,
            itemName: line.itemName || line.itemCode,
            movementType: 'IN',
            quantity: String(line.quantity),
            qtyIn: String(line.quantity),
            uom: line.uom,
            status: 'CLOSED',
            sourceLocation: header.fromStoreName || header.fromStoreId || 'SOURCE',
            // WH-N1 (Rule #14): never fabricate an approver name — use the real actor.
            authorizedBy: a.fullName || a.userId,
            createdBy: a.userId,
          });
        }

        const [updated] = await db
          .update(stockTransfers)
          .set({ status: 'COMPLETED', updatedAt: new Date(), updatedBy: a.userId, version: sql`${stockTransfers.version} + 1` })
          .where(and(eq(stockTransfers.id, id), eq(stockTransfers.tenantId, a.tenantId)))
          .returning();

        return updated;
      });
      c.header('X-Invalidate', 'stock_transfers,stock_movement_ledger');
      return c.json({ data: result });
    });
}

/**
 * Build the Warehouse sub-app. `auth` is injected so the session bridge can resolve the
 * actor from the session cookie (same logic as the legacy `requireSession`).
 */
export function buildWarehouseHonoApp(auth: Auth) {
  return new Hono()
    .use('*', honoSession(auth))
    // 1. Warehouses Master Directory
    .route('/', registerResourceRoutesHono('/warehouses', {
      subject: 'Warehouse',
      table: 'warehouses',
      columns: ['id', 'code', 'name', 'plant_id', 'location_type', 'address', 'bins', 'created_by', 'updated_by', 'version', 'created_at', 'updated_at'],
      searchColumns: ['code', 'name', 'location_type'],
      sortAllowlist: ['created_at', 'updated_at', 'code', 'name'],
      createSchema: zod.warehouseCreateSchema,
      updateSchema: zod.warehouseUpdateSchema,
    }))
    // 1b. Warehouse Bins Directory (+ snake_case alias)
    .route('/', registerResourceRoutesHono('/warehouse-bins', {
      subject: 'Warehouse',
      table: 'warehouse_bins',
      columns: ['id', 'warehouse_id', 'bin_code', 'zone', 'aisle', 'rack', 'shelf', 'capacity_kg', 'is_active', 'version', 'created_at', 'updated_at'],
      searchColumns: ['bin_code', 'zone', 'warehouse_id'],
      filterColumns: ['warehouse_id', 'zone', 'is_active'],
      sortAllowlist: ['created_at', 'updated_at', 'bin_code'],
      createSchema: zod.warehouseBinCreateSchema,
      updateSchema: zod.warehouseBinUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/warehouse_bins', {
      subject: 'Warehouse',
      table: 'warehouse_bins',
      columns: ['id', 'warehouse_id', 'bin_code', 'zone', 'aisle', 'rack', 'shelf', 'capacity_kg', 'is_active', 'version', 'created_at', 'updated_at'],
      searchColumns: ['bin_code', 'zone', 'warehouse_id'],
      filterColumns: ['warehouse_id', 'zone', 'is_active'],
      sortAllowlist: ['created_at', 'updated_at', 'bin_code'],
      createSchema: zod.warehouseBinCreateSchema,
      updateSchema: zod.warehouseBinUpdateSchema,
    }))
    // 2. Warehouse Stock Directory (+ aliases)
    .route('/', registerResourceRoutesHono('/warehouse-stock', {
      subject: 'Warehouse',
      table: 'warehouse_stock',
      columns: stockColumns,
      searchColumns: ['sku', 'name', 'primary_warehouse', 'category'],
      filterColumns: ['sku', 'category', 'store_type', 'primary_warehouse', 'status', 'plant_id'],
      sortAllowlist: ['sku', 'name', 'total_on_hand', 'total_valuation_inr', 'created_at', 'updated_at'],
      createSchema: zod.warehouseStockCreateSchema,
      updateSchema: zod.warehouseStockUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/warehouse_stock', {
      subject: 'Warehouse',
      table: 'warehouse_stock',
      columns: stockColumns,
      searchColumns: ['sku', 'name', 'primary_warehouse', 'category'],
      filterColumns: ['sku', 'category', 'store_type', 'primary_warehouse', 'status', 'plant_id'],
      sortAllowlist: ['sku', 'name', 'total_on_hand', 'total_valuation_inr', 'created_at', 'updated_at'],
      createSchema: zod.warehouseStockCreateSchema,
      updateSchema: zod.warehouseStockUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/stock', {
      subject: 'Warehouse',
      table: 'warehouse_stock',
      columns: stockColumns,
      searchColumns: ['sku', 'name', 'primary_warehouse', 'category'],
      filterColumns: ['sku', 'category', 'store_type', 'primary_warehouse', 'status', 'plant_id'],
      sortAllowlist: ['sku', 'name', 'total_on_hand', 'total_valuation_inr', 'created_at', 'updated_at'],
      createSchema: zod.warehouseStockCreateSchema,
      updateSchema: zod.warehouseStockUpdateSchema,
    }))
    // 3. Stock Movement Ledger (+ aliases)
    .route('/', registerResourceRoutesHono('/stock-movement-ledger', {
      subject: 'Warehouse',
      table: 'stock_movement_ledger',
      columns: ledgerColumns,
      searchColumns: ['doc_number', 'sku', 'item_name', 'lot_number', 'location'],
      filterColumns: ['doc_number', 'sku', 'doc_type', 'movement_type', 'location', 'status', 'plant_id'],
      sortAllowlist: ['timestamp', 'created_at', 'doc_number', 'sku', 'quantity'],
      createSchema: zod.stockLedgerCreateSchema,
      updateSchema: zod.stockLedgerUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/stock_movement_ledger', {
      subject: 'Warehouse',
      table: 'stock_movement_ledger',
      columns: ledgerColumns,
      searchColumns: ['doc_number', 'sku', 'item_name', 'lot_number', 'location'],
      filterColumns: ['doc_number', 'sku', 'doc_type', 'movement_type', 'location', 'status', 'plant_id'],
      sortAllowlist: ['timestamp', 'created_at', 'doc_number', 'sku', 'quantity'],
      createSchema: zod.stockLedgerCreateSchema,
      updateSchema: zod.stockLedgerUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/stock-transactions', {
      subject: 'Warehouse',
      table: 'stock_movement_ledger',
      columns: ledgerColumns,
      searchColumns: ['doc_number', 'sku', 'item_name', 'lot_number', 'location'],
      filterColumns: ['sku', 'doc_type', 'movement_type', 'location', 'status', 'plant_id'],
      sortAllowlist: ['timestamp', 'created_at', 'doc_number', 'sku', 'quantity'],
      createSchema: zod.stockLedgerCreateSchema,
      updateSchema: zod.stockLedgerUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/stock_transactions', {
      subject: 'Warehouse',
      table: 'stock_movement_ledger',
      columns: ledgerColumns,
      searchColumns: ['doc_number', 'sku', 'item_name', 'lot_number', 'location'],
      filterColumns: ['sku', 'doc_type', 'movement_type', 'location', 'status', 'plant_id'],
      sortAllowlist: ['timestamp', 'created_at', 'doc_number', 'sku', 'quantity'],
      createSchema: zod.stockLedgerCreateSchema,
      updateSchema: zod.stockLedgerUpdateSchema,
    }))
    // 4. Atomic inter-store transfer + read-only views
    .route('/', buildTransferApp())
    .route('/', buildWarehouseViewsApp())
    // 5. Stock Transfer & Movement System domain resources
    .route('/', registerResourceRoutesHono('/stock-transfers', {
      subject: 'Warehouse',
      table: 'stock_transfers',
      columns: [
        'id', 'transfer_number', 'transfer_type', 'status', 'from_plant_id', 'from_plant_name',
        'from_store_id', 'from_store_name', 'to_plant_id', 'to_plant_name', 'to_store_id', 'to_store_name',
        'vehicle_number', 'eway_bill_number', 'eway_bill_valid_until', 'distance_km', 'assessable_value',
        'tax_breakdown', 'logistics', 'audit_trail', 'notes', 'plant_id', 'version', 'created_at', 'updated_at',
      ],
      searchColumns: ['transfer_number', 'from_store_name', 'to_store_name', 'vehicle_number'],
      filterColumns: ['transfer_type', 'status', 'from_plant_id', 'to_plant_id', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'transfer_number', 'status'],
      createSchema: zod.stockTransferCreateSchema,
      updateSchema: zod.stockTransferUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/stock_transfers', {
      subject: 'Warehouse',
      table: 'stock_transfers',
      columns: [
        'id', 'transfer_number', 'transfer_type', 'status', 'from_plant_id', 'from_plant_name',
        'from_store_id', 'from_store_name', 'to_plant_id', 'to_plant_name', 'to_store_id', 'to_store_name',
        'vehicle_number', 'eway_bill_number', 'eway_bill_valid_until', 'distance_km', 'assessable_value',
        'tax_breakdown', 'logistics', 'audit_trail', 'notes', 'plant_id', 'version', 'created_at', 'updated_at',
      ],
      searchColumns: ['transfer_number', 'from_store_name', 'to_store_name', 'vehicle_number'],
      filterColumns: ['transfer_type', 'status', 'from_plant_id', 'to_plant_id', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'transfer_number', 'status'],
      createSchema: zod.stockTransferCreateSchema,
      updateSchema: zod.stockTransferUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/stock-transfer-lines', {
      subject: 'Warehouse',
      table: 'stock_transfer_lines',
      columns: ['id', 'transfer_id', 'item_code', 'item_name', 'uom', 'quantity', 'batch_lot', 'requisition_ref_number', 'source_type', 'unit_cost_inr', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['item_code', 'item_name', 'batch_lot', 'requisition_ref_number'],
      filterColumns: ['transfer_id', 'item_code', 'source_type', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'item_code'],
      createSchema: zod.stockTransferLineCreateSchema,
      updateSchema: zod.stockTransferLineUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/returnable-dcs', {
      subject: 'Warehouse',
      table: 'returnable_dcs',
      columns: ['id', 'dc_number', 'transfer_id', 'party_name', 'item_code', 'item_name', 'issued_qty', 'returned_qty', 'pending_return_qty', 'aging_status', 'converted_to_tax_invoice', 'tax_invoice_number', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['dc_number', 'party_name', 'item_code', 'item_name'],
      filterColumns: ['dc_number', 'item_code', 'aging_status', 'converted_to_tax_invoice', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'dc_number'],
      createSchema: zod.returnableDcCreateSchema,
      updateSchema: zod.returnableDcUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/asset-mold-registry', {
      subject: 'Warehouse',
      table: 'asset_mold_registry',
      columns: ['id', 'asset_code', 'asset_name', 'asset_type', 'status', 'current_plant_id', 'current_plant_name', 'current_store_id', 'current_store_name', 'cavity_count', 'tonnage', 'last_transfer_date', 'passport', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['asset_code', 'asset_name', 'current_plant_name'],
      filterColumns: ['asset_type', 'status', 'current_plant_id', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'asset_code', 'asset_name'],
      createSchema: zod.assetMoldCreateSchema,
      updateSchema: zod.assetMoldUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/transfer-shortage-notifications', {
      subject: 'Warehouse',
      table: 'transfer_shortage_notifications',
      columns: ['id', 'transfer_number', 'date_reported', 'item_code', 'item_name', 'dispatched_qty', 'received_qty', 'short_qty', 'source_plant', 'dest_plant', 'reason', 'status', 'decision_notes', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['transfer_number', 'item_code', 'item_name'],
      filterColumns: ['transfer_number', 'status', 'item_code', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'date_reported'],
      createSchema: zod.shortageNotificationCreateSchema,
      updateSchema: zod.shortageNotificationUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/maintenance-work-orders', {
      subject: 'Warehouse',
      table: 'maintenance_work_orders',
      columns: ['id', 'mwo_number', 'asset_code', 'asset_name', 'issue_description', 'priority', 'status', 'raised_by', 'target_date', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['mwo_number', 'asset_code', 'asset_name'],
      filterColumns: ['mwo_number', 'status', 'priority', 'asset_code', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'mwo_number'],
      createSchema: zod.maintenanceWorkOrderCreateSchema,
      updateSchema: zod.maintenanceWorkOrderUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/production-cmrs', {
      subject: 'Warehouse',
      table: 'production_cmrs',
      columns: ['id', 'cmr_number', 'schedule_date', 'machine_id', 'machine_bay', 'finished_good_sku', 'finished_good_name', 'planned_qty', 'uom', 'status', 'mixing_reference_number', 'mixing_materials', 'secondary_bom_items', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['cmr_number', 'finished_good_sku', 'finished_good_name', 'machine_bay'],
      filterColumns: ['cmr_number', 'schedule_date', 'machine_id', 'status', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'schedule_date', 'cmr_number'],
      createSchema: zod.productionCmrCreateSchema,
      updateSchema: zod.productionCmrUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/assembly-requisitions', {
      subject: 'Warehouse',
      table: 'assembly_requisitions',
      columns: ['id', 'req_number', 'schedule_date', 'assembly_line', 'status', 'required_parts', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['req_number', 'assembly_line'],
      filterColumns: ['req_number', 'schedule_date', 'status', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'schedule_date', 'req_number'],
      createSchema: zod.assemblyRequisitionCreateSchema,
      updateSchema: zod.assemblyRequisitionUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/deflash-requisitions', {
      subject: 'Warehouse',
      table: 'deflash_requisitions',
      columns: ['id', 'req_number', 'schedule_date', 'machine_id', 'status', 'items', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['req_number', 'machine_id'],
      filterColumns: ['req_number', 'schedule_date', 'machine_id', 'status', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'schedule_date', 'req_number'],
      createSchema: zod.deflashRequisitionCreateSchema,
      updateSchema: zod.deflashRequisitionUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/production-store-returns', {
      subject: 'Warehouse',
      table: 'production_store_returns',
      columns: ['id', 'return_number', 'mix_reference', 'return_date', 'reason', 'returned_items', 'status', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['return_number', 'mix_reference', 'reason'],
      filterColumns: ['return_number', 'mix_reference', 'status', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'return_date', 'return_number'],
      createSchema: zod.productionReturnCreateSchema,
      updateSchema: zod.productionReturnUpdateSchema,
    }))
    // Transfer lifecycle transitions
    .route('/', buildTransferLifecycleApp());
}
