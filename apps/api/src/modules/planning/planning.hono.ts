/**
 * Planning module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy `planningRoutes(r)` Express-style registrar.
 * Composes:
 *   - 1 resource route group (MRP runs)
 *   - 1 custom endpoint: MRP execution (multi-level BOM explosion → netting →
 *     auto-generated draft Purchase Requisitions → MRP run record)
 *
 * The sub-app is chained (`.use().route()...`) so `hc<AppType>` can infer the
 * full route surface for the frontend typed client.
 */
import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import * as zod from '../../schema/zod.js';
import {
  salesOrders,
  salesOrderLines,
  billOfMaterials,
  bomLines,
  warehouseStock,
  items,
  purchaseRequisitions,
  mrpRuns,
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

/**
 * Audit finding SCM-S1: `executeMrp` read its body from an unvalidated
 * `await c.req.json().catch(() => ({}))` — a malformed payload silently became
 * `{}` and a non-array `so_ids` was silently ignored. It now parses a strict
 * schema (both `so_ids` and `soIds` accepted for back-compat).
 */
const mrpExecuteSchema = z.object({
  so_ids: z.array(z.string().trim().min(1)).optional(),
  soIds: z.array(z.string().trim().min(1)).optional(),
  items: z
    .array(
      z.object({
        item_code: z.string().trim().optional(),
        itemCode: z.string().trim().optional(),
        sku: z.string().trim().optional(),
        item_name: z.string().trim().optional(),
        itemName: z.string().trim().optional(),
        name: z.string().trim().optional(),
        quantity: z.union([z.number(), z.string()]).optional(),
        qty: z.union([z.number(), z.string()]).optional(),
      })
    )
    .optional(),
});

/**
 * Audit finding SCM-S2: PR / MRP-run numbers were generated with
 * `Math.floor(100000 + Math.random() * 900000)` — a 6-digit space that collides
 * under concurrent MRP runs. They now use a collision-resistant
 * `crypto.randomUUID()`-derived suffix.
 */
const businessNumber = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;

function buildMrpApp() {
  const executeMrp = async (c: any) => {
    const a = c.get('actor') as Actor;
    const body = mrpExecuteSchema.parse(await c.req.json().catch(() => ({})));
    const specificSoIds: string[] | undefined = body.so_ids || body.soIds;

    const result = await tx(a, async (db) => {
      // 1. Fetch sales orders to plan
      const soConditions = [
        inArray(salesOrders.status, ['confirmed', 'open']),
        isNull(salesOrders.deletedAt),
      ];
      if (specificSoIds && specificSoIds.length > 0) {
        soConditions.push(inArray(salesOrders.id, specificSoIds));
      }
      const soRows = await db
        .select({
          id: salesOrders.id,
          so_number: salesOrders.soNumber,
          items: salesOrders.items,
          plant_id: salesOrders.plantId,
        })
        .from(salesOrders)
        .where(and(...soConditions));

      // 2. Fetch sales order lines if available
      const solConditions = [isNull(salesOrderLines.deletedAt)];
      if (specificSoIds && specificSoIds.length > 0) {
        solConditions.push(inArray(salesOrderLines.soId, specificSoIds));
      }
      const solRows = await db
        .select({
          so_id: salesOrderLines.soId,
          item_code: salesOrderLines.itemCode,
          item_name: salesOrderLines.itemName,
          quantity: salesOrderLines.quantity,
          dispatched_qty: salesOrderLines.dispatchedQty,
        })
        .from(salesOrderLines)
        .where(and(...solConditions));

      // Build demand map for finished goods: { [item_code]: { qty, itemName } }
      const fgDemand: Record<string, { qty: number; itemName: string }> = {};

      if (solRows.length > 0) {
        for (const line of solRows) {
          const rem = Math.max(0, Number(line.quantity) - Number(line.dispatched_qty || 0));
          if (rem <= 0) continue;
          if (!fgDemand[line.item_code]) {
            fgDemand[line.item_code] = { qty: 0, itemName: line.item_name || line.item_code };
          }
          fgDemand[line.item_code].qty += rem;
        }
      } else {
        // Fallback to SO items jsonb
        for (const so of soRows) {
          const soItems = Array.isArray(so.items) ? (so.items as any[]) : [];
          for (const it of soItems) {
            const itemCode = it.item_code || it.itemCode || it.sku;
            const qty = Number(it.quantity || it.qty || 0);
            if (!itemCode || qty <= 0) continue;
            if (!fgDemand[itemCode]) {
              fgDemand[itemCode] = { qty: 0, itemName: it.item_name || it.itemName || it.name || itemCode };
            }
            fgDemand[itemCode].qty += qty;
          }
        }
      }

      // If specific items requested in body
      if (Array.isArray(body.items)) {
        for (const it of body.items) {
          const itemCode = it.item_code || it.itemCode || it.sku;
          const qty = Number(it.quantity || it.qty || 0);
          if (!itemCode || qty <= 0) continue;
          if (!fgDemand[itemCode]) {
            fgDemand[itemCode] = { qty: 0, itemName: it.item_name || it.itemName || it.name || itemCode };
          }
          fgDemand[itemCode].qty += qty;
        }
      }

      // 3. Multi-level / Single-level BOM traversal for each required finished good
      const grossMap: Record<string, { item_code: string; item_name: string; uom: string; gross_qty: number }> = {};

      const fgCodes = Object.keys(fgDemand);
      if (fgCodes.length > 0) {
        const bomLineRows = await db
          .select({
            parent_code: billOfMaterials.itemCode,
            component_item_code: bomLines.componentItemCode,
            component_item_name: bomLines.componentItemName,
            quantity_per_unit: bomLines.quantityPerUnit,
            uom: bomLines.uom,
            scrap_pct: bomLines.scrapPct,
          })
          .from(billOfMaterials)
          .innerJoin(bomLines, eq(bomLines.bomId, billOfMaterials.id))
          .where(
            and(
              inArray(billOfMaterials.itemCode, fgCodes),
              isNull(billOfMaterials.deletedAt),
              isNull(bomLines.deletedAt)
            )
          );

        const foundParents = new Set(bomLineRows.map((r: any) => r.parent_code));
        const missingParents = fgCodes.filter((code) => !foundParents.has(code));
        let bomJsonRows: { item_code: string; lines: unknown }[] = [];
        if (missingParents.length > 0) {
          bomJsonRows = await db
            .select({
              item_code: billOfMaterials.itemCode,
              lines: billOfMaterials.lines,
            })
            .from(billOfMaterials)
            .where(
              and(
                inArray(billOfMaterials.itemCode, missingParents),
                isNull(billOfMaterials.deletedAt)
              )
            );
        }

        for (const r of bomLineRows) {
          const demand = fgDemand[r.parent_code]?.qty || 0;
          const scrap = 1 + Number(r.scrap_pct || 0) / 100;
          const needed = demand * Number(r.quantity_per_unit) * scrap;
          const code = r.component_item_code;
          if (!grossMap[code]) {
            grossMap[code] = {
              item_code: code,
              item_name: r.component_item_name || code,
              uom: r.uom || 'KG',
              gross_qty: 0,
            };
          }
          grossMap[code].gross_qty += needed;
        }

        for (const r of bomJsonRows) {
          const demand = fgDemand[r.item_code]?.qty || 0;
          const lines = Array.isArray(r.lines) ? (r.lines as any[]) : [];
          for (const l of lines) {
            const compCode = l.component_item_code || l.componentItemCode || l.item_code || l.itemCode;
            const qpu = Number(l.quantity_per_unit || l.quantityPerUnit || l.quantity || 1);
            const scrap = 1 + Number(l.scrap_pct || l.scrapPct || 0) / 100;
            const needed = demand * qpu * scrap;
            if (!compCode) continue;
            if (!grossMap[compCode]) {
              grossMap[compCode] = {
                item_code: compCode,
                item_name: l.component_item_name || l.componentItemName || compCode,
                uom: l.uom || 'KG',
                gross_qty: 0,
              };
            }
            grossMap[compCode].gross_qty += needed;
          }
        }
      }

      // If no BOM was configured for an item, treat demand itself as gross requirement
      for (const [code, d] of Object.entries(fgDemand)) {
        if (!grossMap[code] && Object.keys(grossMap).length === 0) {
          grossMap[code] = {
            item_code: code,
            item_name: d.itemName,
            uom: 'PCS',
            gross_qty: d.qty,
          };
        }
      }

      const grossRequirements = Object.values(grossMap);
      const rmCodes = grossRequirements.map((g) => g.item_code);

      // 4. Netting against warehouse_stock and items master
      let stockRows: {
        sku: string;
        name: string | null;
        total_on_hand: string | null;
        available_to_promise: string | null;
        uom: string;
        unit_cost_inr: string | null;
      }[] = [];
      let itemRows: {
        code: string;
        name: string;
        stock: string | null;
        unit: string | null;
        cost: string | null;
      }[] = [];

      if (rmCodes.length > 0) {
        stockRows = await db
          .select({
            sku: warehouseStock.sku,
            name: warehouseStock.name,
            total_on_hand: warehouseStock.totalOnHand,
            available_to_promise: warehouseStock.availableToPromise,
            uom: warehouseStock.uom,
            unit_cost_inr: warehouseStock.unitCostInr,
          })
          .from(warehouseStock)
          .where(and(inArray(warehouseStock.sku, rmCodes), isNull(warehouseStock.deletedAt)));

        itemRows = await db
          .select({
            code: items.code,
            name: items.name,
            stock: items.stock,
            unit: items.unit,
            cost: items.cost,
          })
          .from(items)
          .where(and(inArray(items.code, rmCodes), isNull(items.deletedAt)));
      }

      const stockMap = new Map(stockRows.map((r) => [r.sku, r]));
      const itemMap = new Map(itemRows.map((r) => [r.code, r]));

      const netRequirements: any[] = [];
      const prsToCreate: any[] = [];

      for (const g of grossRequirements) {
        const s = stockMap.get(g.item_code);
        const it = itemMap.get(g.item_code);
        const onHand = Number(s?.available_to_promise ?? s?.total_on_hand ?? it?.stock ?? 0);
        const unitCost = Number(s?.unit_cost_inr ?? it?.cost ?? 100);
        const netDeficit = Math.max(0, Number(g.gross_qty) - onHand);

        netRequirements.push({
          item_code: g.item_code,
          item_name: g.item_name,
          uom: g.uom,
          gross_qty: Number(g.gross_qty.toFixed(2)),
          on_hand: Number(onHand.toFixed(2)),
          net_deficit: Number(netDeficit.toFixed(2)),
          unit_cost: unitCost,
        });

        if (netDeficit > 0) {
          prsToCreate.push({
            item_code: g.item_code,
            item_name: g.item_name,
            uom: g.uom,
            deficit: Number(netDeficit.toFixed(2)),
            unit_cost: unitCost,
          });
        }
      }

      // 5. Generate automated Draft Purchase Requisitions for deficits
      const generatedPrIds: string[] = [];
      for (const pr of prsToCreate) {
        const prId = 'PR-' + crypto.randomUUID().slice(0, 8);
        const prNumber = businessNumber('PR');
        const totalEstAmount = pr.deficit * pr.unit_cost;
        const line = {
          line_no: 1,
          item_code: pr.item_code,
          item_name: pr.item_name,
          quantity: pr.deficit,
          uom: pr.uom,
          estimated_unit_cost: pr.unit_cost,
          total_estimated_cost: totalEstAmount,
        };

        const [insertedPr] = await db
          .insert(purchaseRequisitions)
          .values({
            id: prId,
            prNumber: prNumber,
            department: 'Materials Planning',
            priority: 'Normal',
            status: 'draft',
            lines: [line],
            totalEstimatedAmount: String(totalEstAmount),
            notes: `Auto-generated via MRP Calculation for ${pr.item_code}`,
            tenantId: a.tenantId,
            createdBy: a.userId,
            updatedBy: a.userId,
          })
          .returning({ id: purchaseRequisitions.id });
        generatedPrIds.push(insertedPr.id);
      }

      // 6. Record MRP Run
      const runNumber = businessNumber('MRP');
      const mrpId = crypto.randomUUID();
      const [insertRunRes] = await db
        .insert(mrpRuns)
        .values({
          id: mrpId,
          tenantId: a.tenantId,
          plantId: a.activePlantId || null,
          runNumber: runNumber,
          status: 'COMPLETED',
          totalSoProcessed: soRows.length,
          totalItemsPlanned: grossRequirements.length,
          totalPrsGenerated: generatedPrIds.length,
          generatedPrIds: generatedPrIds,
          grossRequirements: grossRequirements,
          netRequirements: netRequirements,
          executedAt: new Date(),
          createdBy: a.userId,
          updatedBy: a.userId,
        })
        .returning();

      return insertRunRes;
    });

    return c.json({ data: result });
  };

  /**
   * Audit finding SCM-M1: `executeMrp` is a Tier-2 mutation (it creates draft
   * `purchaseRequisitions` rows + an `mrpRuns` record) but had NO incoming
   * idempotency — a retried MRP run (network retry / double-click) created
   * duplicate draft PRs and duplicate MRP run records. It now carries
   * `idempotencyMiddleware()` (no-op when the client omits the `Idempotency-Key`
   * header, per §1P.9).
   *
   * Audit finding SCM-M2: the routes guarded on `guard('read', 'WorkOrder')` for
   * a *write* mutation — a read-only user could trigger MRP. They now guard on
   * `guard('create', 'PurchaseRequisition')` (the aggregate the run creates).
   */
  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/mrp/runs', idempotencyMiddleware(), guard('create', 'PurchaseRequisition'), executeMrp)
    .post('/mrp-runs/execute', idempotencyMiddleware(), guard('create', 'PurchaseRequisition'), executeMrp)
    .post('/mrp_runs/execute', idempotencyMiddleware(), guard('create', 'PurchaseRequisition'), executeMrp);
}

export function buildPlanningHonoApp(auth: Auth) {
  const mrpRunConfig = {
    subject: 'WorkOrder' as const,
    table: 'mrp_runs',
    columns: [
      'id', 'tenant_id', 'plant_id', 'run_number', 'status',
      'total_so_processed', 'total_items_planned', 'total_prs_generated',
      'generated_pr_ids', 'gross_requirements', 'net_requirements',
      'executed_at', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['run_number', 'status'],
    sortAllowlist: ['created_at', 'updated_at', 'executed_at', 'run_number'],
    createSchema: zod.mrpRunCreateSchema,
    updateSchema: zod.mrpRunUpdateSchema,
  };

  // SCM-N1 (intentional legacy alias): the frontend calls BOTH `/mrp/runs`
  // (planning.api.ts) and `/mrp-runs` (planningApi.ts). The hyphenated and
  // snake_case forms are load-bearing — do NOT collapse them without a
  // coordinated frontend migration. `/mrp/runs` is served by buildMrpApp().
  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildMrpApp())
    .route('/', registerResourceRoutesHono('/mrp-runs', mrpRunConfig))
    .route('/', registerResourceRoutesHono('/mrp_runs', mrpRunConfig));
}
