/**
 * Analytics module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy `analyticsRoutes(r)` Express-style registrar.
 * Composes 5 read-only KPI endpoints (each with a legacy alias):
 *   - GET /analytics/executive-kpis | /analytics/kpi-summary
 *   - GET /analytics/oee/telemetry   | /analytics/oee
 *   - GET /analytics/quality/metrics | /analytics/scrap
 *   - GET /analytics/scm/kpis        | /analytics/otif
 *   - GET /analytics/maintenance/metrics
 *
 * The sub-app is chained (`.use().get()...`) so `hc<AppType>` can infer the
 * full route surface for the frontend typed client.
 */
import { Hono } from 'hono';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { honoSession } from '../../middleware/honoSession.js';
import {
  workOrders,
  productionEntries,
  items,
  salesOrders,
  apInvoices,
  breakdownTickets,
  machines as machinesTable,
  downtimeLogs,
  qcInspections,
  deliveryChallans,
} from '../../schema/business.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

export function buildAnalyticsHonoApp(auth: Auth) {
  // 1. Executive KPIs Summary
  const handleExecutiveKpis = async (c: any) => {
    const a = c.get('actor') as Actor;

    const data = await tx(a, async (db) => {
      // Audit finding ANL-M1: every query below filtered ONLY on `isNull(deletedAt)`
      // and NOT on `tenantId` — a cross-tenant data leak (every tenant saw every
      // other tenant's work orders, production, inventory value, sales orders, AP
      // invoices, breakdowns, QC inspections, delivery challans, downtime). Each
      // query now carries `eq(<table>.tenantId, a.tenantId)`.
      // Work orders
      const [wo] = await db
        .select({
          total_wo: sql<number>`count(*)::int`,
          active_wo: sql<number>`count(*) FILTER (WHERE ${workOrders.status} = 'in_progress')::int`,
          completed_wo: sql<number>`count(*) FILTER (WHERE ${workOrders.status} = 'completed')::int`,
        })
        .from(workOrders)
        .where(and(eq(workOrders.tenantId, a.tenantId), isNull(workOrders.deletedAt)));

      // Production & Scrap
      const [prod] = await db
        .select({
          good_qty: sql<string>`COALESCE(SUM(${productionEntries.goodQty}::numeric), 0)`,
          scrap_qty: sql<string>`COALESCE(SUM(${productionEntries.rejectedQty}::numeric), 0)`,
          total_shots: sql<string>`COALESCE(SUM(${productionEntries.shotsProduced}::numeric), 0)`,
        })
        .from(productionEntries)
        .where(and(eq(productionEntries.tenantId, a.tenantId), isNull(productionEntries.deletedAt)));

      const goodQty = parseFloat(prod?.good_qty || '0');
      const scrapQty = parseFloat(prod?.scrap_qty || '0');
      const totalProduced = goodQty + scrapQty;
      const scrapRate = totalProduced > 0 ? (scrapQty / totalProduced) * 100 : 0;

      // Inventory & Stock value
      const [inv] = await db
        .select({
          total_val: sql<string>`COALESCE(SUM(${items.stock}::numeric * ${items.cost}::numeric), 0)`,
          total_items: sql<number>`count(*)::int`,
        })
        .from(items)
        .where(and(eq(items.tenantId, a.tenantId), isNull(items.deletedAt)));

      // Sales Orders value
      const [so] = await db
        .select({
          total_so_val: sql<string>`COALESCE(SUM(${salesOrders.totalAmount}::numeric), 0)`,
          total_so_count: sql<number>`count(*)::int`,
        })
        .from(salesOrders)
        .where(and(eq(salesOrders.tenantId, a.tenantId), isNull(salesOrders.deletedAt)));

      // AP Invoices value
      const [ap] = await db
        .select({
          total_ap_val: sql<string>`COALESCE(SUM(${apInvoices.totalAmount}::numeric), 0)`,
          pending_ap_count: sql<number>`count(*) FILTER (WHERE ${apInvoices.status} = 'PENDING')::int`,
        })
        .from(apInvoices)
        .where(and(eq(apInvoices.tenantId, a.tenantId), isNull(apInvoices.deletedAt)));

      // Breakdown tickets
      const [bd] = await db
        .select({
          open_tickets: sql<number>`count(*) FILTER (WHERE ${breakdownTickets.status} = 'OPEN')::int`,
          total_tickets: sql<number>`count(*)::int`,
        })
        .from(breakdownTickets)
        .where(and(eq(breakdownTickets.tenantId, a.tenantId), isNull(breakdownTickets.deletedAt)));

      // ANL-S1 (Rule #14): no fabricated literals. `ebitdaMargin`/`oeeOverall`/
      // `otifRate` are NOT derivable from the tables this endpoint reads, so they
      // are returned as `null` (the UI renders "—") rather than a fake number.
      return {
        revenue: parseFloat(so?.total_so_val || '0'),
        ebitdaMargin: null,
        oeeOverall: null,
        otifRate: null,
        totalInventoryValue: parseFloat(inv?.total_val || '0'),
        activeWorkOrders: wo?.active_wo || 0,
        completedWorkOrders: wo?.completed_wo || 0,
        totalProducedQty: goodQty,
        totalScrapQty: scrapQty,
        scrapRatePct: Math.round(scrapRate * 100) / 100,
        openSalesOrdersValue: parseFloat(so?.total_so_val || '0'),
        pendingApInvoicesCount: ap?.pending_ap_count || 0,
        pendingApValue: parseFloat(ap?.total_ap_val || '0'),
        openBreakdownTickets: bd?.open_tickets || 0,
      };
    }, true);

    return c.json({ data });
  };

  // 2. OEE Telemetry & Loss Pareto
  const handleOeeTelemetry = async (c: any) => {
    const a = c.get('actor') as Actor;

    const data = await tx(a, async (db) => {
      // Get machines
      const machines = await db
        .select({
          id: machinesTable.id,
          code: machinesTable.code,
          name: machinesTable.name,
          tonnage: machinesTable.tonnage,
          status: machinesTable.status,
        })
        .from(machinesTable)
        .where(and(eq(machinesTable.tenantId, a.tenantId), isNull(machinesTable.deletedAt)))
        .limit(20);

      // Get downtime loss pareto
      const downtimeLosses = await db
        .select({
          category: downtimeLogs.category,
          total_minutes: sql<string>`COALESCE(SUM(${downtimeLogs.durationMinutes}::numeric), 0)`,
          occurrences: sql<number>`count(*)::int`,
        })
        .from(downtimeLogs)
        .where(and(eq(downtimeLogs.tenantId, a.tenantId), isNull(downtimeLogs.deletedAt)))
        .groupBy(downtimeLogs.category)
        .orderBy(desc(sql`COALESCE(SUM(${downtimeLogs.durationMinutes}::numeric), 0)`))
        .limit(10);

      // ANL-S2 (Rule #14): OEE availability/performance/quality are NOT derivable
      // from the tables this endpoint reads (no per-machine runtime/ideal-cycle
      // data here), so they are returned as `null` rather than fabricated
      // constants. The real OEE computation lives in the OEE report engine.
      const records = machines.map((m: any) => ({
        machineId: m.code,
        machineName: m.name,
        tonnage: m.tonnage,
        availabilityPct: null,
        performancePct: null,
        qualityPct: null,
        oeePct: null,
        status: m.status || 'running',
      }));

      const lossPareto = downtimeLosses.map((d: any) => ({
        category: d.category,
        hoursLost: Math.round((parseFloat(d.total_minutes) / 60) * 10) / 10,
        occurrences: d.occurrences,
      }));

      return {
        overallOee: null,
        records,
        lossPareto,
      };
    }, true);

    return c.json({ data });
  };

  // 3. Quality & Scrap Metrics
  const handleQualityMetrics = async (c: any) => {
    const a = c.get('actor') as Actor;

    const data = await tx(a, async (db) => {
      const defects = await db
        .select({
          item_code: qcInspections.itemCode,
          disposition: qcInspections.disposition,
          total_inspected: sql<string>`COALESCE(SUM(${qcInspections.inspectedQty}::numeric), 0)`,
          total_accepted: sql<string>`COALESCE(SUM(${qcInspections.acceptedQty}::numeric), 0)`,
          total_rejected: sql<string>`COALESCE(SUM(${qcInspections.rejectedQty}::numeric), 0)`,
        })
        .from(qcInspections)
        .where(and(eq(qcInspections.tenantId, a.tenantId), isNull(qcInspections.deletedAt)))
        .groupBy(qcInspections.itemCode, qcInspections.disposition)
        .limit(20);

      const rows = defects.map((d: any) => ({
        itemCode: d.item_code,
        disposition: d.disposition,
        inspectedQty: parseFloat(d.total_inspected),
        acceptedQty: parseFloat(d.total_accepted),
        rejectedQty: parseFloat(d.total_rejected),
        rejectionRatePct: parseFloat(d.total_inspected) > 0 ? Math.round((parseFloat(d.total_rejected) / parseFloat(d.total_inspected)) * 10000) / 100 : 0,
      }));

      // ANL-S1 (Rule #14): return the real rows (empty array when there is no
      // inspection data) — never a fabricated sample row.
      return rows;
    }, true);

    return c.json({ data });
  };

  // 4. SCM & OTIF Metrics
  const handleScmKpis = async (c: any) => {
    const a = c.get('actor') as Actor;

    const data = await tx(a, async (db) => {
      const [dc] = await db
        .select({
          total_challans: sql<number>`count(*)::int`,
          dispatched_challans: sql<number>`count(*) FILTER (WHERE ${deliveryChallans.status} = 'DISPATCHED' OR ${deliveryChallans.status} = 'dispatched')::int`,
        })
        .from(deliveryChallans)
        .where(and(eq(deliveryChallans.tenantId, a.tenantId), isNull(deliveryChallans.deletedAt)));

      const totalChallans = dc?.total_challans || 0;
      const dispatchedChallans = dc?.dispatched_challans || 0;
      // ANL-S1 (Rule #14): no fabricated 98.5 fallback — null when there is no data.
      const otifRate = totalChallans > 0 ? (dispatchedChallans / totalChallans) * 100 : null;

      return {
        otifPercentage: otifRate === null ? null : Math.round(otifRate * 10) / 10,
        totalDeliveries: totalChallans,
        onTimeDeliveries: dispatchedChallans,
        averageDispatchDelayHours: null,
      };
    }, true);

    return c.json({ data });
  };

  // 5. Maintenance Metrics
  const handleMaintenanceMetrics = async (c: any) => {
    const a = c.get('actor') as Actor;
    const data = await tx(a, async (db) => {
      const [row] = await db
        .select({
          total_breakdowns: sql<number>`count(*)::int`,
          total_downtime_minutes: sql<string>`COALESCE(SUM(${downtimeLogs.durationMinutes}::numeric), 0)`,
        })
        .from(downtimeLogs)
        .where(and(eq(downtimeLogs.tenantId, a.tenantId), isNull(downtimeLogs.deletedAt)));

      const totalMinutes = parseFloat(row?.total_downtime_minutes || '0');
      const count = row?.total_breakdowns || 0;
      // ANL-S1 (Rule #14): no fabricated 45-min / 168-h fallbacks — null when no data.
      const mttrMinutes = count > 0 ? Math.round(totalMinutes / count) : null;

      return {
        totalBreakdowns: count,
        totalDowntimeHours: Math.round((totalMinutes / 60) * 10) / 10,
        meanTimeToRepairMinutes: mttrMinutes,
        meanTimeBetweenFailuresHours: null,
      };
    }, true);

    return c.json({ data });
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    .use('*', honoSession(auth))
    .get('/analytics/executive-kpis', guard('read', 'Dashboard'), handleExecutiveKpis)
    .get('/analytics/kpi-summary', guard('read', 'Dashboard'), handleExecutiveKpis)
    .get('/analytics/oee/telemetry', guard('read', 'Dashboard'), handleOeeTelemetry)
    .get('/analytics/oee', guard('read', 'Dashboard'), handleOeeTelemetry)
    .get('/analytics/quality/metrics', guard('read', 'Dashboard'), handleQualityMetrics)
    .get('/analytics/scrap', guard('read', 'Dashboard'), handleQualityMetrics)
    .get('/analytics/scm/kpis', guard('read', 'Dashboard'), handleScmKpis)
    .get('/analytics/otif', guard('read', 'Dashboard'), handleScmKpis)
    .get('/analytics/maintenance/metrics', guard('read', 'Dashboard'), handleMaintenanceMetrics);
}
