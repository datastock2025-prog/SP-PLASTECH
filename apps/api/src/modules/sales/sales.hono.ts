/**
 * §1G Rule #16.1 — Sales native chained Hono sub-app.
 *
 * Migrated off the legacy `createRouter` wrappers (`modules/sales/routes.ts` +
 * `modules/sales/reportsRoutes.ts`) onto a native chained Hono sub-app so
 * `hc<AppType>` can infer its route types on the frontend (Rule #16). Same URLs
 * as the legacy `salesRoutes(r)` registration, so the frontend keeps working
 * unchanged.
 *
 * Resource routes (1:1 swap from registerResourceRoutes):
 *   /customers, /crm-accounts, /sales-orders (+ /sales_orders),
 *   /sales-order-lines (+ /sales_order_lines), /delivery-challans (+ /delivery_challans),
 *   /quotations, /rmas, /monthly_plan_orders (+ /monthly-plan-orders)
 *
 * Custom endpoints:
 *   GET  /sales/summary, /sales-orders/summary, /sales_orders/summary (KPI aggregation)
 *   POST /delivery-challans/:id/dispatch, /delivery_challans/:id/dispatch (atomic dispatch)
 *   GET  /sales/reports/catalog, POST /sales/reports/execute,
 *   POST /sales/reports/export, POST /sales/reports/seed
 */
import { Hono } from 'hono';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { csvCell, xmlCell, type ReportRow } from '../../core/csv.js';
import { patchRow, enqueueOutbox } from '../../core/query.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import * as zod from '../../schema/zod.js';
import {
  deliveryChallans,
  stockMovementLedger,
  warehouseStock,
  items,
  salesOrderLines,
  salesOrders,
  customers,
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
 * Sales KPI aggregation (single round-trip). Registered BEFORE the
 * `/sales-orders` resource route so the static `/summary` paths win over the
 * `:id` param route (ROUTE-ORDER FIX — see legacy note).
 */
function buildSalesSummaryApp() {
  // SAL-S1: one shared handler for the 3 aliases (was triplicated verbatim).
  const handleSummary = async (c: any) => {
    const a = c.get('actor');
    const stats = await tx(a, async (db) => {
      const [orderRow] = await db
        .select({
          total_orders: sql<number>`COUNT(*)::int`,
          draft_orders: sql<number>`COUNT(*) FILTER (WHERE ${salesOrders.status} = 'draft')::int`,
          confirmed_orders: sql<number>`COUNT(*) FILTER (WHERE ${salesOrders.status} IN ('confirmed', 'approved', 'open'))::int`,
          in_production_orders: sql<number>`COUNT(*) FILTER (WHERE ${salesOrders.status} IN ('in_production', 'production'))::int`,
          dispatched_orders: sql<number>`COUNT(*) FILTER (WHERE ${salesOrders.status} IN ('dispatched', 'delivered', 'closed'))::int`,
          total_revenue: sql<string>`COALESCE(SUM(${salesOrders.totalAmount}), 0)::numeric`,
        })
        .from(salesOrders)
        .where(and(eq(salesOrders.tenantId, a.tenantId), isNull(salesOrders.deletedAt)));

      const [custRow] = await db
        .select({ total_customers: sql<number>`COUNT(*)::int` })
        .from(customers)
        .where(and(eq(customers.tenantId, a.tenantId), isNull(customers.deletedAt)));

      return {
        totalOrders: orderRow?.total_orders || 0,
        draftOrders: orderRow?.draft_orders || 0,
        confirmedOrders: orderRow?.confirmed_orders || 0,
        inProductionOrders: orderRow?.in_production_orders || 0,
        dispatchedOrders: orderRow?.dispatched_orders || 0,
        totalRevenue: Number(orderRow?.total_revenue || 0),
        totalCustomers: custRow?.total_customers || 0,
      };
    });

    c.header('Cache-Control', NO_STORE);
    return c.json({ data: stats });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/sales/summary', guard('read', 'SalesOrder'), handleSummary)
    .get('/sales-orders/summary', guard('read', 'SalesOrder'), handleSummary)
    .get('/sales_orders/summary', guard('read', 'SalesOrder'), handleSummary);
}

/** Atomic delivery-challan dispatch (stock OUT + decrements + SO line update). */
function buildDispatchApp() {
  const handleDispatch = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');
    const row = await tx(a, async (db) => {
      const challans = await db
        .select()
        .from(deliveryChallans)
        .where(
          and(
            or(eq(deliveryChallans.id, id), eq(deliveryChallans.challanNumber, id)),
            isNull(deliveryChallans.deletedAt)
          )
        )
        .for('update');

      if (!challans.length) throw new AppError(404, 'NOT_FOUND', 'Delivery challan not found');
      const challan = challans[0];
      if (challan.status === 'dispatched') {
        throw new AppError(409, 'ALREADY_DISPATCHED', 'Delivery challan is already dispatched');
      }

      const updatedChallan = await patchRow(db as any, deliveryChallans, a, challan.id, { status: 'dispatched' });

      const lines = Array.isArray(challan.lines) ? (challan.lines as any[]) : [];
      const dateStr = new Date().toISOString().split('T')[0];

      for (const line of lines) {
        const itemCode = line.item_code || line.itemCode || line.sku;
        const qty = Number(line.quantity || line.qty || 0);
        const itemName = line.item_name || line.itemName || line.name || itemCode;
        const uom = line.uom || 'PCS';

        if (!itemCode || qty <= 0) continue;

        // 1. Append OUT movement in stock_movement_ledger
        await db.insert(stockMovementLedger).values({
          tenantId: a.tenantId,
          plantId: challan.plantId || a.activePlantId || null,
          ledgerDate: dateStr,
          docType: 'DELIVERY_CHALLAN',
          docNumber: challan.challanNumber,
          location: 'WH-FG-01',
          sku: itemCode,
          itemName: itemName,
          movementType: 'OUT',
          quantity: String(qty),
          qtyOut: String(qty),
          uom: uom,
          status: 'CLOSED',
          destinationStore: 'Customer Dispatch',
          purposeType: 'SALES_DISPATCH',
          customer: challan.customerId,
          // SAL-N1 (Rule #14): never fabricate an approver name — use the real actor.
          authorizedBy: a.fullName || a.userId,
          createdBy: a.userId,
        });

        // 2. Decrement warehouse_stock — SAL-M2: tenant-scoped (was cross-tenant).
        //    SAL-S2: reject oversell instead of silently clamping to 0.
        const wsRows = await db
          .update(warehouseStock)
          .set({
            totalOnHand: sql`${warehouseStock.totalOnHand} - ${qty}`,
            availableToPromise: sql`${warehouseStock.availableToPromise} - ${qty}`,
            updatedAt: new Date(),
          })
          .where(and(
            eq(warehouseStock.tenantId, a.tenantId),
            eq(warehouseStock.sku, itemCode),
            isNull(warehouseStock.deletedAt),
            sql`${warehouseStock.totalOnHand} >= ${qty}`,
          ))
          .returning({ id: warehouseStock.id });
        if (!wsRows.length) {
          throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient warehouse stock for ${itemCode} (need ${qty})`);
        }

        // 3. Decrement items master stock — SAL-M2: tenant-scoped (was cross-tenant).
        const itemRows = await db
          .update(items)
          .set({ stock: sql`${items.stock} - ${qty}`, updatedAt: new Date() })
          .where(and(
            eq(items.tenantId, a.tenantId),
            eq(items.code, itemCode),
            isNull(items.deletedAt),
            sql`${items.stock} >= ${qty}`,
          ))
          .returning({ id: items.id });
        if (!itemRows.length) {
          throw new AppError(409, 'INSUFFICIENT_STOCK', `Insufficient item stock for ${itemCode} (need ${qty})`);
        }

        // 4. Update sales_order_lines dispatched_qty if so_id exists
        if (challan.soId) {
          await db
            .update(salesOrderLines)
            .set({
              dispatchedQty: sql`${salesOrderLines.dispatchedQty} + ${qty}`,
              updatedAt: new Date(),
              version: sql`${salesOrderLines.version} + 1`,
            })
            .where(
              and(
                eq(salesOrderLines.tenantId, a.tenantId),
                eq(salesOrderLines.soId, challan.soId),
                eq(salesOrderLines.itemCode, itemCode),
                isNull(salesOrderLines.deletedAt)
              )
            );
        }
      }

      // B2-014: resolve the REAL customer name from the master so the AR invoice
      // is never attributed to a placeholder. The consumer rejects the event if
      // customerId is missing, so this lookup is best-effort enrichment only.
      let customerName: string | null = null;
      if (challan.customerId) {
        const [cust] = await db
          .select({ name: customers.name })
          .from(customers)
          .where(and(eq(customers.tenantId, a.tenantId), eq(customers.id, challan.customerId)))
          .limit(1);
        customerName = cust?.name ?? null;
      }

      // §1P.3 — Transactional Outbox: emit the domain event in the SAME tx as the
      // dispatch write, so a crash can never lose it and a rollback can never
      // emit it. The accounting consumer turns this into an AR invoice.
      await enqueueOutbox(db as any, a, {
        eventType: 'DELIVERY_CHALLAN_DISPATCHED',
        aggregateId: challan.id,
        payload: {
          challanId: challan.id,
          challanNumber: challan.challanNumber,
          soId: challan.soId ?? null,
          customerId: challan.customerId ?? null,
          customerName,
          plantId: challan.plantId ?? null,
          totalAmount: challan.totalAmount ?? null,
          lines: lines.map((l: any) => ({
            itemCode: l.item_code || l.itemCode || l.sku,
            quantity: Number(l.quantity || l.qty || 0),
            unitPrice: Number(l.unit_price || l.unitPrice || 0),
            uom: l.uom || 'PCS',
          })),
        },
      });

      return updatedChallan;
    });

    return c.json({ data: row });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    // SAL-M1: Tier-1 mutation — idempotencyMiddleware() makes a retried dispatch
    // replay the cached response instead of double-decrementing stock + double-emitting.
    .post('/delivery-challans/:id/dispatch', idempotencyMiddleware(), guard('update', 'SalesOrder'), handleDispatch)
    .post('/delivery_challans/:id/dispatch', idempotencyMiddleware(), guard('update', 'SalesOrder'), handleDispatch);
}

/** 27 Sales & Dispatch Reports — catalog / execute / export / seed. */
function buildSalesReportsApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // 1. Get Catalog of all 27 Sales & Dispatch Reports
    .get('/sales/reports/catalog', guard('read', 'SalesOrder'), async (c) => {
      const a = c.get('actor');
      const category = c.req.query('category');
      const reports = (await tx(a, async (db) =>
        db
          .select()
          .from(schema.salesReports)
          .where(eq(schema.salesReports.tenantId, a.tenantId))
          .orderBy(schema.salesReports.category, schema.salesReports.reportName)
      )) as ReportRow[];

      const filtered = category ? reports.filter((r: ReportRow) => r.category === category) : reports;

      return c.json({
        data: filtered,
        meta: {
          total: reports.length,
          ordersCount: reports.filter((r: ReportRow) => r.category === 'ORDERS' || r.category === 'SCHEDULES').length,
          despatchCount: reports.filter((r: ReportRow) => r.category === 'DESPATCH' || r.category === 'ANALYSIS' || r.category === 'RETURNS').length,
        },
      });
    })
    // 2. Execute Parameterized Sales Report Query
    .post('/sales/reports/execute', guard('read', 'SalesOrder'), async (c) => {
      const a = c.get('actor');
      const body = (await c.req.json().catch(() => ({}))) as any;
      const { reportCode = 'RSDM1101A01T01', limit = 50, page = 1 } = body;
      const t0 = Date.now();

      const result = (await tx(a, async (db) => {
        // 1. DISPATCH / DELIVERY ORDER / CARRIER LISTS
        if (reportCode.startsWith('RSDM1221') || reportCode.startsWith('RSDM1218') || reportCode.startsWith('RSDM1225')) {
          const rows = await db
            .select()
            .from(schema.deliveryChallans)
            .where(eq(schema.deliveryChallans.tenantId, a.tenantId))
            .limit(Number(limit))
            .orderBy(desc(schema.deliveryChallans.dispatchDate));

          const summary = {
            totalDeliveries: rows.length,
            totalQtyDispatched: rows.reduce((acc: number, r: ReportRow) => {
              const lines = (r.lines as ReportRow[]) || [];
              return acc + lines.reduce((lAcc: number, l: ReportRow) => lAcc + Number(l.quantity || l.qty || 0), 0);
            }, 0),
            totalDispatchedValue: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalAmount || 0), 0),
            activeTransporters: Array.from(new Set(rows.map((r: ReportRow) => r.transporter).filter(Boolean))).length,
          };

          return { rows, summary };
        }
        // 2. SALES RETURNS / RMA
        else if (reportCode.startsWith('RSDM1217')) {
          const rows = await db
            .select()
            .from(schema.salesReturns)
            .where(eq(schema.salesReturns.tenantId, a.tenantId))
            .limit(Number(limit))
            .orderBy(desc(schema.salesReturns.returnDate));

          const summary = {
            totalReturns: rows.length,
            totalReturnedQty: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalQty || 0), 0),
            totalReturnValue: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalAmount || 0), 0),
            currency: 'INR (₹)',
          };

          return { rows, summary };
        }
        // 3. ORDERS, SCHEDULES, BACKLOG & GENERAL SALES (Default)
        else {
          const rows = await db
            .select()
            .from(schema.salesOrders)
            .where(eq(schema.salesOrders.tenantId, a.tenantId))
            .limit(Number(limit))
            .orderBy(desc(schema.salesOrders.orderDate));

          // B2-017: adherence is DERIVED from real order statuses, never a
          // hardcoded 96.4. It is the share of orders that reached a dispatched/
          // delivered/closed state — a genuine schedule-adherence proxy.
          const dispatchedStatuses = new Set(['dispatched', 'delivered', 'closed']);
          const dispatchedCount = rows.filter((r: ReportRow) => dispatchedStatuses.has(String(r.status))).length;
          const adherenceRatePct = rows.length > 0 ? Math.round((dispatchedCount / rows.length) * 1000) / 10 : 0;

          const summary = {
            totalOrders: rows.length,
            totalOrderValue: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalAmount || 0), 0),
            totalQtyOrdered: rows.reduce((acc: number, r: ReportRow) => {
              const its = (r.items as ReportRow[]) || [];
              return acc + its.reduce((iAcc: number, i: ReportRow) => iAcc + Number(i.quantity || i.qty || 0), 0);
            }, 0),
            adherenceRatePct,
            currency: 'INR (₹)',
          };

          return { rows, summary };
        }
      })) as { rows: ReportRow[]; summary: ReportRow };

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
    // 3. Multi-Format Export Engine (PDF, Excel, CSV, DOC)
    .post('/sales/reports/export', guard('read', 'SalesOrder'), async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as any;
      const { reportCode = 'RSDM1101A01T01', reportName = 'Sales & Despatch Report', format = 'CSV', rows = [] } = body;

      if (format.toUpperCase() === 'CSV') {
        let csvContent = `Report: ${csvCell(reportName)} (${csvCell(reportCode)})\nGenerated On: ${new Date().toISOString()}\n\n`;
        if (rows.length > 0) {
          const headers = Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object');
          csvContent += headers.map(csvCell).join(',') + '\n';
          rows.forEach((r: ReportRow) => {
            const vals = headers.map((h) => csvCell(r[h]));
            csvContent += vals.join(',') + '\n';
          });
        }
        c.header('Content-Type', 'text/csv');
        c.header('Content-Disposition', `attachment; filename="${reportCode}.csv"`);
        return c.body(csvContent);
      } else if (format.toUpperCase() === 'DOC' || format.toUpperCase() === 'HTML') {
        const docHtml = `
        <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
        <head><title>${xmlCell(reportName)}</title><style>body{font-family:Arial,sans-serif;} table{border-collapse:collapse;width:100%;} th,td{border:1px solid #ccc;padding:6px;font-size:12px;}</style></head>
        <body>
          <h2>SP-PLASTECH ERP — ${xmlCell(reportName)}</h2>
          <p><strong>Code:</strong> ${xmlCell(reportCode)} | <strong>Generated:</strong> ${new Date().toISOString()}</p>
          <table>
            <thead><tr>${rows.length > 0 ? Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object').map((h) => `<th>${xmlCell(h)}</th>`).join('') : ''}</tr></thead>
            <tbody>${rows.map((r: ReportRow) => `<tr>${Object.keys(r).filter((k) => typeof r[k] !== 'object').map((k) => `<td>${xmlCell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </body>
        </html>
      `;
        c.header('Content-Type', 'application/msword');
        c.header('Content-Disposition', `attachment; filename="${reportCode}.doc"`);
        return c.body(docHtml);
      } else if (format.toUpperCase() === 'EXCEL' || format.toUpperCase() === 'XLS') {
        const headers = rows.length > 0 ? Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object') : [];
        const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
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
   <Row><Cell ss:StyleID="Header"><Data ss:Type="String">SP-PLASTECH ERP — ${xmlCell(reportName)} [${xmlCell(reportCode)}]</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">Generated: ${new Date().toISOString()}</Data></Cell></Row>
   <Row ss:Index="4">
    ${headers.map((h) => `<Cell ss:StyleID="ColHeader"><Data ss:Type="String">${xmlCell(h)}</Data></Cell>`).join('')}
   </Row>
   ${rows.map((r: ReportRow) => `
   <Row>
    ${headers.map((h) => {
          const v = r[h] ?? '';
          const isNum = typeof v === 'number' || (!isNaN(Number(v)) && v !== '' && typeof v !== 'boolean');
          return `<Cell ss:StyleID="DataCell"><Data ss:Type="${isNum ? 'Number' : 'String'}">${isNum ? v : xmlCell(v)}</Data></Cell>`;
        }).join('')}
   </Row>`).join('')}
  </Table>
 </Worksheet>
</Workbook>`;
        c.header('Content-Type', 'application/vnd.ms-excel');
        c.header('Content-Disposition', `attachment; filename="${reportCode}.xls"`);
        return c.body(xml);
      }

      return c.json({ data: rows, meta: { reportCode, reportName, format } });
    })
    // 4. Seed Live Dynamic Test Transactions across all 27 sales reports
    .post('/sales/reports/seed', guard('create', 'SalesOrder'), async (c) => {
      const a = c.get('actor');

      // B2-015 (Rule #14): demo seeding writes fabricated transactions into live
      // tables. It is preserved for dev/demo but hard-disabled in production
      // unless explicitly opted in via ALLOW_DEMO_SEED=true.
      if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
        throw new AppError(403, 'SEED_DISABLED', 'Demo seeding is disabled in production');
      }

      await tx(a, async (db) => {
        // 27 Report Catalog Records
        const catalogData = [
          // Category A: Orders & Schedules (12 Reports)
          { code: 'RSDM1106A01T01', name: 'Order List - By Customer', category: 'ORDERS', sub: 'Order Books' },
          { code: 'RSDM1107A01T03', name: 'Order List - By Item', category: 'ORDERS', sub: 'Order Books' },
          { code: 'RSDM1110A03T01', name: 'Order Vs Despatch - By Customer', category: 'ORDERS', sub: 'Fulfillment Adherence' },
          { code: 'RSDM1104B16T02', name: 'Outstanding Orders Summary (By Item Class)', category: 'ORDERS', sub: 'Backlog & Aging' },
          { code: 'RSDM1104A11T01', name: 'Outstanding Orders Summary (By Origin Plant)', category: 'ORDERS', sub: 'Backlog & Aging' },
          { code: 'RSDM1104B11XT01', name: 'Consolidated Outstanding Backlog Summary', category: 'ORDERS', sub: 'Backlog & Aging' },
          { code: 'RSDM1101A01T01', name: 'Outstanding Orders - By Customer Detailed', category: 'ORDERS', sub: 'Backlog & Aging' },
          { code: 'RSDM1131AM01T01', name: 'Outstanding Production Schedules - By Customer', category: 'SCHEDULES', sub: 'JIT Call-Offs' },
          { code: 'RSDM1133A21T03', name: 'Outstanding Schedules - By Item Specification', category: 'SCHEDULES', sub: 'JIT Call-Offs' },
          { code: 'RSDM1136AM01T01', name: 'Production Schedule List - By Customer', category: 'SCHEDULES', sub: 'JIT Call-Offs' },
          { code: 'RSDM1137AM01T01', name: 'Production Schedule List - By Item', category: 'SCHEDULES', sub: 'JIT Call-Offs' },
          { code: 'RSDM1134A02T01', name: 'Schedule Vs Despatch Comparison Matrix', category: 'SCHEDULES', sub: 'Fulfillment Adherence' },
          // Category B: Sales & Statutory Despatches (15 Reports)
          { code: 'RSDM122101T01', name: 'Delivery Order List (DO Register)', category: 'DESPATCH', sub: 'Outward Logistics' },
          { code: 'RSDM121801T01', name: 'Despatch List - By Transport & Carrier', category: 'DESPATCH', sub: 'Outward Logistics' },
          { code: 'RSDM124401T01', name: 'Outstanding Statutory Declarations', category: 'DESPATCH', sub: 'Statutory Compliance' },
          { code: 'RSDM122502T01', name: 'Outstanding Despatch Gate Staging List', category: 'DESPATCH', sub: 'Outward Logistics' },
          { code: 'RSDM1212A03T01', name: 'Sales Report - By Item Class & Sub-Item', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM122701T01', name: 'Sales Trend - 12 Month Trend Breakdown', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM1210B01T01', name: 'Sales Report (Monthly Comparative) - By Customer', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM1210B02T01', name: 'Sales Report (Monthly Comparative) - By Item', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM121001T02', name: 'Sales Report (Monthly Comparative) Consolidated', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM121102T01', name: 'Sales Realization - By Customer Group', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM1212AM02T01', name: 'Sales Register - By Item Granular', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM121101T01', name: 'Master Sales Register & Realization', category: 'ANALYSIS', sub: 'Sales Analytics' },
          { code: 'RSDM1217B03T06', name: 'Customer Sales Returns & RMA Register', category: 'RETURNS', sub: 'Returns & Credit' },
          { code: 'RSDM1217AM01T01', name: 'Sales Return Chronological Inspection Log', category: 'RETURNS', sub: 'Returns & Credit' },
        ];

        for (const cd of catalogData) {
          await db
            .insert(schema.salesReports)
            .values({
              tenantId: a.tenantId,
              reportCode: cd.code,
              reportName: cd.name,
              category: cd.category,
              subCategory: cd.sub,
              description: `Enterprise sales aggregation report for ${cd.name}.`,
              requiredFilters: ['dateFrom', 'dateTo', 'plantId'],
              availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
              isActive: true,
            })
            .onConflictDoNothing();
        }

        // B2-015 (Rule #14): the fabricated delivery-challan and sales-return
        // loops that used to live here were removed. This endpoint now seeds ONLY
        // the report catalog (legitimate metadata). Real transactions come from
        // the live API/DB.
      });

      return c.json({ data: { status: 'OK', message: 'Seeded report catalog for all 27 sales reports.' } });
    });
}

export function buildSalesHonoApp(auth: Auth) {
  const customerColumns = ['id', 'code', 'name', 'customer_type', 'tier', 'gstin', 'pan', 'credit_limit', 'credit_days', 'status', 'contacts', 'shipping_addresses', 'billing_addresses', 'payment_terms', 'incoterms', 'currency', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'];
  const salesOrderColumns = ['id', 'so_number', 'customer_id', 'status', 'total_amount', 'order_date', 'delivery_date', 'items', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'];
  const salesOrderLineConfig = {
    subject: 'SalesOrder' as const,
    table: 'sales_order_lines',
    columns: ['id', 'tenant_id', 'plant_id', 'so_id', 'line_no', 'item_code', 'item_name', 'quantity', 'dispatched_qty', 'unit_price', 'total_price', 'uom', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at'],
    searchColumns: ['so_id', 'item_code', 'item_name'],
    sortAllowlist: ['created_at', 'updated_at', 'line_no', 'quantity'],
    createSchema: zod.salesOrderLineCreateSchema,
    updateSchema: zod.salesOrderLineUpdateSchema,
  };
  const deliveryChallanConfig = {
    subject: 'SalesOrder' as const,
    table: 'delivery_challans',
    columns: ['id', 'tenant_id', 'plant_id', 'challan_number', 'so_id', 'customer_id', 'vehicle_no', 'transporter', 'lr_number', 'dispatch_date', 'status', 'lines', 'total_amount', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at'],
    searchColumns: ['challan_number', 'so_id', 'customer_id', 'vehicle_no', 'transporter', 'lr_number'],
    sortAllowlist: ['created_at', 'updated_at', 'challan_number', 'dispatch_date', 'total_amount'],
    createSchema: zod.deliveryChallanCreateSchema,
    updateSchema: zod.deliveryChallanUpdateSchema,
  };
  const monthlyPlanOrderConfig = {
    subject: 'SalesOrder' as const,
    table: 'monthly_plan_orders',
    columns: ['id', 'plan_number', 'plan_month', 'customer_id', 'customer_name', 'item_code', 'item_name', 'planned_qty', 'confirmed_qty', 'status', 'items', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'],
    searchColumns: ['plan_number', 'customer_name', 'item_code', 'status'],
    sortAllowlist: ['created_at', 'updated_at', 'plan_number', 'plan_month'],
    createSchema: zod.monthlyPlanOrderCreateSchema,
    updateSchema: zod.monthlyPlanOrderUpdateSchema,
  };

  return new Hono()
    .use('*', honoSession(auth))
    // 27 Sales & Dispatch Reports (catalog / execute / export / seed)
    .route('/', buildSalesReportsApp())
    // KPI summary — registered BEFORE the /sales-orders resource route (ROUTE-ORDER FIX)
    .route('/', buildSalesSummaryApp())
    // Customers master (+ CRM accounts alias, same table)
    .route('/', registerResourceRoutesHono('/customers', {
      subject: 'Customer',
      table: 'customers',
      columns: customerColumns,
      searchColumns: ['code', 'name', 'gstin', 'pan'],
      sortAllowlist: ['created_at', 'updated_at', 'code', 'name', 'credit_limit'],
      createSchema: zod.customerCreateSchema,
      updateSchema: zod.customerUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/crm-accounts', {
      subject: 'Customer',
      table: 'customers',
      columns: customerColumns,
      searchColumns: ['code', 'name', 'gstin', 'pan'],
      sortAllowlist: ['created_at', 'updated_at', 'code', 'name', 'credit_limit'],
      createSchema: zod.customerCreateSchema,
      updateSchema: zod.customerUpdateSchema,
    }))
    // Sales orders (+ snake_case alias)
    .route('/', registerResourceRoutesHono('/sales-orders', {
      subject: 'SalesOrder',
      table: 'sales_orders',
      columns: salesOrderColumns,
      searchColumns: ['so_number', 'status', 'customer_id'],
      sortAllowlist: ['created_at', 'updated_at', 'so_number', 'total_amount', 'order_date'],
      createSchema: zod.salesOrderCreateSchema,
      updateSchema: zod.salesOrderUpdateSchema,
    }))
    .route('/', registerResourceRoutesHono('/sales_orders', {
      subject: 'SalesOrder',
      table: 'sales_orders',
      columns: salesOrderColumns,
      searchColumns: ['so_number', 'status', 'customer_id'],
      sortAllowlist: ['created_at', 'updated_at', 'so_number', 'total_amount', 'order_date'],
      createSchema: zod.salesOrderCreateSchema,
      updateSchema: zod.salesOrderUpdateSchema,
    }))
    // Sales order lines (+ snake_case alias)
    .route('/', registerResourceRoutesHono('/sales-order-lines', salesOrderLineConfig))
    .route('/', registerResourceRoutesHono('/sales_order_lines', salesOrderLineConfig))
    // Delivery challans (+ snake_case alias)
    .route('/', registerResourceRoutesHono('/delivery-challans', deliveryChallanConfig))
    .route('/', registerResourceRoutesHono('/delivery_challans', deliveryChallanConfig))
    // Atomic dispatch (stock OUT + decrements + SO line update)
    .route('/', buildDispatchApp())
    // Quotations
    .route('/', registerResourceRoutesHono('/quotations', {
      subject: 'SalesOrder',
      table: 'quotations',
      columns: ['id', 'quote_number', 'customer_id', 'customer_name', 'quote_date', 'valid_until', 'currency', 'subtotal', 'tax_amount', 'total_amount', 'status', 'lines', 'notes', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['quote_number', 'customer_name', 'status'],
      sortAllowlist: ['created_at', 'updated_at', 'quote_number', 'total_amount', 'quote_date'],
      createSchema: zod.quotationCreateSchema,
      updateSchema: zod.quotationUpdateSchema,
    }))
    // RMAs
    .route('/', registerResourceRoutesHono('/rmas', {
      subject: 'SalesOrder',
      table: 'rmas',
      columns: ['id', 'rma_number', 'customer_id', 'customer_name', 'so_id', 'item_code', 'item_name', 'return_qty', 'reason', 'disposition', 'status', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'],
      searchColumns: ['rma_number', 'customer_name', 'item_code', 'status'],
      sortAllowlist: ['created_at', 'updated_at', 'rma_number', 'return_qty'],
      createSchema: zod.rmaCreateSchema,
      updateSchema: zod.rmaUpdateSchema,
    }))
    // Monthly plan orders (+ hyphenated alias)
    .route('/', registerResourceRoutesHono('/monthly_plan_orders', monthlyPlanOrderConfig))
    .route('/', registerResourceRoutesHono('/monthly-plan-orders', monthlyPlanOrderConfig));
}
