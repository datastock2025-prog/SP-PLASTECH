/**
 * §1G Rule #16.1 — Quality native chained Hono sub-app.
 *
 * Migrated off the legacy `createRouter` wrapper (`modules/quality/routes.ts`) onto a
 * native chained Hono sub-app so `hc<AppType>` can infer its route types on the
 * frontend (Rule #16). Same URLs as the legacy `qualityRoutes(r)` registration, so the
 * frontend keeps working unchanged.
 *
 * Endpoints (identical to the legacy module):
 *   /qc-inspections, /qc_inspections, /ncrs  (QC inspections — 3 aliases)
 *   /qc-capas, /qc-coas, /qc-inspection-plans (resource routes)
 *   POST /qc-inspections/:id/disposition (OCC-safe transition)
 */
import { z } from 'zod';
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { auditLogs, qcInspections } from '../../schema/business.js';
import * as zod from '../../schema/zod.js';
import { findOne, insertRow, listPage, softDelete, updateRow, withIdempotency, enqueueOutbox, type ScopedTable } from '../../core/query.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const table = qcInspections as unknown as ScopedTable;
const SUBJECT = 'InspectionPlan' as const;
const COLUMNS = [
  'id', 'tenant_id', 'plant_id', 'inspection_no', 'doc_type', 'doc_id', 'item_code',
  'lot_number', 'inspected_qty', 'sample_size', 'accepted_qty', 'rejected_qty',
  'disposition', 'defects', 'inspector_id', 'notes', 'version', 'created_at', 'updated_at',
];
const LIST = {
  columns: COLUMNS,
  searchable: ['inspection_no', 'doc_id', 'item_code', 'lot_number', 'disposition'],
  sortable: ['created_at', 'updated_at', 'inspection_no', 'inspected_qty'],
  plantScoped: true,
};
const ROW = { naturalKey: 'inspection_no', plantScoped: true };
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

/**
 * Build the QC-inspections sub-app for one base path (the legacy `mount()` served
 * three aliases: /qc-inspections, /qc_inspections, /ncrs).
 */
function buildInspectionsApp(base: string) {
  const app = new Hono<{ Variables: { actor: Actor } }>();
  const parseId = (c: any) => z.string().trim().min(1).parse(c.req.param('id'));

  app
    .get(base, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const out = await tx(a, (db) => listPage(db, table, a, c.req.query(), LIST), true);
      c.header('Cache-Control', NO_STORE);
      return c.json(out);
    })
    .get(`${base}/:id`, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const data = await tx(a, (db) => findOne(db, table, a, parseId(c), COLUMNS, ROW), true);
      c.header('Cache-Control', NO_STORE);
      return c.json({ data });
    })
    .post(base, guard('create'), zValidator('json', zod.insertQcInspectionSchema as any), async (c) => {
      const a = c.get('actor') as Actor;
      const body = c.req.valid('json' as never) as Record<string, unknown>;
      const key = c.req.header('idempotency-key');
      const out = await tx(a, (db) =>
        withIdempotency(db, a, key, body, async () => ({
          data: await insertRow(db, table, a, body, COLUMNS, { plantScoped: true }),
        })));
      c.header('X-Invalidate', 'qc_inspections');
      if (out.replay) c.header('X-Cache', 'IDEMPOTENT-HIT');
      return c.json(out.data, out.replay ? 200 : 201);
    })
    .patch(`${base}/:id`, guard('update'), zValidator('json', zod.updateQcInspectionSchema as any), async (c) => {
      const a = c.get('actor') as Actor;
      const body = c.req.valid('json' as never) as Record<string, unknown>;
      // Audit finding QF-S2: unlike the resource helper, this PATCH did not strip
      // immutable fields — a client could PATCH `tenant_id`/`deleted_at`/`created_at`.
      const IMMUTABLE = ['id', 'tenantId', 'tenant_id', 'deletedAt', 'deleted_at', 'createdAt', 'created_at'];
      for (const k of IMMUTABLE) delete body[k];
      const data = await tx(a, (db) => updateRow(db, table, a, parseId(c), body, COLUMNS, ROW));
      c.header('X-Invalidate', 'qc_inspections');
      return c.json({ data });
    })
    .delete(`${base}/:id`, guard('delete'), async (c) => {
      const a = c.get('actor') as Actor;
      await tx(a, (db) => softDelete(db, table, a, parseId(c), ROW));
      c.header('X-Invalidate', 'qc_inspections');
      return c.body(null, 204);
    })
    .get(`${base}/:id/history`, guard('read'), async (c) => {
      const a = c.get('actor') as Actor;
      const data = await tx(a, async (db) => {
        const row = await findOne(db, table, a, parseId(c), ['id'], ROW);
        return db
          .select({
            id: auditLogs.id, action: auditLogs.action, changed_fields: auditLogs.changedFields,
            old_values: auditLogs.oldValues, new_values: auditLogs.newValues,
            performed_by: auditLogs.performedBy, performed_at: auditLogs.performedAt, ip_address: auditLogs.ipAddress,
          })
          .from(auditLogs)
          .where(and(eq(auditLogs.tenantId, a.tenantId), eq(auditLogs.entityType, 'qc_inspections'), eq(auditLogs.entityId, String(row.id))))
          .orderBy(desc(auditLogs.performedAt))
          .limit(50);
      }, true);
      return c.json({ data });
    });

  return app;
}

/**
 * Build the Quality sub-app. `auth` is injected so the session bridge can resolve the
 * actor from the session cookie (same logic as the legacy `requireSession`).
 */
export function buildQualityHonoApp(auth: Auth) {
  return new Hono()
    .use('*', honoSession(auth))
    // QC inspections — three legacy aliases, each a full CRUD + history sub-app.
    .route('/', buildInspectionsApp('/qc-inspections'))
    .route('/', buildInspectionsApp('/qc_inspections'))
    .route('/', buildInspectionsApp('/ncrs'))
    // Resource routes (1:1 swap from registerResourceRoutes).
    .route('/', registerResourceRoutesHono('/qc-capas', {
      subject: 'Capa',
      table: 'qc_capas',
      columns: [
        'id', 'capa_number', 'source', 'source_ref', 'type', 'problem', 'owner',
        'priority', 'due_date', 'stage', 'actions', 'effectiveness', 'history',
        'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
      ],
      searchColumns: ['capa_number', 'problem', 'owner', 'source_ref'],
      filterColumns: ['stage', 'type', 'priority', 'owner'],
      sortAllowlist: ['created_at', 'updated_at', 'capa_number', 'due_date', 'priority'],
      createSchema: zod.insertCapaSchema,
      updateSchema: zod.updateCapaSchema,
    }))
    .route('/', registerResourceRoutesHono('/qc-coas', {
      subject: 'Coa',
      table: 'qc_coas',
      columns: [
        'id', 'coa_number', 'product', 'item_code', 'lot', 'mfg_date', 'expiry_date',
        'qty', 'source', 'status', 'approved_by', 'date', 'tests',
        'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
      ],
      searchColumns: ['coa_number', 'product', 'item_code', 'lot'],
      filterColumns: ['status', 'source', 'item_code'],
      sortAllowlist: ['created_at', 'updated_at', 'coa_number', 'date'],
      createSchema: zod.insertCoaSchema,
      updateSchema: zod.updateCoaSchema,
    }))
    .route('/', registerResourceRoutesHono('/qc-inspection-plans', {
      subject: 'InspectionPlan',
      table: 'inspection_plans',
      columns: [
        'id', 'plan_number', 'name', 'type', 'item', 'rev', 'status', 'effective_date',
        'last_used', 'sampling', 'params',
        'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
      ],
      searchColumns: ['plan_number', 'name', 'item'],
      filterColumns: ['type', 'status', 'item'],
      sortAllowlist: ['created_at', 'updated_at', 'plan_number', 'name', 'effective_date'],
      createSchema: zod.insertInspectionPlanSchema,
      updateSchema: zod.updateInspectionPlanSchema,
    }))
    // Disposition transition (OCC-safe via updateRow; audit comes from the DB trigger).
    .route('/', buildDispositionApp());
}

/** Disposition transition sub-app (typed so `c.get('actor')` resolves). */
function buildDispositionApp() {
  /**
   * Audit finding QF-M1: the disposition transition is a Tier-1 quality/stock
   * mutation (it emits `QC_COMPLETED`, which Warehouse consumes to release or hold
   * the inspected lot) but had NO incoming idempotency — a retried POST re-emitted
   * the event and re-wrote the disposition. It now carries `idempotencyMiddleware()`.
   *
   * Audit finding QF-M2: the handler read `cur` then called `updateRow` with the
   * just-read `version`, so the OCC check was a no-op against concurrent writers
   * (both read the same version, both passed) — two concurrent dispositions could
   * both write and both emit `QC_COMPLETED`. It now takes a `FOR UPDATE` row lock
   * and asserts the inspection is not already dispositioned.
   */
  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/qc-inspections/:id/disposition', idempotencyMiddleware(), guard('update'), zValidator('json', z.object({
      disposition: z.enum(['ACCEPTED', 'REJECTED', 'QUARANTINE', 'REWORK']),
      notes: z.string().trim().optional(),
    })), async (c) => {
      const a = c.get('actor') as Actor;
      const id = z.string().trim().min(1).parse(c.req.param('id'));
      const body = c.req.valid('json' as never) as { disposition: string; notes?: string };
      const data = await tx(a, async (db) => {
        // QF-M2: lock the inspection row so concurrent dispositions serialise.
        const [cur] = await db
          .select({ id: qcInspections.id, version: qcInspections.version, notes: qcInspections.notes, disposition: qcInspections.disposition })
          .from(qcInspections)
          .where(and(eq(qcInspections.id, id), eq(qcInspections.tenantId, a.tenantId), isNull(qcInspections.deletedAt)))
          .limit(1)
          .for('update');
        if (!cur) throw new AppError(404, 'NOT_FOUND', 'Inspection not found');
        // QF-M2: an inspection that already carries a disposition cannot be re-dispositioned.
        if (cur.disposition && cur.disposition !== 'PENDING') {
          throw new AppError(409, 'INVALID_STATE', `Inspection is already ${cur.disposition}`);
        }
        const updated = await updateRow(db, table, a, String(cur.id), {
          disposition: body.disposition,
          notes: body.notes ?? cur.notes,
          version: cur.version,
        }, COLUMNS, ROW);
        // §1P.3 — Transactional Outbox: emit QC_COMPLETED in the SAME transaction as
        // the disposition write. Warehouse consumes it to release (ACCEPTED) or hold
        // (QUARANTINE/REJECTED/REWORK) the inspected lot. A rolled-back disposition
        // never emits one.
        await enqueueOutbox(db, a, {
          eventType: 'QC_COMPLETED',
          aggregateId: String((updated as any).id ?? cur.id),
          payload: {
            inspectionId: String((updated as any).id ?? cur.id),
            inspectionNo: (updated as any).inspection_no ?? (updated as any).inspectionNo ?? null,
            itemCode: (updated as any).item_code ?? (updated as any).itemCode ?? null,
            lotNumber: (updated as any).lot_number ?? (updated as any).lotNumber ?? null,
            disposition: body.disposition,
            acceptedQty: (updated as any).accepted_qty ?? (updated as any).acceptedQty ?? null,
            rejectedQty: (updated as any).rejected_qty ?? (updated as any).rejectedQty ?? null,
            plantId: a.activePlantId || null,
          },
        });
        return updated;
      });
      c.header('X-Invalidate', 'qc_inspections');
      return c.json({ data });
    });
}
