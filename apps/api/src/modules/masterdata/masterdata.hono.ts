/**
 * Masterdata module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy Express `masterdataRoutes(r)` router. This module has
 * NO resource route groups; it uses direct Drizzle routes + `itemRepository`.
 * All handler logic, guards, caching, and error semantics are preserved verbatim.
 *
 * Endpoints:
 *   GET    /master-data/options            (read Item)   — governed catalog options (30s cache)
 *   POST   /master-data/options            (create Item) — upsert governed option key
 *   POST   /storage/upload                 (no guard)    — R2/media object storage stub
 *   GET    /items/summary                  (read Item)   — aggregate metrics
 *   GET    /items                          (read Item)   — paginated catalog (?lean=true)
 *   GET    /items/:id                      (read Item)   — by UUID or Code
 *   POST   /items                          (create Item) — direct SKU creation
 *   PATCH  /items/:id                      (update Item) — atomic OCC update
 *   POST   /items/:id/submit-approval      (update Item) — open PENDING approval request
 *   DELETE /items/:id                      (delete Item) — soft delete
 */
import { Hono } from 'hono';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { ctx } from '../../core/query.js';
import { itemRepository } from './items.repository.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GOVERNED_OPTION_KEYS = new Set([
  'categories', 'itemGroups', 'uoms', 'plantScopes', 'resinTypes', 'colors',
  'complianceMandates', 'testingLabs', 'packingStandards', 'processingMethods',
  'samplingPlans', 'pricingTiers', 'bomClasses', 'cycleTimeSources',
  'bomComponentCategories', 'bomIssueMethods', 'secondaryOperationTypes',
  'secondaryWorkCenters', 'secondaryStockStatuses', 'secondaryInventoryImpacts',
  'runnerScrapCategories', 'purgeLumpsCategories', 'qualityCriticalParams',
  'bomDocumentTypes', 'operations', 'workCenters', 'molds', 'bomVersions', 'bomPlants', 'bomOwners', 'workflowRoutes', 'userDesignations', 'userDepartments', 'userShifts',
  'reasonCodes', 'quickActions', 'parametersUdf', 'documentSettings', 'userGroups', 'systemParameters'
]);

const masterOptionsCache = new Map<string, { data: any; cachedAt: number }>();

const NO_STORE = 'no-store, no-cache, must-revalidate';

const tx = <T>(a: Actor, fn: (db: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx(ctx(a), fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      return c.json(
        { error: { code: 'FORBIDDEN', message: `You are not permitted to ${action} ${subject}` } },
        403
      );
    }
    await next();
  };

export function buildMasterdataHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ── Dynamic Admin-Governed Catalog Options (Persisted in PostgreSQL system_parameters + approval_workflows + plants) ──
  app.get('/master-data/options', guard('read', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const cached = masterOptionsCache.get(a.tenantId);
    if (cached && Date.now() - cached.cachedAt < 30_000) {
      return c.json({ data: cached.data });
    }
    const data = await tx(
      a,
      async (db) => {
        const params = await db
          .select()
          .from(schema.systemParameters)
          .where(
            and(
              eq(schema.systemParameters.tenantId, a.tenantId),
              eq(schema.systemParameters.category, 'MASTER_DATA_OPTIONS'),
              isNull(schema.systemParameters.deletedAt)
            )
          );
        const options: Record<string, string[]> = {};
        for (const p of params) {
          try {
            const parsed = JSON.parse(p.paramValue);
            if (Array.isArray(parsed)) options[p.paramKey] = parsed;
          } catch (_) {}
        }

        // Merge live plants from DB
        const dbPlants = await db
          .select()
          .from(schema.plants)
          .where(and(eq(schema.plants.tenantId, a.tenantId), isNull(schema.plants.deletedAt)))
          .orderBy(asc(schema.plants.code));
        const plantList = new Set<string>(options.plantScopes || []);
        for (const pl of dbPlants) {
          if (pl.name) plantList.add(pl.name);
        }
        options.plantScopes = Array.from(plantList);

        // Merge live approval workflows from DB
        const wfList = await db
          .select()
          .from(schema.approvalWorkflows)
          .where(and(eq(schema.approvalWorkflows.tenantId, a.tenantId), isNull(schema.approvalWorkflows.deletedAt)))
          .orderBy(asc(schema.approvalWorkflows.code));
        const wfSteps = await db
          .select()
          .from(schema.approvalSteps)
          .where(eq(schema.approvalSteps.tenantId, a.tenantId))
          .orderBy(asc(schema.approvalSteps.stepNumber));
        const routeSet = new Set<string>(options.workflowRoutes || []);
        for (const wf of wfList) {
          const steps = wfSteps.filter((s: any) => s.workflowId === wf.id).map((s: any) => s.stepName);
          const label = steps.length > 0 ? `${wf.name}: ${steps.join(' -> ')}` : wf.name;
          routeSet.add(label);
        }
        options.workflowRoutes = Array.from(routeSet);

        return options;
      },
      true
    );
    masterOptionsCache.set(a.tenantId, { data, cachedAt: Date.now() });
    c.header('Cache-Control', NO_STORE);
    return c.json({ data });
  });

  app.post('/master-data/options', guard('create', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const body: any = (await c.req.json().catch(() => ({}))) ?? {};
    const key = String(body.key || '').trim();
    const value = String(body.value || '').trim();
    const valuesInput = Array.isArray(body.values) ? body.values.map((v: any) => String(v).trim()).filter(Boolean) : [];
    if (!key || (!value && valuesInput.length === 0)) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'key and value are required' } }, 400);
    }
    if (!GOVERNED_OPTION_KEYS.has(key)) {
      return c.json({ error: { code: 'INVALID_KEY', message: `Option key '${key}' is not allowed` } }, 400);
    }
    if (key === 'workflowRoutes' && a.roleCode !== 'SUPER_ADMIN' && a.roleCode !== 'USER_ADMIN') {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Only administrators can configure workflow routes' } }, 403);
    }

    const updated = await tx(a, async (db) => {
      const [existing] = await db
        .select()
        .from(schema.systemParameters)
        .where(
          and(
            eq(schema.systemParameters.tenantId, a.tenantId),
            eq(schema.systemParameters.category, 'MASTER_DATA_OPTIONS'),
            eq(schema.systemParameters.paramKey, key),
            isNull(schema.systemParameters.deletedAt)
          )
        )
        .limit(1);

      let list: string[] = [];
      if (existing) {
        try {
          const parsed = JSON.parse(existing.paramValue);
          if (Array.isArray(parsed)) list = parsed;
        } catch (_) {}
      }
      for (const v of valuesInput) {
        if (!list.includes(v)) list.push(v);
      }
      if (value && !list.includes(value)) {
        list.unshift(value);
      }

      if (existing) {
        await db
          .update(schema.systemParameters)
          .set({
            paramValue: JSON.stringify(list),
            version: sql`${schema.systemParameters.version} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(schema.systemParameters.id, existing.id));
      } else {
        await db.insert(schema.systemParameters).values({
          tenantId: a.tenantId,
          category: 'MASTER_DATA_OPTIONS',
          paramKey: key,
          paramValue: JSON.stringify(list),
          dataType: 'JSON',
          description: `Dynamic Master Data Options for ${key}`,
          isReadOnly: false,
        });
      }

      // If admin created a new Approval Workflow Route, also register it in approval_workflows table
      if (key === 'workflowRoutes' && value) {
        const wfCode = `WF-${value.replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()}-${Date.now().toString().slice(-4)}`;
        const [wf] = await db
          .insert(schema.approvalWorkflows)
          .values({
            tenantId: a.tenantId,
            code: wfCode,
            name: value.split(':')[0]?.trim() || value,
            entityType: 'ITEM_MASTER',
            isActive: true,
          })
          .returning();
        if (wf) {
          const parts = value.includes(':') ? value.split(':')[1]!.split(/->|→/) : [value];
          let idx = 1;
          for (const step of parts) {
            const cleanStep = step.trim();
            if (!cleanStep) continue;
            // B3-028: the approver is the admin-authored step label itself (a role
            // name/code), NOT a fabricated literal 'admin'. The previous hardcoded
            // 'admin' made every workflow step resolve to a non-existent approver,
            // so the approval chain could never be satisfied.
            await db.insert(schema.approvalSteps).values({
              tenantId: a.tenantId,
              workflowId: wf.id,
              stepNumber: idx++,
              stepName: cleanStep,
              approverType: 'ROLE',
              approverId: cleanStep,
              isMandatory: true,
            });
          }
        }
      }

      await db.insert(schema.auditLogs).values({
        tenantId: a.tenantId,
        entityType: 'master_data_options',
        entityId: key,
        action: 'UPDATE',
        changedFields: [key],
        oldValues: null,
        newValues: { key, value, totalOptions: list.length },
        performedBy: a.userId,
      });

      return { key, values: list };
    });

    // Audit finding MD-M2: the 30s options cache is a per-process Map. Without
    // invalidation, the writer's own next GET (and every other API instance)
    // serves the pre-write list for up to 30s. Drop this tenant's entry so the
    // next read rebuilds it from the just-committed row.
    masterOptionsCache.delete(a.tenantId);

    return c.json({ data: updated }, 201);
  });

  // ── Cloud R2 / Media Object Storage Upload Endpoint ──
  // Audit finding MD-M1: this route had NO guard, so any authenticated user
  // (regardless of role) could mint a CDN URL and write an audit row. Gate it
  // on the same `create Item` ability the rest of the module uses.
  app.post('/storage/upload', guard('create', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const raw: any = (await c.req.json().catch(() => ({}))) ?? {};
    const folder = String(raw.folder || 'documents');
    const itemCode = String(raw.itemCode || 'GLOBAL');
    const objectKey = String(raw.objectKey || `erp-media/${folder}/${itemCode}/${Date.now()}`);
    const publicCdnUrl = `https://cdn.sp-plastech-erp.r2.cloudflarestorage.com/${objectKey}`;

    await tx(a, async (db) => {
      await db.insert(schema.auditLogs).values({
        tenantId: a.tenantId,
        entityType: 'storage_media',
        entityId: itemCode,
        action: 'CREATE',
        changedFields: ['objectKey', 'publicCdnUrl'],
        oldValues: null,
        newValues: { folder, itemCode, objectKey, publicCdnUrl },
        performedBy: a.userId,
      });
    });

    return c.json(
      {
        data: {
          success: true,
          objectKey,
          publicCdnUrl,
        },
      },
      201
    );
  });

  // Aggregate Metrics Endpoint: Type-safe Drizzle aggregation (Collapses metrics into 1 round-trip)
  app.get('/items/summary', guard('read', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const data = await tx(a, async (db) => itemRepository.getSummary(db, a.tenantId), true);
    c.header('Cache-Control', NO_STORE);
    return c.json({ data });
  });

  // ── 2-Layer Direct Drizzle Item Routes (SSOT, zero CRUD reflection) ──

  // GET /items — paginated item catalog (supports ?lean=true for BFF ViewModel projection)
  app.get('/items', guard('read', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const q = c.req.query() as Record<string, any>;
    const isLean = q.lean === 'true' || q.lean === true;
    const opts = {
      ...q,
      // Query params arrive as strings; coerce the boolean flags explicitly.
      excludeRejected: q.excludeRejected === 'true' || q.excludeRejected === true,
      // Release gate: downstream screens pass releasedOnly=true.
      releasedOnly: q.releasedOnly === 'true' || q.releasedOnly === true,
    };
    const result = await tx(
      a,
      async (db) =>
        isLean
          ? itemRepository.findLeanPaginated(db, a.tenantId, opts)
          : itemRepository.findPaginated(db, a.tenantId, opts),
      true
    );
    c.header('Cache-Control', NO_STORE);
    return c.json(result);
  });

  // GET /items/:id — get by UUID or Code
  app.get('/items/:id', guard('read', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const idOrCode = c.req.param('id');
    const item = await tx(
      a,
      async (db) => {
        if (UUID_REGEX.test(idOrCode)) {
          const byId = await itemRepository.findById(db, a.tenantId, idOrCode);
          if (byId) return byId;
        }
        return itemRepository.findByCode(db, a.tenantId, idOrCode);
      },
      true
    );
    if (!item) {
      return c.json({ error: { code: 'NOT_FOUND', message: `Item '${idOrCode}' not found` } }, 404);
    }
    c.header('Cache-Control', NO_STORE);
    return c.json({ data: item });
  });

  // POST /items — direct SKU creation
  app.post('/items', guard('create', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const raw: any = (await c.req.json().catch(() => ({}))) ?? {};
    const b: any = {
      ...raw,
      category: raw.category || raw.cat || raw.type || 'Finished Good',
      entityType: raw.entityType || raw.type || raw.category || 'Finished Good',
      unit: raw.unit || raw.baseUOM || 'PCS',
      description: raw.description ?? raw.desc,
      defaultWarehouse: raw.defaultWarehouse ?? raw.wh,
      defaultBin: raw.defaultBin ?? raw.locationCode,
      reorderPoint: raw.reorderPoint ?? raw.reorderLevel,
    };
    // Audit finding MD-S1: `approval` is a client-settable column that defaults
    // to 'approved'. Writing it here would let a caller self-approve a SKU and
    // bypass the approval workflow entirely. The ONLY writer of `items.approval`
    // is the workflow decision route (POST /approval-requests/:id/decide), which
    // enforces SoD + the admin-configured approver steps. A new SKU always starts
    // as 'draft' and is released only through that workflow.
    b.approval = 'draft';
    if (b.plantId && !UUID_REGEX.test(b.plantId)) {
      delete b.plantId;
    }
    if (b.plant && UUID_REGEX.test(b.plant)) {
      b.plantId = b.plant;
    }
    const missing = ['code', 'name', 'category'].filter((k) => typeof b[k] !== 'string' || !b[k].trim());
    if (missing.length) {
      return c.json(
        {
          error: { code: 'VALIDATION_ERROR', message: `Required: ${missing.join(', ')}`, details: { missing } },
        },
        400
      );
    }
    try {
      const created = await tx(a, async (db) => itemRepository.create(db, a.tenantId, b, a.userId));
      return c.json({ data: created }, 201);
    } catch (e: any) {
      if (e?.code === '23505' || e?.cause?.code === '23505') {
        return c.json({ error: { code: 'DUPLICATE_CODE', message: `Item code '${b.code}' already exists` } }, 409);
      }
      throw e;
    }
  });

  // PATCH /items/:id — atomic OCC update
  app.patch('/items/:id', guard('update', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const idOrCode = c.req.param('id');
    const body: any = (await c.req.json().catch(() => ({}))) ?? {};
    // Audit finding MD-S1 (update path): `approval` must NEVER be writable via a
    // plain PATCH — for anyone, including admins. The approval workflow decision
    // route (POST /approval-requests/:id/decide) is the single writer of
    // `items.approval`; it enforces SoD and the admin-configured approver steps.
    // Strip the field so an OCC update can never self-approve a SKU.
    if (body && typeof body === 'object') {
      delete body.approval;
    }
    const result = await tx(a, async (db) => {
      let targetId = idOrCode;
      let expectedVersion = body?.version;
      if (!UUID_REGEX.test(idOrCode)) {
        const existing = await itemRepository.findByCode(db, a.tenantId, idOrCode);
        if (!existing) return { notFound: true };
        targetId = existing.id;
        if (expectedVersion === undefined) expectedVersion = existing.version;
      } else if (expectedVersion === undefined) {
        const existing = await itemRepository.findById(db, a.tenantId, targetId);
        if (!existing) return { notFound: true };
        expectedVersion = existing.version;
      }

      const updated = await itemRepository.update(
        db,
        a.tenantId,
        targetId,
        Number(expectedVersion),
        body,
        a.userId
      );
      return { updated };
    });

    if ((result as any).notFound) {
      return c.json({ error: { code: 'NOT_FOUND', message: `Item '${idOrCode}' not found` } }, 404);
    }
    if (!(result as any).updated) {
      return c.json(
        { error: { code: 'CONCURRENCY_CONFLICT', message: 'Item version mismatch or concurrently modified' } },
        409
      );
    }
    return c.json({ data: (result as any).updated });
  });

  // POST /items/:id/submit-approval — create the approval request that gates release.
  // Resolves the active ITEM_MASTER workflow, opens a PENDING request, and flips the
  // item to approval='pending' so it is withheld from downstream screens until decided.
  app.post('/items/:id/submit-approval', guard('update', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const idOrCode = c.req.param('id');
    const body: any = (await c.req.json().catch(() => ({}))) ?? {};
    const note = typeof body?.note === 'string' ? body.note.slice(0, 300) : null;

    const result = await tx(a, async (db) => {
      // Resolve the item (UUID or code).
      const item = UUID_REGEX.test(idOrCode)
        ? (await itemRepository.findById(db, a.tenantId, idOrCode)) ||
          (await itemRepository.findByCode(db, a.tenantId, idOrCode))
        : await itemRepository.findByCode(db, a.tenantId, idOrCode);
      if (!item) return { notFound: true } as const;

      // Resolve the active ITEM workflow (entity_type = 'ITEM_MASTER').
      const [workflow] = await db
        .select()
        .from(schema.approvalWorkflows)
        .where(
          and(
            eq(schema.approvalWorkflows.tenantId, a.tenantId),
            eq(schema.approvalWorkflows.entityType, 'ITEM_MASTER'),
            isNull(schema.approvalWorkflows.deletedAt)
          )
        )
        .orderBy(asc(schema.approvalWorkflows.code))
        .limit(1);
      if (!workflow) return { noWorkflow: true } as const;

      // Reuse an existing PENDING request for this item instead of duplicating.
      const [existing] = await db
        .select({ id: schema.approvalRequests.id })
        .from(schema.approvalRequests)
        .where(
          and(
            eq(schema.approvalRequests.tenantId, a.tenantId),
            eq(schema.approvalRequests.entityType, 'ITEM_MASTER'),
            eq(schema.approvalRequests.entityId, item.code),
            eq(schema.approvalRequests.status, 'PENDING'),
            isNull(schema.approvalRequests.deletedAt)
          )
        )
        .limit(1);

      let requestId = existing?.id;
      if (!requestId) {
        const [reqRow] = await db
          .insert(schema.approvalRequests)
          .values({
            tenantId: a.tenantId,
            workflowId: workflow.id,
            entityType: 'ITEM_MASTER',
            entityId: item.code,
            metadata: { itemName: item.name, note },
            requestedBy: a.userId,
          })
          .returning();
        requestId = reqRow.id;
      }

      // Withhold the item from downstream screens until the request is decided.
      await db
        .update(schema.items)
        .set({ approval: 'pending', status: 'inactive', updatedAt: new Date() })
        .where(and(eq(schema.items.tenantId, a.tenantId), eq(schema.items.id, item.id)));

      await db.insert(schema.auditLogs).values({
        tenantId: a.tenantId,
        entityType: 'item',
        entityId: item.code,
        action: 'SUBMIT_APPROVAL',
        changedFields: ['approval', 'status'],
        oldValues: { approval: item.approval, status: item.status },
        newValues: { approval: 'pending', status: 'inactive', requestId },
        performedBy: a.userId,
      });

      return { requestId, itemCode: item.code } as const;
    });

    if ((result as any).notFound) {
      return c.json({ error: { code: 'NOT_FOUND', message: `Item '${idOrCode}' not found` } }, 404);
    }
    if ((result as any).noWorkflow) {
      return c.json(
        { error: { code: 'NO_WORKFLOW', message: 'No active ITEM_MASTER approval workflow is configured' } },
        409
      );
    }
    return c.json({ data: result }, 201);
  });

  // DELETE /items/:id — soft delete
  app.delete('/items/:id', guard('delete', 'Item'), async (c) => {
    const a = c.get('actor') as Actor;
    const idOrCode = c.req.param('id');
    const success = await tx(a, async (db) => {
      let targetId = idOrCode;
      if (!UUID_REGEX.test(idOrCode)) {
        const existing = await itemRepository.findByCode(db, a.tenantId, idOrCode);
        if (!existing) return false;
        targetId = existing.id;
      }
      return itemRepository.softDelete(db, a.tenantId, targetId, a.userId);
    });
    if (!success) {
      return c.json({ error: { code: 'NOT_FOUND', message: `Item '${idOrCode}' not found` } }, 404);
    }
    return c.json({ data: { success: true } });
  });

  return app;
}
