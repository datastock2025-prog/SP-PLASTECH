/**
 * Engineering module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy Express-style `engineeringRoutes(r)`. Chaining
 * `.get().post()...` is what lets `hc<AppType>` infer route types on the frontend.
 *
 * Preserved verbatim:
 *  - 3 resource route groups (bill_of_materials, boms, bom_lines)
 *  - 2 custom endpoints: GET /bill-of-materials/:id/explode (recursive BOM explosion),
 *    POST /bill-of-materials/:id/release (archive older released versions)
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { ctx, patchRow, type ScopedTable } from '../../core/query.js';
import { writeAudit } from '../../core/audit.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import { billOfMaterials, bomLines, items } from '../../schema/business.js';
import * as zod from '../../schema/zod.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const NO_STORE = 'no-store, no-cache, must-revalidate';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx(ctx(a), fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

// ---------------------------------------------------------------------------
// Custom actions sub-app: BOM explosion + version release
// ---------------------------------------------------------------------------
function buildEngineeringActionsApp() {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  // Server-side recursive BOM explosion
  const handleExplode = async (c: any) => {
    const a = c.get('actor') as Actor;
    const bomId = z.string().trim().min(1).parse(c.req.param('id'));
    const plannedQty = Math.max(1, Number(c.req.query('qty')) || 1);

    const data = await tx(a, async (db: any) => {
      const [bom] = await db
        .select({
          id: billOfMaterials.id,
          item_code: billOfMaterials.itemCode,
          bom_version: billOfMaterials.bomVersion,
          status: billOfMaterials.status,
          lines: billOfMaterials.lines,
        })
        .from(billOfMaterials)
        .where(and(
          eq(billOfMaterials.id, bomId),
          eq(billOfMaterials.tenantId, a.tenantId),
          isNull(billOfMaterials.deletedAt),
        ));

      if (!bom) throw new AppError(404, 'NOT_FOUND', 'Bill of Materials not found');

      let rawComponents: any[] = await db
        .select({
          line_no: bomLines.lineNo,
          component_item_code: bomLines.componentItemCode,
          component_item_name: bomLines.componentItemName,
          category: bomLines.category,
          quantity_per_unit: bomLines.quantityPerUnit,
          uom: bomLines.uom,
          scrap_pct: bomLines.scrapPct,
          is_critical: bomLines.isCritical,
          notes: bomLines.notes,
        })
        .from(bomLines)
        .where(and(
          eq(bomLines.bomId, bomId),
          eq(bomLines.tenantId, a.tenantId),
          isNull(bomLines.deletedAt),
        ))
        .orderBy(asc(bomLines.lineNo));

      if (rawComponents.length === 0 && Array.isArray(bom.lines) && bom.lines.length > 0) {
        rawComponents = bom.lines.map((l: any, idx: number) => ({
          line_no: idx + 1,
          component_item_code: l.component_item_code || l.rawItemCode || l.itemCode || l.item_code,
          component_item_name: l.component_item_name || l.rawItemName || l.itemName || l.name || '',
          category: l.category || 'Raw Material',
          quantity_per_unit: Number(l.quantity_per_unit || l.ratioPerPiece || l.quantity || l.qty || 1),
          uom: l.uom || 'KG',
          scrap_pct: Number(l.scrap_pct || l.scrapPct || 0),
          is_critical: Boolean(l.is_critical || l.isCritical),
        }));
      }

      const compCodes = [...new Set(rawComponents.map((comp) => comp.component_item_code).filter(Boolean))];
      const itemMap = new Map<string, any>();

      if (compCodes.length > 0) {
        const itemsList = await db
          .select({
            code: items.code,
            name: items.name,
            category: items.category,
            stock: items.stock,
            cost: items.cost,
            unit: items.unit,
          })
          .from(items)
          .where(and(
            inArray(items.code, compCodes),
            eq(items.tenantId, a.tenantId),
            isNull(items.deletedAt),
          ));
        for (const item of itemsList) itemMap.set(item.code, item);
      }

      const explodedComponents = rawComponents.map((comp) => {
        const liveItem = itemMap.get(comp.component_item_code);
        const qtyPerUnit = Number(comp.quantity_per_unit);
        const scrapFactor = 1 + Number(comp.scrap_pct || 0) / 100;
        const grossRequired = Number((plannedQty * qtyPerUnit * scrapFactor).toFixed(4));
        const currentStock = Number(liveItem?.stock || 0);
        const netNeed = Math.max(0, Number((grossRequired - currentStock).toFixed(4)));
        const unitCost = Number(liveItem?.cost || 0);
        const totalCost = Number((grossRequired * unitCost).toFixed(2));

        return {
          lineNo: comp.line_no,
          componentItemCode: comp.component_item_code,
          componentItemName: liveItem?.name || comp.component_item_name || comp.component_item_code,
          category: liveItem?.category || comp.category || 'Raw Material',
          quantityPerUnit: qtyPerUnit,
          uom: liveItem?.unit || comp.uom || 'KG',
          scrapPct: Number(comp.scrap_pct || 0),
          isCritical: Boolean(comp.is_critical),
          grossRequired,
          currentStock,
          netNeed,
          unitCost,
          totalCost,
          status: netNeed === 0 ? 'Sufficient Buffer' : (currentStock > 0 ? 'Partial Stock' : 'Critical Shortage'),
        };
      });

      return {
        bomId: bom.id,
        parentItemCode: bom.item_code,
        bomVersion: bom.bom_version,
        status: bom.status,
        plannedQty,
        totalEstimatedCost: Number(explodedComponents.reduce((acc, comp) => acc + comp.totalCost, 0).toFixed(2)),
        components: explodedComponents,
      };
    }, true);

    c.header('Cache-Control', NO_STORE);
    return c.json({ data });
  };

  // Release BOM version (archives older active versions of same item)
  const handleRelease = async (c: any) => {
    const a = c.get('actor') as Actor;
    const bomId = z.string().trim().min(1).parse(c.req.param('id'));

    const out = await tx(a, async (db: any, ctx2: any) => {
      const [bom] = await db
        .select({
          id: billOfMaterials.id,
          item_code: billOfMaterials.itemCode,
          bom_version: billOfMaterials.bomVersion,
          status: billOfMaterials.status,
          version: billOfMaterials.version,
        })
        .from(billOfMaterials)
        .where(and(
          eq(billOfMaterials.id, bomId),
          eq(billOfMaterials.tenantId, a.tenantId),
          isNull(billOfMaterials.deletedAt),
        ))
        .for('update');

      if (!bom) throw new AppError(404, 'NOT_FOUND', 'Bill of Materials not found');

      // ENG-M2: status precondition — only a draft/approved BOM may be released.
      // Releasing an already-released or archived version is a no-op that would
      // otherwise re-archive siblings and re-write the audit trail.
      if (bom.status === 'released') {
        throw new AppError(409, 'INVALID_STATE', `BOM ${bom.item_code} v${bom.bom_version} is already released`);
      }
      if (bom.status === 'archived') {
        throw new AppError(409, 'INVALID_STATE', `BOM ${bom.item_code} v${bom.bom_version} is archived and cannot be released`);
      }

      // ENG-S1: bump version on the archive UPDATE so OCC clients see the change.
      await db
        .update(billOfMaterials)
        .set({ status: 'archived', updatedAt: new Date(), version: sql`${billOfMaterials.version} + 1` })
        .where(and(
          eq(billOfMaterials.tenantId, a.tenantId),
          eq(billOfMaterials.itemCode, bom.item_code),
          eq(billOfMaterials.status, 'released'),
          ne(billOfMaterials.id, bomId),
        ));

      const updated = await patchRow(
        db,
        billOfMaterials as ScopedTable,
        a,
        bomId,
        { status: 'released' },
        ['id', 'item_code', 'bom_version', 'status', 'version', 'updated_at'],
      );

      await writeAudit(ctx2, {
        tenantId: a.tenantId,
        entityType: 'BillOfMaterial',
        entityId: bomId,
        action: 'RELEASE',
        oldValues: { status: bom.status },
        newValues: { status: 'released' },
        performedBy: a.userId,
      });

      return updated;
    });

    c.header('X-Invalidate', 'bill_of_materials');
    return c.json({ data: out });
  };

  return app
    .get('/bill-of-materials/:id/explode', guard('read', 'BillOfMaterial'), handleExplode)
    // ENG-M1: Tier-2 mutation — idempotencyMiddleware() makes a retried release
    // replay the cached response instead of re-archiving siblings + re-writing audit.
    .post('/bill-of-materials/:id/release', idempotencyMiddleware(), guard('update', 'BillOfMaterial'), handleRelease);
}

// ---------------------------------------------------------------------------
// Root Engineering sub-app
// ---------------------------------------------------------------------------
export function buildEngineeringHonoApp(auth: Auth) {
  const bomConfig = {
    subject: 'BillOfMaterial' as const,
    table: 'bill_of_materials',
    columns: ['id', 'item_code', 'bom_version', 'status', 'lines', 'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at'],
    searchColumns: ['item_code', 'status', 'bom_version'],
    filterColumns: ['item_code', 'status', 'bom_version', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'item_code', 'status'],
    createSchema: zod.bomCreateSchema,
    updateSchema: zod.bomUpdateSchema,
  };

  const bomLineConfig = {
    subject: 'BillOfMaterial' as const,
    table: 'bom_lines',
    columns: [
      'id', 'bom_id', 'line_no', 'component_item_code', 'component_item_name',
      'category', 'quantity_per_unit', 'uom', 'scrap_pct', 'is_critical',
      'notes', 'version', 'plant_id', 'created_at', 'updated_at',
    ],
    searchColumns: ['component_item_code', 'component_item_name', 'category'],
    filterColumns: ['bom_id', 'component_item_code', 'category', 'is_critical', 'plant_id'],
    sortAllowlist: ['line_no', 'created_at', 'updated_at', 'component_item_code'],
    createSchema: zod.bomLineCreateSchema,
    updateSchema: zod.bomLineUpdateSchema,
  };

  // ENG-N1 (intentional legacy alias): the frontend calls both
  // `/bill-of-materials` and the shorter `/boms` for the same BOM resource.
  // Both forms are load-bearing — do NOT collapse them without a coordinated
  // frontend migration.
  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildEngineeringActionsApp())
    .route('/', registerResourceRoutesHono('/bill-of-materials', bomConfig))
    .route('/', registerResourceRoutesHono('/boms', bomConfig))
    .route('/', registerResourceRoutesHono('/bom-lines', bomLineConfig));
}
