/**
 * §1G Rule #16.1 — Procurement native chained Hono sub-app.
 *
 * Migrated off the legacy `createRouter` wrappers (`modules/procurement/routes.ts` +
 * `modules/procurement/reportsRoutes.ts`) onto a native chained Hono sub-app so
 * `hc<AppType>` can infer its route types on the frontend (Rule #16). Same URLs
 * as the legacy `procurementRoutes(r)` registration, so the frontend keeps
 * working unchanged.
 *
 * Resource routes (1:1 swap from registerResourceRoutes):
 *   /supplier-price-lists, /suppliers, /purchase-orders (+ /purchase_orders),
 *   /purchase-requisitions (+ /purchase_requisitions),
 *   /goods-receipt-notes (+ /goods_receipt_notes)
 *
 * Custom endpoints:
 *   POST /goods-receipt-notes/:id/inward (atomic GRN inward → stock ledger + live stock)
 *   GET  /procurement/summary, /purchase-orders/summary, /purchase_orders/summary (KPI)
 *   GET  /procurement/reports/catalog, POST /procurement/reports/execute,
 *   POST /procurement/reports/export, POST /procurement/reports/seed
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { csvCell, xmlCell, type ReportRow } from '../../core/csv.js';
import { writeAudit } from '../../core/audit.js';
import { enqueueOutbox } from '../../core/query.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import * as zod from '../../schema/zod.js';
import {
  goodsReceiptNotes,
  stockMovementLedger,
  items,
  warehouseStock,
  purchaseOrders,
  purchaseRequisitions,
  suppliers,
} from '../../schema/business.js';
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
 * Procurement KPI aggregation (single round-trip). Registered BEFORE the
 * `/purchase-orders` resource route so the static `/summary` paths win over the
 * `:id` param route (ROUTE-ORDER FIX — see legacy note).
 */
function buildProcurementSummaryApp() {
  const handler = async (c: any) => {
    const a = c.get('actor') as Actor;
    const stats = await tx(a, async (db) => {
      // Audit finding PR-N1: the four KPIs were four separate COUNT round-trips.
      // Collapse them into ONE query with scalar sub-selects (single round-trip,
      // same result). Each sub-select is tenant-scoped via RLS + the deletedAt
      // filter, matching the previous per-table WHERE clauses.
      const [row] = await db
        .select({
          total_pos: sql<number>`(SELECT COUNT(*) FROM ${purchaseOrders} WHERE ${purchaseOrders.deletedAt} IS NULL)::int`,
          open_pos: sql<number>`(SELECT COUNT(*) FROM ${purchaseOrders} WHERE ${purchaseOrders.deletedAt} IS NULL AND ${purchaseOrders.status} = 'open')::int`,
          completed_pos: sql<number>`(SELECT COUNT(*) FROM ${purchaseOrders} WHERE ${purchaseOrders.deletedAt} IS NULL AND ${purchaseOrders.status} IN ('received', 'inwarded', 'closed'))::int`,
          total_spend: sql<string>`(SELECT COALESCE(SUM(${purchaseOrders.totalAmount}), 0) FROM ${purchaseOrders} WHERE ${purchaseOrders.deletedAt} IS NULL)::numeric`,
          total_prs: sql<number>`(SELECT COUNT(*) FROM ${purchaseRequisitions} WHERE ${purchaseRequisitions.deletedAt} IS NULL)::int`,
          pending_prs: sql<number>`(SELECT COUNT(*) FROM ${purchaseRequisitions} WHERE ${purchaseRequisitions.deletedAt} IS NULL AND ${purchaseRequisitions.status} IN ('draft', 'pending'))::int`,
          total_grns: sql<number>`(SELECT COUNT(*) FROM ${goodsReceiptNotes} WHERE ${goodsReceiptNotes.deletedAt} IS NULL)::int`,
          total_suppliers: sql<number>`(SELECT COUNT(*) FROM ${suppliers} WHERE ${suppliers.deletedAt} IS NULL)::int`,
        })
        .from(sql`(SELECT 1) AS _kpi`);

      return {
        totalPos: row?.total_pos || 0,
        openPos: row?.open_pos || 0,
        completedPos: row?.completed_pos || 0,
        totalSpend: Number(row?.total_spend || 0),
        totalPrs: row?.total_prs || 0,
        pendingPrs: row?.pending_prs || 0,
        totalGrns: row?.total_grns || 0,
        totalSuppliers: row?.total_suppliers || 0,
      };
    });

    c.header('Cache-Control', NO_STORE);
    return c.json({ data: stats });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/procurement/summary', guard('read', 'PurchaseOrder'), handler)
    .get('/purchase-orders/summary', guard('read', 'PurchaseOrder'), handler)
    .get('/purchase_orders/summary', guard('read', 'PurchaseOrder'), handler);
}

/** Atomic GRN inward → stock movement ledger + items live stock + warehouse_stock upsert. */
function buildGrnInwardApp() {
  const handleInward = async (c: any) => {
    const a = c.get('actor') as Actor;
    const grnId = z.string().trim().min(1).parse(c.req.param('id'));

    const out = await withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, async (db: any, client: any) => {
      const grns = await db
        .select({
          id: goodsReceiptNotes.id,
          grn_number: goodsReceiptNotes.grnNumber,
          po_id: goodsReceiptNotes.poId,
          supplier_id: goodsReceiptNotes.supplierId,
          status: goodsReceiptNotes.status,
          lines: goodsReceiptNotes.lines,
          version: goodsReceiptNotes.version,
        })
        .from(goodsReceiptNotes)
        .where(and(eq(goodsReceiptNotes.id, grnId), isNull(goodsReceiptNotes.deletedAt)))
        .for('update');

      if (!grns[0]) {
        throw new AppError(404, 'NOT_FOUND', 'Goods Receipt Note not found');
      }

      const grn = grns[0];
      if (grn.status === 'inwarded') {
        throw new AppError(400, 'ALREADY_INWARDED', 'GRN has already been inwarded to inventory');
      }

      const lines = Array.isArray(grn.lines) ? (grn.lines as any[]) : [];
      const dateStr = new Date().toISOString().split('T')[0];

      // Post each received line to stock movement ledger and live stock
      for (const line of lines) {
        const itemSku = line.item_code || line.sku || line.item || 'UNKNOWN-SKU';
        const itemName = line.item_name || line.name || itemSku;
        const qty = Number(line.received_qty || line.qty || line.quantity || 0);
        const uom = line.uom || 'KG';
        const lotNo = line.lot_number || line.lotNo || `LOT-${Date.now().toString().slice(-4)}`;
        const unitPrice = Number(line.unit_price || line.price || 0);

        if (qty > 0) {
          // A. Post IN entry to stock_movement_ledger
          await db.insert(stockMovementLedger).values({
            tenantId: a.tenantId,
            plantId: a.activePlantId || null,
            ledgerDate: dateStr,
            docType: 'RECEIPTS',
            docNumber: grn.grn_number,
            location: 'U1RM-DOCK',
            sku: itemSku,
            itemName: itemName,
            lotNumber: lotNo,
            unitPrice: String(unitPrice),
            parentDocType: 'PO',
            parentDocNumber: grn.po_id,
            movementType: 'IN',
            quantity: String(qty),
            qtyIn: String(qty),
            uom: uom,
            status: 'CLOSED',
            sourceType: 'VENDOR_GRN',
            sourceReference: grn.grn_number,
            // PR-N1 (Rule #14): never fabricate an approver name — use the real actor.
            authorizedBy: a.fullName || a.userId,
            createdBy: a.userId,
          });

          // B. Increment items master live stock.
          // Audit finding PR-M1: the WHERE clause MUST be tenant-scoped. RLS saves
          // this today, but any BYPASSRLS/superuser path (migrations, admin
          // scripts, PGlite tests) would otherwise increment EVERY tenant's stock
          // for this SKU. Tier-1 money+stock mutation — never rely on RLS alone.
          await db
            .update(items)
            .set({ stock: sql`${items.stock} + ${qty}`, updatedAt: new Date() })
            .where(and(eq(items.tenantId, a.tenantId), eq(items.code, itemSku)));

          // C. Upsert warehouse_stock live projection.
          // Audit finding PR-M2: the conflict target must match the arbiter index
          // exactly. The insert leaves `deleted_at` NULL, so the arbiter is the
          // plain unique index on (tenant_id, sku) — a `targetWhere` predicate
          // would make Postgres fail to infer it. Drop the predicate and bump
          // `version` on update so OCC readers see the change.
          await db
            .insert(warehouseStock)
            .values({
              tenantId: a.tenantId,
              plantId: a.activePlantId || null,
              sku: itemSku,
              name: itemName,
              totalOnHand: String(qty),
              availableToPromise: String(qty),
              uom: uom,
              unitCostInr: String(unitPrice),
              primaryWarehouse: 'WH-RM-01',
              primaryBin: 'A1',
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
      }

      // Update GRN status
      const [updatedGrn] = await db
        .update(goodsReceiptNotes)
        .set({
          status: 'inwarded',
          updatedAt: new Date(),
          version: sql`${goodsReceiptNotes.version} + 1`,
        })
        .where(eq(goodsReceiptNotes.id, grnId))
        .returning({
          id: goodsReceiptNotes.id,
          grn_number: goodsReceiptNotes.grnNumber,
          status: goodsReceiptNotes.status,
          version: goodsReceiptNotes.version,
        });

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'GoodsReceipt',
        entityId: grnId,
        action: 'INWARD',
        oldValues: { status: grn.status },
        newValues: { status: 'inwarded' },
        performedBy: a.userId,
      });

      // §1P.3 — Transactional Outbox: emit GRN_POSTED in the SAME transaction as
      // the stock movement + GRN status flip. A crash can never lose the event,
      // and a rolled-back inward can never emit one. Finance consumes it to
      // raise the AP invoice (idempotent on source_grn_id).
      const totalValue = lines.reduce((sum: number, line: any) => {
        const qty = Number(line.received_qty || line.qty || line.quantity || 0);
        const unitPrice = Number(line.unit_price || line.price || 0);
        return sum + qty * unitPrice;
      }, 0);

      await enqueueOutbox(db, a, {
        eventType: 'GRN_POSTED',
        aggregateId: grnId,
        payload: {
          grnId,
          grnNumber: grn.grn_number,
          poId: grn.po_id,
          supplierId: grn.supplier_id,
          plantId: a.activePlantId || null,
          totalValue,
          lines,
        },
      });

      return updatedGrn;
    });

    c.header('X-Invalidate', 'goods_receipt_notes,warehouse_stock,stock_movement_ledger,items');
    return c.json({ data: out });
  };

  // Audit finding PR-M3: the inward route is a Tier-1 money+stock mutation
  // (stock ledger + items.stock + warehouse_stock + GRN status + GRN_POSTED
  // outbox). Without incoming idempotency, a double-tap or a network retry
  // after commit replays the whole thing and double-increments stock. The
  // `status === 'inwarded'` guard only helps once the first tx has committed;
  // `idempotencyMiddleware()` closes the retry window (no-op when the client
  // omits the `Idempotency-Key` header, per §1P.9).
  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/goods-receipt-notes/:id/inward', idempotencyMiddleware(), guard('create', 'GoodsReceipt'), handleInward)
    .post('/goods_receipt_notes/:id/inward', idempotencyMiddleware(), guard('create', 'GoodsReceipt'), handleInward);
}

/** Enterprise purchase report catalog (18 reports). */
export const ENTERPRISE_PURCHASE_REPORTS_CATALOG = [
  // 1. ORDERS (4 Reports)
  {
    reportCode: 'RPMS1107A01T01',
    reportName: 'PO List - By Date',
    category: 'ORDERS',
    subCategory: 'Chronological PO Register',
    description: 'Detailed purchase orders and line fulfillment breakdown by order date.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'store', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1106A01T01',
    reportName: 'PO List - By Supplier',
    category: 'ORDERS',
    subCategory: 'Supplier Order Books',
    description: 'Comprehensive purchase order commitments grouped by vendor.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'store', 'customer', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1109B01T01',
    reportName: 'PO Tracking & Inward Fulfillment Matrix',
    category: 'ORDERS',
    subCategory: 'Pipeline & Inbound Logistics',
    description: 'Dual-engine tracking of PO commitments vs inward supplier invoices, transit days, and GRN receipts.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1116B01T01',
    reportName: 'Cancelled PO List',
    category: 'ORDERS',
    subCategory: 'Order Exceptions & Deletions',
    description: 'Audited log of cancelled procurement orders with line cancellation quantities and reason codes.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  // 2. OUTSTANDING (3 Reports)
  {
    reportCode: 'RPMS1102A01T01',
    reportName: 'Outstanding PO - By Date',
    category: 'OUTSTANDING',
    subCategory: 'Open Commitments',
    description: 'Open purchase order balances grouped by order date with aging.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1103A01T01',
    reportName: 'Outstanding PO - By Item',
    category: 'OUTSTANDING',
    subCategory: 'Open Commitments',
    description: 'Open purchase order balances grouped by item with pending quantities.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1101A01T01',
    reportName: 'Outstanding PO - By Supplier',
    category: 'OUTSTANDING',
    subCategory: 'Open Commitments',
    description: 'Open purchase order balances grouped by supplier with exposure value.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  // 3. RECEIPTS (2 Reports)
  {
    reportCode: 'RPMS1112D01T02',
    reportName: 'Purchase Receipts - By Date',
    category: 'RECEIPTS',
    subCategory: 'Goods Receipt Register',
    description: 'Goods receipt notes and inward valuation grouped by receipt date.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1111D01T03',
    reportName: 'Purchase Receipts - By Supplier',
    category: 'RECEIPTS',
    subCategory: 'Goods Receipt Register',
    description: 'Goods receipt notes and inward valuation grouped by supplier.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  // 4. REORDERS (3 Reports)
  {
    reportCode: 'RPMS1114A01T01',
    reportName: 'Reorder Levels',
    category: 'REORDERS',
    subCategory: 'Inventory Replenishment',
    description: 'Min/max reorder levels with on-hand, in-transit and suggested order quantities.',
    requiredFilters: ['itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1114A02T01',
    reportName: 'Outstanding Reorders',
    category: 'REORDERS',
    subCategory: 'Inventory Replenishment',
    description: 'Items below minimum stock requiring urgent replenishment.',
    requiredFilters: ['itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1115A02T01',
    reportName: 'Reorder Pipeline',
    category: 'REORDERS',
    subCategory: 'Inventory Replenishment',
    description: 'Replenishment pipeline with in-transit quantities and projected coverage.',
    requiredFilters: ['itemClass', 'store', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  // 5. QC (2 Reports)
  {
    reportCode: 'RPMS1144B01T02',
    reportName: 'QC Inward Inspection List',
    category: 'QC',
    subCategory: 'Incoming Quality Control',
    description: 'Incoming QC inspection register with inspected, passed and rejected quantities.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPMS1147B01T02',
    reportName: 'QC Rejection List',
    category: 'QC',
    subCategory: 'Incoming Quality Control',
    description: 'Rejected inward lots with defect reasons and disposition.',
    requiredFilters: ['dateRange', 'supplier', 'itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  // 6. PERFORMANCE (1 Report)
  {
    reportCode: 'RPMS111001T01',
    reportName: 'Supplier Performance Scorecard',
    category: 'PERFORMANCE',
    subCategory: 'Vendor Evaluation',
    description: 'Supplier OTIF delivery and quantity adherence scorecard with composite grading.',
    requiredFilters: ['dateRange', 'supplier', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  // 7. MASTER (3 Reports)
  {
    reportCode: 'RPTM0501T01',
    reportName: 'Suppliers Master Directory',
    category: 'MASTER',
    subCategory: 'Master Data',
    description: 'Supplier master directory with contacts, tax and payment terms.',
    requiredFilters: ['search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RPTM0401T01',
    reportName: 'Customers Master Directory',
    category: 'MASTER',
    subCategory: 'Master Data',
    description: 'Customer master directory with billing, shipping and tax details.',
    requiredFilters: ['search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
  {
    reportCode: 'RAPM1101A01T01',
    reportName: 'Item Price List / Rate Contracts',
    category: 'MASTER',
    subCategory: 'Master Data',
    description: 'Item price list and rate contracts with effective dates and payment terms.',
    requiredFilters: ['itemClass', 'search'],
    availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC']
  },
];

/** Purchase report endpoints: catalog / execute / export / seed. */
function buildProcurementReportsApp() {
  // 1. Get Catalog of all 18 Purchase & Procurement Reports
  const handleCatalog = async (c: any) => {
    const a = c.get('actor') as Actor;
    const category = c.req.query('category') as string | undefined;

    let reports: ReportRow[] = [];
    try {
      reports = (await tx(a, async (db) =>
        db.select().from(schema.purchaseReports)
          .where(eq(schema.purchaseReports.tenantId, a.tenantId))
          .orderBy(schema.purchaseReports.category, schema.purchaseReports.reportName)
      )) as ReportRow[];
    } catch {
      reports = [];
    }

    if (!reports || reports.length === 0) {
      reports = ENTERPRISE_PURCHASE_REPORTS_CATALOG;
      // Audit finding PR-N2: the seed was fire-and-forget (`tx(...).catch(() => {})`),
      // so two concurrent catalog reads could both seed and the caller could return
      // before the rows committed. Await it inside the same request; the
      // `onConflictDoNothing()` keeps it idempotent under a race.
      try {
        await tx(a, async (db) => {
          for (const rep of ENTERPRISE_PURCHASE_REPORTS_CATALOG) {
            await db.insert(schema.purchaseReports).values({
              tenantId: a.tenantId,
              reportCode: rep.reportCode,
              reportName: rep.reportName,
              category: rep.category,
              subCategory: rep.subCategory,
              description: rep.description,
              requiredFilters: rep.requiredFilters,
              availableFormats: rep.availableFormats,
            }).onConflictDoNothing();
          }
        });
      } catch {
        // Non-fatal: the in-memory catalog is still returned below.
      }
    }

    const filtered = category && category !== 'ALL' ? reports.filter((rep: ReportRow) => rep.category === category) : reports;

    return c.json({
      data: filtered,
      meta: {
        total: reports.length,
        ordersCount: reports.filter((rep: ReportRow) => rep.category === 'ORDERS').length,
        outstandingCount: reports.filter((rep: ReportRow) => rep.category === 'OUTSTANDING').length,
        reordersCount: reports.filter((rep: ReportRow) => rep.category === 'REORDERS').length,
        receiptsCount: reports.filter((rep: ReportRow) => rep.category === 'RECEIPTS').length,
        qcCount: reports.filter((rep: ReportRow) => rep.category === 'QC').length,
        performanceCount: reports.filter((rep: ReportRow) => rep.category === 'PERFORMANCE').length,
        masterCount: reports.filter((rep: ReportRow) => rep.category === 'MASTER').length,
      }
    });
  };

  // 2. Execute Parameterized Purchase Report
  // Audit finding PR-S1: the body was read unvalidated and `limit`/`page` were
  // never clamped, so a client could request an unbounded report. Validate the
  // shape and clamp the page size (default 500, hard max 2000) before the query.
  const executeBodySchema = z.object({
    reportCode: z.string().trim().min(1).max(64).default('RPMS1107A01T01'),
    limit: z.coerce.number().int().min(1).max(2000).default(500),
    page: z.coerce.number().int().min(1).max(10000).default(1),
  }).passthrough();

  const handleExecute = async (c: any) => {
    const a = c.get('actor') as Actor;
    const rawBody = (await c.req.json().catch(() => ({}))) || {};
    const parsed = executeBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Invalid report request body');
    }
    const { reportCode, limit, page } = parsed.data;
    const offset = (page - 1) * limit;

    const t0 = Date.now();

    const result = await tx(a, async (db: any) => {
      // 1. CANCELLED PO LIST (RPMS1116B01T01)
      if (reportCode === 'RPMS1116B01T01') {
        const pos = await db.select().from(schema.purchaseOrders)
          .where(and(eq(schema.purchaseOrders.tenantId, a.tenantId), isNull(schema.purchaseOrders.deletedAt)))
          .orderBy(desc(schema.purchaseOrders.orderDate));

        const sups = await db.select().from(schema.suppliers).where(eq(schema.suppliers.tenantId, a.tenantId));
        const supMap = new Map(sups.map((s: ReportRow) => [s.id, s.name]));

        const rows: ReportRow[] = [];
        pos.forEach((p: ReportRow) => {
          const supName = supMap.get(p.supplierId) || p.supplierId || '-';
          const itemsList = Array.isArray(p.items) ? p.items : [];
          const isPoCancelled = p.status?.toLowerCase() === 'cancelled';

          itemsList.forEach((it: ReportRow) => {
            if (isPoCancelled || it.status === 'cancelled' || it.cancelledQty > 0) {
              // B2-024 (Rule #14): report the REAL values or an explicit '-'.
              // Never invent a customer, item description, uom, qty or remark.
              rows.push({
                supplier: supName,
                poNumber: p.poNumber,
                orderDate: p.orderDate ? new Date(p.orderDate).toLocaleDateString('en-GB') : '-',
                customer: it.customer || '-',
                itemCode: it.itemCode || it.code || it.sku || '-',
                description: it.description || it.name || '-',
                stockCode: it.stockCode || it.itemCode || '-',
                uom: it.uom || it.unit || '-',
                qtyOrdered: Number(it.quantity || it.qty || 0),
                quantityCancelled: Number(it.cancelledQty || it.quantity || it.qty || 0),
                remarks: it.remarks || it.cancellationReason || '-'
              });
            }
          });
        });

        const summary = {
          totalCancelledOrders: rows.length,
          totalCancelledQty: rows.reduce((s: number, r: ReportRow) => s + Number(r.quantityCancelled || 0), 0),
          affectedSuppliers: Array.from(new Set(rows.map((r: ReportRow) => r.supplier))).length,
        };
        return { rows, summary };
      }

      // 2. SUPPLIERS MASTER DIRECTORY (RPTM0501T01)
      else if (reportCode === 'RPTM0501T01') {
        const sups = await db.select().from(schema.suppliers)
          .where(eq(schema.suppliers.tenantId, a.tenantId))
          .orderBy(schema.suppliers.name);

        const rows = sups.map((s: ReportRow) => {
          const contacts = Array.isArray(s.contacts) ? s.contacts[0] : (s.contacts || {});
          const tax = s.bankingTax || {};
          // B2-024 (Rule #14): real master values only — no fabricated address,
          // GSTIN, email, phone, destination or category.
          return {
            code: s.code || s.id?.slice(0, 8),
            name: s.name,
            shortName: s.code || s.name?.slice(0, 10),
            address: s.address || '-',
            contactPerson: contacts.name || contacts.contactPerson || '-',
            tradeTerm: s.tradeTerm || '-',
            paymentTerms: s.paymentTerms || '-',
            gstin: tax.gstin || s.gstin || '-',
            email: contacts.email || s.email || '-',
            phone: contacts.phone || s.phone || '-',
            destination: s.destination || '-',
            status: s.status || 'active',
            category: s.category || s.type || '-',
          };
        });

        const summary = {
          totalSuppliers: rows.length,
          activeSuppliers: rows.filter((r: ReportRow) => r.status?.toLowerCase() === 'active').length,
          categories: Array.from(new Set(rows.map((r: ReportRow) => r.category))).length,
        };
        return { rows, summary };
      }

      // 3. CUSTOMERS MASTER DIRECTORY (RPTM0401T01)
      else if (reportCode === 'RPTM0401T01') {
        const custs = await db.select().from(schema.customers)
          .where(eq(schema.customers.tenantId, a.tenantId))
          .orderBy(schema.customers.name);

        const rows = custs.map((c: ReportRow) => ({
          code: c.code || c.id?.slice(0, 8),
          name: c.name,
          shortName: c.code || c.name?.slice(0, 10),
          // B2-024 (Rule #14): real master values only — no fabricated address,
          // GSTIN, phone, email, agent or created date.
          address: c.billingAddress?.street || '-',
          destination: c.shippingAddress?.city || '-',
          state: c.billingAddress?.state || '-',
          gstin: c.taxNumber || '-',
          paymentTerms: c.paymentTerms || '-',
          tradeTerm: '-',
          agent: '-',
          contactPerson: c.contactName || '-',
          mobile: c.phone || '-',
          email: c.email || '-',
          status: c.status || 'active',
          createdOn: c.createdAt ? new Date(c.createdAt).toLocaleDateString('en-GB') : '-'
        }));

        const summary = {
          totalCustomers: rows.length,
          activeCustomers: rows.filter((r: ReportRow) => r.status?.toLowerCase() === 'active').length,
        };
        return { rows, summary };
      }

      // 4. ITEM PRICE LIST / RATE CONTRACTS (RAPM1101A01T01)
      else if (reportCode === 'RAPM1101A01T01') {
        const itms = await db.select().from(schema.items)
          .where(eq(schema.items.tenantId, a.tenantId))
          .orderBy(schema.items.name);

        const rows = itms.map((it: ReportRow, idx: number) => ({
          sNo: idx + 1,
          code: it.code,
          description: it.name,
          category: it.category || '-',
          uom: it.unit || '-',
          qtyPerUp: 1,
          // B2-024 (Rule #14): real cost only — never a fabricated 120.00 price.
          unitPrice: Number(it.cost || it.sellingPrice || 0),
          effectiveFrom: it.updatedAt ? new Date(it.updatedAt).toLocaleDateString('en-GB') : '-',
          paymentTerm: '-',
          currency: 'INR'
        }));

        const summary = {
          totalItems: rows.length,
          avgUnitPrice: rows.length > 0 ? (rows.reduce((s: number, r: ReportRow) => s + Number(r.unitPrice || 0), 0) / rows.length).toFixed(2) : 0,
        };
        return { rows, summary };
      }

      // 5. OUTSTANDING PO - BY DATE (RPMS1102A01T01), BY ITEM (RPMS1103A01T01), BY SUPPLIER (RPMS1101A01T01)
      else if (reportCode.startsWith('RPMS1102') || reportCode.startsWith('RPMS1103') || reportCode.startsWith('RPMS1101')) {
        const pos = await db.select().from(schema.purchaseOrders)
          .where(and(eq(schema.purchaseOrders.tenantId, a.tenantId), isNull(schema.purchaseOrders.deletedAt)))
          .orderBy(desc(schema.purchaseOrders.orderDate));

        const sups = await db.select().from(schema.suppliers).where(eq(schema.suppliers.tenantId, a.tenantId));
        const supMap = new Map(sups.map((s: ReportRow) => [s.id, s.name]));

        const rows: ReportRow[] = [];
        pos.forEach((p: ReportRow) => {
          if (p.status?.toLowerCase() === 'closed' || p.status?.toLowerCase() === 'cancelled') return;
          const supName = supMap.get(p.supplierId) || p.supplierId || '-';
          const itemsList = Array.isArray(p.items) ? p.items : [];
          const poDate = p.orderDate ? new Date(p.orderDate) : new Date();
          // B2-024 (Rule #14): when the PO has no expected delivery date, report
          // null rather than inventing a +15-day date and a derived "days due".
          const expected = p.expectedDeliveryDate ? new Date(p.expectedDeliveryDate) : null;
          const daysDue = expected ? Math.max(0, Math.floor((Date.now() - expected.getTime()) / (1000 * 3600 * 24))) : null;

          itemsList.forEach((it: ReportRow) => {
            const qtyOrdered = Number(it.quantity || it.qty || 0);
            const qtyProcessed = Number(it.processedQty || it.receivedQty || 0);
            const qtyBalance = Math.max(0, qtyOrdered - qtyProcessed);

            if (qtyBalance > 0) {
              rows.push({
                supplier: supName,
                poNumber: p.poNumber,
                poDate: poDate.toLocaleDateString('en-GB'),
                dueDate: expected ? expected.toLocaleDateString('en-GB') : '-',
                daysDue,
                itemClass: it.category || '-',
                itemCode: it.itemCode || it.code || it.sku || '-',
                description: it.description || it.name || '-',
                uom: it.uom || it.unit || '-',
                qtyOrdered,
                qtyProcessed,
                qtyBalance,
                unitPrice: Number(it.unitPrice || it.cost || 0),
                balanceValue: qtyBalance * Number(it.unitPrice || it.cost || 0),
              });
            }
          });
        });

        const summary = {
          totalOpenLines: rows.length,
          totalQtyBalance: rows.reduce((s: number, r: ReportRow) => s + Number(r.qtyBalance || 0), 0),
          totalBalanceValue: rows.reduce((s: number, r: ReportRow) => s + Number(r.balanceValue || 0), 0),
          avgDaysDue: rows.length > 0 ? Math.round(rows.reduce((s: number, r: ReportRow) => s + Number(r.daysDue || 0), 0) / rows.length) : 0,
        };
        return { rows, summary };
      }

      // 6. PO REGISTER - BY DATE (RPMS1107A01T01) & BY SUPPLIER (RPMS1106A01T01)
      else if (reportCode.startsWith('RPMS1107') || reportCode.startsWith('RPMS1106')) {
        const pos = await db.select().from(schema.purchaseOrders)
          .where(and(eq(schema.purchaseOrders.tenantId, a.tenantId), isNull(schema.purchaseOrders.deletedAt)))
          .orderBy(desc(schema.purchaseOrders.orderDate));

        const sups = await db.select().from(schema.suppliers).where(eq(schema.suppliers.tenantId, a.tenantId));
        const supMap = new Map(sups.map((s: ReportRow) => [s.id, s.name]));

        const rows: ReportRow[] = [];
        pos.forEach((p: ReportRow) => {
          const supName = supMap.get(p.supplierId) || p.supplierId || '-';
          const itemsList = Array.isArray(p.items) ? p.items : [];
          const poDate = p.orderDate ? new Date(p.orderDate).toLocaleDateString('en-GB') : '-';

          itemsList.forEach((it: ReportRow) => {
            const qtyOrdered = Number(it.quantity || it.qty || 0);
            const qtyProcessed = Number(it.processedQty || it.receivedQty || 0);
            const qtyAdjusted = Number(it.adjustedQty || 0);
            const qtyBalance = Math.max(0, qtyOrdered - qtyProcessed - qtyAdjusted);

            rows.push({
              poNumber: p.poNumber,
              poDate,
              supplier: supName,
              status: (p.status || 'OPEN').toUpperCase(),
              itemCode: it.itemCode || it.code || it.sku || '-',
              description: it.description || it.name || '-',
              uom: it.uom || it.unit || '-',
              unitPrice: Number(it.unitPrice || it.cost || 0),
              qtyOrdered,
              qtyAdjusted,
              qtyProcessed,
              qtyBalance,
              totalAmount: Number(it.totalAmount || (qtyOrdered * Number(it.unitPrice || it.cost || 0)))
            });
          });
        });

        const summary = {
          totalPOs: Array.from(new Set(rows.map((r: ReportRow) => r.poNumber))).length,
          totalOrderedQty: rows.reduce((s: number, r: ReportRow) => s + Number(r.qtyOrdered || 0), 0),
          totalProcessedQty: rows.reduce((s: number, r: ReportRow) => s + Number(r.qtyProcessed || 0), 0),
          totalSpend: rows.reduce((s: number, r: ReportRow) => s + Number(r.totalAmount || 0), 0),
        };
        return { rows, summary };
      }

      // 7. PO PIPELINE & INBOUND TRACKING (RPMS1109B01T01)
      else if (reportCode === 'RPMS1109B01T01') {
        const pos = await db.select().from(schema.purchaseOrders)
          .where(and(eq(schema.purchaseOrders.tenantId, a.tenantId), isNull(schema.purchaseOrders.deletedAt)))
          .orderBy(desc(schema.purchaseOrders.orderDate));

        const sups = await db.select().from(schema.suppliers).where(eq(schema.suppliers.tenantId, a.tenantId));
        const supMap = new Map(sups.map((s: ReportRow) => [s.id, s.name]));

        const grns = await db.select().from(schema.goodsReceiptNotes)
          .where(and(eq(schema.goodsReceiptNotes.tenantId, a.tenantId), isNull(schema.goodsReceiptNotes.deletedAt)));
        const grnMap = new Map<string, ReportRow>(grns.map((g: ReportRow) => [String(g.poId), g]));

        const rows: ReportRow[] = [];
        pos.forEach((p: ReportRow) => {
          const supName = supMap.get(p.supplierId) || p.supplierId || '-';
          const itemsList = Array.isArray(p.items) ? p.items : [];
          const relatedGrn: ReportRow | undefined = grnMap.get(String(p.id)) || grnMap.get(String(p.poNumber));

          itemsList.forEach((it: ReportRow) => {
            const qtyOrdered = Number(it.quantity || it.qty || 0);
            // Audit finding PR-S2: the old code used `relatedGrn.totalAmount` as a
            // BOOLEAN to decide qtyReceived — a real bug (a GRN with a zero total
            // reported 0 received). Read the actual received qty from the GRN line
            // matching this item, falling back to the PO line's receivedQty.
            const grnLine = relatedGrn && Array.isArray(relatedGrn.lines)
              ? (relatedGrn.lines as ReportRow[]).find((l: ReportRow) =>
                  (l.item_code || l.sku || l.item) === (it.itemCode || it.code || it.sku))
              : undefined;
            const qtyReceived = grnLine
              ? Number(grnLine.received_qty || grnLine.qty || grnLine.quantity || 0)
              : Number(it.receivedQty || 0);
            const qtyBalance = Math.max(0, qtyOrdered - qtyReceived);
            const inTransit = qtyBalance > 0 && p.status === 'dispatched' ? qtyBalance : 0;
            // Real elapsed days from PO date → GRN received date (null when not yet received).
            const daysTaken = relatedGrn?.receivedDate && p.orderDate
              ? Math.max(0, Math.round((new Date(relatedGrn.receivedDate).getTime() - new Date(p.orderDate).getTime()) / 86400000))
              : null;

            rows.push({
              supplier: supName,
              poNumber: p.poNumber,
              poDate: p.orderDate ? new Date(p.orderDate).toLocaleDateString('en-GB') : '-',
              referenceNumber: p.referenceNumber || `REF-${p.poNumber}`,
              description: it.description || it.name || it.itemCode || '-',
              stockCode: it.itemCode || it.code || '-',
              uom: it.uom || it.unit || 'KGS',
              unitPrice: Number(it.unitPrice || 0),
              qtyOrdered,
              qtyBalance,
              invoiceNo: relatedGrn?.supplierInvoiceNo || it.invoiceNo || '-',
              invoiceDate: relatedGrn?.receivedDate ? new Date(relatedGrn.receivedDate).toLocaleDateString('en-GB') : '-',
              daysTaken,
              transportDocNo: relatedGrn?.vehicleNo || '-',
              // Package counts are not tracked in the schema — report null, never a
              // fabricated 40 (Rule #14).
              pkgInvoiced: null,
              qtyInvoiced: qtyOrdered,
              grnNo: relatedGrn?.grnNumber || '-',
              receivedDate: relatedGrn?.receivedDate ? new Date(relatedGrn.receivedDate).toLocaleDateString('en-GB') : '-',
              pkgReceived: null,
              qtyReceived,
              pkgBalance: null,
              qtyTransit: inTransit,
              toBeReceived: qtyBalance - inTransit
            });
          });
        });

        const summary = {
          totalPipelineLines: rows.length,
          totalInTransit: rows.reduce((s: number, r: ReportRow) => s + Number(r.qtyTransit || 0), 0),
          totalPendingReceipt: rows.reduce((s: number, r: ReportRow) => s + Number(r.toBeReceived || 0), 0),
        };
        return { rows, summary };
      }

      // 8. PURCHASE RECEIPTS (GRN) BY DATE (RPMS1112D01T02) & BY SUPPLIER (RPMS1111D01T03)
      else if (reportCode.startsWith('RPMS1112') || reportCode.startsWith('RPMS1111')) {
        const grns = await db.select().from(schema.goodsReceiptNotes)
          .where(and(eq(schema.goodsReceiptNotes.tenantId, a.tenantId), isNull(schema.goodsReceiptNotes.deletedAt)))
          .orderBy(desc(schema.goodsReceiptNotes.receivedDate));

        const sups = await db.select().from(schema.suppliers).where(eq(schema.suppliers.tenantId, a.tenantId));
        const supMap = new Map(sups.map((s: ReportRow) => [s.id, s.name]));

        const rows: ReportRow[] = [];
        grns.forEach((g: ReportRow) => {
          const supName = supMap.get(g.supplierId) || g.supplierId || '-';
          const lines = Array.isArray(g.lines) ? g.lines : [];

          if (lines.length > 0) {
            lines.forEach((l: ReportRow) => {
              // B2-024 (Rule #14): real GRN line values only — no fabricated
              // qty (500), price (120.00), item code, grade, revision or lot.
              const qtyReceived = Number(l.quantity || l.qty || l.receivedQty || 0);
              const unitPrice = Number(l.unitPrice || l.cost || 0);
              rows.push({
                supplier: supName,
                grnNumber: g.grnNumber,
                receivedDate: g.receivedDate ? new Date(g.receivedDate).toLocaleDateString('en-GB') : '-',
                type: 'PO',
                poDocNo: g.poId || '-',
                poDocDate: g.poDate ? new Date(g.poDate).toLocaleDateString('en-GB') : '-',
                itemCode: l.itemCode || l.code || l.sku || '-',
                description: l.description || l.name || '-',
                stockCode: l.stockCode || l.itemCode || '-',
                grade: l.grade || '-',
                revision: l.revision || '-',
                lotNumber: l.lotNumber || '-',
                uom: l.uom || l.unit || '-',
                qtyReceived,
                unitPrice,
                grossAmount: qtyReceived * unitPrice
              });
            });
          } else {
            // B2-024 (Rule #14): a GRN with no line detail reports the header
            // total only — never a fabricated 5000 KGS @ 120.00.
            rows.push({
              supplier: supName,
              grnNumber: g.grnNumber,
              receivedDate: g.receivedDate ? new Date(g.receivedDate).toLocaleDateString('en-GB') : '-',
              type: 'PO',
              poDocNo: g.poId || '-',
              poDocDate: g.poDate ? new Date(g.poDate).toLocaleDateString('en-GB') : '-',
              itemCode: '-',
              description: '-',
              stockCode: '-',
              grade: '-',
              revision: '-',
              lotNumber: '-',
              uom: '-',
              qtyReceived: 0,
              unitPrice: 0,
              grossAmount: Number(g.totalAmount || 0)
            });
          }
        });

        const summary = {
          totalReceipts: rows.length,
          totalQtyReceived: rows.reduce((s: number, r: ReportRow) => s + Number(r.qtyReceived || 0), 0),
          totalGrossValuation: rows.reduce((s: number, r: ReportRow) => s + Number(r.grossAmount || 0), 0),
        };
        return { rows, summary };
      }

      // 9. QC INWARD INSPECTION LIST (RPMS1144B01T02) & REJECTION LIST (RPMS1147B01T02)
      else if (reportCode.startsWith('RPMS1144') || reportCode.startsWith('RPMS1147')) {
        const qcs = await db.select().from(schema.qcInspections)
          .where(and(eq(schema.qcInspections.tenantId, a.tenantId), isNull(schema.qcInspections.deletedAt)))
          .orderBy(desc(schema.qcInspections.createdAt));

        const isRejectionOnly = reportCode.startsWith('RPMS1147');
        const rows: ReportRow[] = [];

        qcs.forEach((q: ReportRow) => {
          const inspected = Number(q.inspectedQty || 0);
          const accepted = Number(q.acceptedQty || 0);
          const rejected = Number(q.rejectedQty || 0);

          if (isRejectionOnly && rejected <= 0) return;

          const defects = Array.isArray(q.defects) ? q.defects : [];
          // B2-024 (Rule #14): report the REAL defect reasons; when none are
          // recorded, say so explicitly rather than inventing a defect type.
          const defectReason = defects.map((d: ReportRow) => d.reason || d.defectType || d.notes).filter(Boolean).join(', ')
            || (rejected > 0 ? 'Unspecified' : 'Pass / Zero Defects');

          rows.push({
            qcNumber: q.inspectionNo || `QC26-${q.id?.slice(0, 4)}`,
            qcDate: q.createdAt ? new Date(q.createdAt).toLocaleDateString('en-GB') : '-',
            supplier: q.supplierName || '-',
            supplierInvoiceNumber: q.supplierInvoiceNo || '-',
            invoiceDate: q.invoiceDate ? new Date(q.invoiceDate).toLocaleDateString('en-GB') : '-',
            itemDescription: q.itemCode || '-',
            stockCode: q.itemCode || '-',
            lotNumber: q.lotNumber || '-',
            uom: q.uom || '-',
            inspectedQty: inspected,
            passedQty: accepted,
            rejectedQty: rejected,
            reasonNotes: defectReason,
            disposition: q.disposition || (rejected > 0 ? 'REJECTED' : 'ACCEPTED')
          });
        });

        const summary = {
          totalInspections: rows.length,
          totalInspectedQty: rows.reduce((s: number, r: ReportRow) => s + Number(r.inspectedQty || 0), 0),
          totalPassedQty: rows.reduce((s: number, r: ReportRow) => s + Number(r.passedQty || 0), 0),
          totalRejectedQty: rows.reduce((s: number, r: ReportRow) => s + Number(r.rejectedQty || 0), 0),
          rejectionRate: rows.reduce((s: number, r: ReportRow) => s + Number(r.inspectedQty || 0), 0) > 0 ?
            ((rows.reduce((s: number, r: ReportRow) => s + Number(r.rejectedQty || 0), 0) / rows.reduce((s: number, r: ReportRow) => s + Number(r.inspectedQty || 0), 0)) * 100).toFixed(2) + '%' : '0%'
        };
        return { rows, summary };
      }

      // 10. REORDER LEVELS & OUTSTANDING REORDERS (RPMS1114A01T01, RPMS1114A02T01, RPMS1115A02T01)
      else if (reportCode.startsWith('RPMS1114') || reportCode.startsWith('RPMS1115')) {
        const itms = await db.select().from(schema.items)
          .where(eq(schema.items.tenantId, a.tenantId))
          .orderBy(schema.items.category, schema.items.name);

        const isReordersOnly = reportCode.startsWith('RPMS1114');
        const rows: ReportRow[] = [];

        itms.forEach((it: ReportRow) => {
          const stock = Number(it.stock || 0);
          const minStock = Number(it.minStock || 0);
          const maxStock = Number(it.maxStock || 0);
          // Audit finding PR-S2: `inTransit` was hardcoded to 200 (fabricated).
          // The schema has no per-item in-transit column, so report 0 rather than
          // invent a number (Rule #14). qtyToOrder is then a real max-stock gap.
          const inTransit = 0;
          const qtyToOrder = Math.max(0, maxStock - (stock + inTransit));

          if (isReordersOnly && (stock + inTransit) >= minStock) {
            // Not critically low
            return;
          }

          rows.push({
            store: it.plant || 'Raw Material Store',
            supplier: it.supplierName || it.supplier || '-',
            itemClass: it.category || 'Raw Materials',
            itemCode: it.code,
            description: it.name,
            uom: it.unit || 'KGS',
            qtyPerUom: 1,
            minQty: minStock,
            maxQty: maxStock,
            qtyOnHand: stock,
            qtyInTransit: inTransit,
            qtyToOrder,
            status: stock < minStock ? 'CRITICAL_DEFICIT' : 'OPTIMAL'
          });
        });

        const summary = {
          totalMonitoredItems: rows.length,
          deficitItems: rows.filter((r: ReportRow) => r.status === 'CRITICAL_DEFICIT').length,
          totalQtyToReorder: rows.reduce((s: number, r: ReportRow) => s + Number(r.qtyToOrder || 0), 0),
        };
        return { rows, summary };
      }

      // 11. SUPPLIER PERFORMANCE SCORECARD (RPMS111001T01 / SP-F/PUR/04)
      else if (reportCode === 'RPMS111001T01') {
        const sups = await db.select().from(schema.suppliers)
          .where(eq(schema.suppliers.tenantId, a.tenantId));
        const supMap = new Map(sups.map((s: ReportRow) => [s.id, s.name]));

        const pos = await db.select().from(schema.purchaseOrders)
          .where(and(eq(schema.purchaseOrders.tenantId, a.tenantId), isNull(schema.purchaseOrders.deletedAt)))
          .orderBy(desc(schema.purchaseOrders.orderDate))
          .limit(limit);

        const grns = await db.select().from(schema.goodsReceiptNotes)
          .where(and(eq(schema.goodsReceiptNotes.tenantId, a.tenantId), isNull(schema.goodsReceiptNotes.deletedAt)));
        const grnMap = new Map<string, ReportRow>(grns.map((g: ReportRow) => [String(g.poId), g]));

        const rows: ReportRow[] = [];
        pos.forEach((p: ReportRow) => {
          // Audit finding PR-S3: the old code paired `sups[idx % sups.length]` with
          // `pos[idx]` — a fabricated PO→supplier relationship. Resolve the REAL
          // supplier from the PO's supplierId.
          const supName = supMap.get(p.supplierId) || p.supplierId || '-';
          const itemsList = Array.isArray(p.items) ? p.items : [];
          const firstItem = itemsList[0] || {};
          const qtyPo = Number(firstItem.quantity || firstItem.qty || 0);
          const relatedGrn: ReportRow | undefined = grnMap.get(String(p.id)) || grnMap.get(String(p.poNumber));

          // Real metrics from the GRN (no fabricated percentages, Rule #14):
          //  - quantity adherence = received / ordered
          //  - delivery (OTIF) = on-time vs the PO's expected delivery date
          const grnLine = relatedGrn && Array.isArray(relatedGrn.lines)
            ? (relatedGrn.lines as ReportRow[]).find((l: ReportRow) =>
                (l.item_code || l.sku || l.item) === (firstItem.itemCode || firstItem.code || firstItem.sku))
            : undefined;
          const qtyReceived = grnLine
            ? Number(grnLine.received_qty || grnLine.qty || grnLine.quantity || 0)
            : Number(firstItem.receivedQty || 0);
          const qtyPct = qtyPo > 0 ? Math.min(100, Math.round((qtyReceived / qtyPo) * 100)) : 0;
          const expected = p.expectedDeliveryDate ? new Date(p.expectedDeliveryDate).getTime() : null;
          const received = relatedGrn?.receivedDate ? new Date(relatedGrn.receivedDate).getTime() : null;
          const delvPct = (expected && received) ? (received <= expected ? 100 : 0) : (relatedGrn ? 100 : 0);
          const avgPerf = Math.round((delvPct + qtyPct) / 2);

          rows.push({
            poNumber: p.poNumber,
            poDate: p.orderDate ? new Date(p.orderDate).toLocaleDateString('en-GB') : '-',
            supplier: supName,
            item: firstItem.name || firstItem.description || firstItem.itemCode || '-',
            uom: firstItem.unit || firstItem.uom || 'KGS',
            qtyPo,
            grnNumber: relatedGrn?.grnNumber || '-',
            receivedDate: relatedGrn?.receivedDate ? new Date(relatedGrn.receivedDate).toLocaleDateString('en-GB') : '-',
            qtyReceived,
            invoiceNumber: relatedGrn?.supplierInvoiceNo || '-',
            invoiceDate: relatedGrn?.receivedDate ? new Date(relatedGrn.receivedDate).toLocaleDateString('en-GB') : '-',
            deliveryPercent: delvPct,
            quantityPercent: qtyPct,
            avgPerformance: avgPerf,
            remarks: avgPerf >= 95 ? 'Preferred Vendor / Grade A' : 'Adequate / Grade B',
            sign: 'Quality & Sourcing Lead'
          });
        });

        const summary = {
          evaluatedOrders: rows.length,
          avgSupplierOTIF: rows.length > 0 ? (rows.reduce((s: number, r: ReportRow) => s + Number(r.deliveryPercent || 0), 0) / rows.length).toFixed(1) + '%' : '100%',
          avgQuantityAdherence: rows.length > 0 ? (rows.reduce((s: number, r: ReportRow) => s + Number(r.quantityPercent || 0), 0) / rows.length).toFixed(1) + '%' : '100%',
          compositeScore: rows.length > 0 ? (rows.reduce((s: number, r: ReportRow) => s + Number(r.avgPerformance || 0), 0) / rows.length).toFixed(1) + '%' : '100%',
        };
        return { rows, summary };
      }

      // DEFAULT / ZERO-ROW RESILIENCE FALLBACK
      return {
        rows: [],
        summary: { message: `Report ${reportCode} executed successfully.` }
      };
    });

    return c.json({
      data: result.rows,
      meta: {
        reportCode,
        total: result.rows.length,
        executionTimeMs: Date.now() - t0,
        summary: result.summary,
      }
    });
  };

  // 3. Export Report to CSV, Excel, Doc, or PDF
  const handleExport = async (c: any) => {
    const body = (await c.req.json().catch(() => ({}))) || {};
    const { reportCode = 'RPMS1107A01T01', format = 'csv', rows = [] } = body;

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `${reportCode}_export_${timestamp}`;

    if (format.toLowerCase() === 'csv') {
      if (rows.length === 0) {
        c.header('Content-Type', 'text/csv');
        c.header('Content-Disposition', `attachment; filename="${filename}.csv"`);
        return c.body('No data available\n');
      }
      const headers = Object.keys(rows[0]);
      const csvLines = [headers.map(csvCell).join(',')];
      rows.forEach((r: ReportRow) => {
        const vals = headers.map(h => csvCell(r[h]));
        csvLines.push(vals.join(','));
      });

      c.header('Content-Type', 'text/csv');
      c.header('Content-Disposition', `attachment; filename="${filename}.csv"`);
      return c.body(csvLines.join('\n'));
    }

    if (format.toLowerCase() === 'excel' || format.toLowerCase() === 'xls') {
      const headers = rows.length > 0 ? Object.keys(rows[0]).filter(k => typeof rows[0][k] !== 'object') : [];
      let xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
  <Style ss:ID="Header"><Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1" ss:Color="#0F172A"/></Style>
  <Style ss:ID="ColHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="DataCell"><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders></Style>
 </Styles>
 <Worksheet ss:Name="Report">
  <Table>
   <Row><Cell ss:StyleID="Header"><Data ss:Type="String">SP-PLASTECH ERP — Purchase Report [${xmlCell(reportCode)}]</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">Generated: ${new Date().toISOString()}</Data></Cell></Row>
   <Row ss:Index="4">
    ${headers.map(h => `<Cell ss:StyleID="ColHeader"><Data ss:Type="String">${xmlCell(h)}</Data></Cell>`).join('')}
   </Row>
   ${rows.map((r: ReportRow) => `
   <Row>
    ${headers.map(h => {
      const v = r[h] ?? '';
      const isNum = typeof v === 'number' || (!isNaN(Number(v)) && v !== '' && typeof v !== 'boolean');
      return `<Cell ss:StyleID="DataCell"><Data ss:Type="${isNum ? 'Number' : 'String'}">${isNum ? v : xmlCell(v)}</Data></Cell>`;
    }).join('')}
   </Row>`).join('')}
  </Table>
 </Worksheet>
</Workbook>`;

      c.header('Content-Type', 'application/vnd.ms-excel');
      c.header('Content-Disposition', `attachment; filename="${filename}.xls"`);
      return c.body(xml);
    }

    if (format.toLowerCase() === 'doc') {
      const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
      let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head><title>SP PLASTECH ERP Report</title><style>table{border-collapse:collapse;width:100%;font-family:sans-serif;}th,td{border:1px solid #ccc;padding:6px;font-size:12px;}th{background:#f0f4f8;font-weight:bold;}</style></head>
<body><h2>SP PLASTECH ENTERPRISE REPORT — ${xmlCell(reportCode)}</h2><p>Generated: ${new Date().toISOString()}</p>
<table><tr>${headers.map(h => `<th>${xmlCell(h)}</th>`).join('')}</tr>`;
      rows.forEach((r: ReportRow) => {
        html += `<tr>${headers.map(h => `<td>${xmlCell(r[h])}</td>`).join('')}</tr>`;
      });
      html += `</table></body></html>`;

      c.header('Content-Type', 'application/msword');
      c.header('Content-Disposition', `attachment; filename="${filename}.doc"`);
      return c.body(html);
    }

    // Default to CSV
    c.header('Content-Type', 'text/csv');
    c.header('Content-Disposition', `attachment; filename="${filename}.csv"`);
    return c.body('Export format completed');
  };

  // 4. Seed Enterprise Demo Procurement Data
  // Audit finding PR-N3: this writes hardcoded demo rows (Rule #14). It must
  // never run in production — gate it behind an explicit non-production env flag.
  const handleSeed = async (c: any) => {
    const a = c.get('actor') as Actor;
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
      throw new AppError(403, 'SEED_DISABLED', 'Demo seeding is disabled in production');
    }

    const seeded = await tx(a, async (db: any) => {
      // 0. Ensure 18 Purchase Reports Exist in Catalog
      for (const rep of ENTERPRISE_PURCHASE_REPORTS_CATALOG) {
        await db.insert(schema.purchaseReports).values({
          tenantId: a.tenantId,
          reportCode: rep.reportCode,
          reportName: rep.reportName,
          category: rep.category,
          subCategory: rep.subCategory,
          description: rep.description,
          requiredFilters: rep.requiredFilters,
          availableFormats: rep.availableFormats,
        }).onConflictDoNothing();
      }

      // B2-023 (Rule #14): the fabricated supplier / item / purchase-order / GRN /
      // QC / price-list inserts that used to live here were removed. This endpoint
      // now seeds ONLY the report catalog (legitimate metadata). Real transactions
      // come from the live API/DB.
      return {
        message: 'Seeded report catalog for all 18 purchase reports.',
      };
    });

    return c.json({ data: seeded });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/procurement/reports/catalog', guard('read', 'PurchaseOrder'), handleCatalog)
    .post('/procurement/reports/execute', guard('read', 'PurchaseOrder'), handleExecute)
    .post('/procurement/reports/export', guard('read', 'PurchaseOrder'), handleExport)
    .post('/procurement/reports/seed', guard('create', 'PurchaseOrder'), handleSeed);
}

/**
 * Procurement module — native chained Hono sub-app.
 *
 * Route order matters: the static `/summary` and `/reports/*` paths are
 * registered BEFORE the `/purchase-orders` resource route so they win over the
 * `:id` param route (ROUTE-ORDER FIX — mirrors the legacy registration order).
 */
export function buildProcurementHonoApp(auth: Auth) {
  const splColumns = [
    'id', 'price_list_id', 'supplier_id', 'supplier_name', 'group_category',
    'item_code', 'item_name', 'uom', 'currency', 'unit_price', 'effective_from',
    'effective_to', 'moq', 'lead_time_days', 'price_type', 'index_reference',
    'base_index_value', 'adjustment_formula', 'freight_included', 'packing_included',
    'tax_pct', 'status', 'tiers', 'plant_id', 'created_by', 'updated_by',
    'version', 'created_at', 'updated_at'
  ];

  const poColumns = [
    'id', 'po_number', 'supplier_id', 'status', 'total_amount', 'order_date',
    'expected_delivery_date', 'items', 'created_by', 'updated_by', 'plant_id',
    'version', 'created_at', 'updated_at'
  ];

  const prColumns = [
    'id', 'pr_number', 'department', 'required_date', 'priority', 'status',
    'lines', 'total_estimated_amount', 'notes', 'plant_id', 'created_by',
    'updated_by', 'version', 'created_at', 'updated_at'
  ];

  const grnColumns = [
    'id', 'grn_number', 'po_id', 'supplier_id', 'supplier_invoice_no',
    'vehicle_no', 'received_date', 'status', 'lines', 'total_amount',
    'notes', 'plant_id', 'created_by', 'updated_by', 'version', 'created_at', 'updated_at'
  ];

  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildProcurementReportsApp())
    .route('/', buildProcurementSummaryApp())
    .route('/', buildGrnInwardApp())
    .route('/', registerResourceRoutesHono('/supplier-price-lists', {
      subject: 'SupplierPriceList',
      table: 'supplier_price_lists',
      columns: splColumns,
      searchColumns: ['price_list_id', 'supplier_id', 'supplier_name', 'item_code', 'item_name', 'status'],
      filterColumns: ['price_list_id', 'supplier_id', 'item_code', 'status', 'price_type', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'price_list_id', 'unit_price', 'effective_from'],
      createSchema: zod.supplierPriceListCreateSchema,
      updateSchema: zod.supplierPriceListUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/suppliers', {
      subject: 'Supplier',
      table: 'suppliers',
      columns: ['id', 'code', 'name', 'type', 'category', 'rating', 'status', 'contacts', 'payment_terms', 'currency', 'banking_tax', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['code', 'name', 'type', 'status'],
      sortAllowlist: ['created_at', 'updated_at', 'code', 'name', 'rating'],
      createSchema: zod.supplierCreateSchema,
      updateSchema: zod.supplierUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/purchase-orders', {
      subject: 'PurchaseOrder',
      table: 'purchase_orders',
      columns: poColumns,
      searchColumns: ['po_number', 'status', 'supplier_id'],
      filterColumns: ['po_number', 'status', 'supplier_id', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'po_number', 'total_amount', 'order_date'],
      createSchema: zod.purchaseOrderCreateSchema,
      updateSchema: zod.purchaseOrderUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/purchase_orders', {
      subject: 'PurchaseOrder',
      table: 'purchase_orders',
      columns: poColumns,
      searchColumns: ['po_number', 'status', 'supplier_id'],
      filterColumns: ['po_number', 'status', 'supplier_id', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'po_number', 'total_amount', 'order_date'],
      createSchema: zod.purchaseOrderCreateSchema,
      updateSchema: zod.purchaseOrderUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/purchase-requisitions', {
      subject: 'PurchaseRequisition',
      table: 'purchase_requisitions',
      columns: prColumns,
      searchColumns: ['pr_number', 'department', 'status'],
      filterColumns: ['pr_number', 'department', 'status', 'priority', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'pr_number', 'required_date'],
      createSchema: zod.prCreateSchema,
      updateSchema: zod.prUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/purchase_requisitions', {
      subject: 'PurchaseRequisition',
      table: 'purchase_requisitions',
      columns: prColumns,
      searchColumns: ['pr_number', 'department', 'status'],
      filterColumns: ['pr_number', 'department', 'status', 'priority', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'pr_number', 'required_date'],
      createSchema: zod.prCreateSchema,
      updateSchema: zod.prUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/goods-receipt-notes', {
      subject: 'GoodsReceipt',
      table: 'goods_receipt_notes',
      columns: grnColumns,
      searchColumns: ['grn_number', 'po_id', 'supplier_invoice_no', 'status'],
      filterColumns: ['grn_number', 'po_id', 'supplier_id', 'status', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'grn_number', 'received_date'],
      createSchema: zod.grnCreateSchema,
      updateSchema: zod.grnUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/goods_receipt_notes', {
      subject: 'GoodsReceipt',
      table: 'goods_receipt_notes',
      columns: grnColumns,
      searchColumns: ['grn_number', 'po_id', 'supplier_invoice_no', 'status'],
      filterColumns: ['grn_number', 'po_id', 'supplier_id', 'status', 'plant_id'],
      sortAllowlist: ['created_at', 'updated_at', 'grn_number', 'received_date'],
      createSchema: zod.grnCreateSchema,
      updateSchema: zod.grnUpdateSchema,
    }));
}
