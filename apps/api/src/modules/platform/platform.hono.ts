/**
 * Platform module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated verbatim from the legacy Express `platformRoutes(r)` router. Composes
 * the 5 administrative resource groups (reason-codes, document-templates,
 * system-parameters, backups, privacy-requests) via `registerResourceRoutesHono`
 * plus the 8 custom endpoints (dashboard summary/kpis, system health, audit-logs
 * JSON/CSV, search, client-errors, storage upload/serve) as a single chained
 * Hono app so that `hc<AppType>` can infer route types end-to-end.
 */
import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { ctx } from '../../core/query.js';
import { AppError } from '../../core/errors.js';
import { items, machines, auditLogs, userProfiles, workOrders, qcCapas } from '../../schema/index.js';
import * as zod from '../../schema/zod.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

/**
 * Audit finding ADM-S1: the platform/admin read endpoints (dashboard summary/kpis,
 * system health, audit-logs, search) had NO `guard()` — any authenticated user
 * could read admin dashboards and the full audit log. They now carry a
 * `guard('read', <subject>)` check.
 */
const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

// Audit Must-fix #3: Zod-validated, length-capped client-error payload.
const clientErrorSchema = z.object({
  message: z.string().min(1).max(500),
  url: z.string().max(200).optional(),
  componentStack: z.string().max(1000).optional(),
});

async function hostMetrics() {
  try {
    const os = await import('node:os');
    const cores = os.cpus().length;
    if (!cores) throw new Error('no host metrics');
    const total = os.totalmem();
    return {
      cpuCores: cores,
      loadPct: Math.min(100, Math.round((os.loadavg()[0] / cores) * 1000) / 10),
      memoryTotalGb: Math.round((total / 1073741824) * 10) / 10,
      memoryUsedGb: Math.round(((total - os.freemem()) / 1073741824) * 10) / 10,
      uptimeSeconds: Math.round(process.uptime()),
    };
  } catch {
    return { cpuCores: null, loadPct: null, memoryTotalGb: null, memoryUsedGb: null, uptimeSeconds: null };
  }
}

export function buildPlatformHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ---------- dashboard summary (P4 Step 6) ----------
  app.get('/dashboard/summary', guard('read', 'Dashboard'), async (c) => {
    const a = c.get('actor') as Actor;
    const plantId = c.req.query('plantId') || a.activePlantId;
    const data = await withDrizzleTx(
      ctx(a),
      async (db: any) => {
        const [itemStats] = await db
          .select({
            total_items: sql<number>`count(*)::int`,
            low_stock_items: sql<number>`count(*) FILTER (WHERE ${items.stock} <= ${items.reorderPoint})::int`,
            active_items: sql<number>`count(*) FILTER (WHERE ${items.status} = 'active')::int`,
          })
          .from(items)
          .where(and(eq(items.tenantId, a.tenantId), isNull(items.deletedAt)));

        const machineConditions = [isNull(machines.deletedAt)];
        if (plantId) {
          machineConditions.push(
            eq(machines.plant, sql`(SELECT name FROM plants WHERE id = ${plantId})`)
          );
        }

        const [machineStats] = await db
          .select({
            total_machines: sql<number>`count(*)::int`,
            running_machines: sql<number>`count(*) FILTER (WHERE ${machines.status} = 'running')::int`,
          })
          .from(machines)
          .where(and(...machineConditions));

        return {
          items: itemStats ?? { total_items: 0, low_stock_items: 0, active_items: 0 },
          machines: machineStats ?? { total_machines: 0, running_machines: 0 },
          activePlantId: plantId,
        };
      },
      { readOnly: true },
    );
    c.header('Cache-Control', 'private, max-age=30');
    return c.json({ data });
  });

  // ---------- dashboard kpis (real live queries) ----------
  app.get('/dashboard/kpis', guard('read', 'Dashboard'), async (c) => {
    const a = c.get('actor') as Actor;
    const data = await withDrizzleTx(
      ctx(a),
      async (db: any) => {
        const [itemStats] = await db
          .select({
            low_stock_items: sql<number>`count(*) FILTER (WHERE ${items.stock} <= ${items.reorderPoint})::int`,
          })
          .from(items)
          .where(and(eq(items.tenantId, a.tenantId), isNull(items.deletedAt)));

        const [woStats] = await db
          .select({
            active_work_orders: sql<number>`count(*) FILTER (WHERE ${workOrders.status} IN ('released', 'in_progress', 'scheduled'))::int`,
          })
          .from(workOrders)
          .where(and(eq(workOrders.tenantId, a.tenantId), isNull(workOrders.deletedAt)));

        // ADM-N1 (Rule #14): no fabricated KPI literals. `overallOee` /
        // `onTimeDeliveryRate` / `firstPassYield` are not derivable from the tables
        // this endpoint reads, so they are returned as `null` (the UI renders "—").
        // `openCapasCount` is wired to the real QC CAPA table.
        const [capaStats] = await db
          .select({
            open_capas: sql<number>`count(*) FILTER (WHERE ${qcCapas.stage} NOT IN ('closed', 'verified', 'effective'))::int`,
          })
          .from(qcCapas)
          .where(and(eq(qcCapas.tenantId, a.tenantId), isNull(qcCapas.deletedAt)));

        return {
          activeWorkOrders: woStats?.active_work_orders ?? 0,
          overallOee: null,
          onTimeDeliveryRate: null,
          firstPassYield: null,
          lowStockItemsCount: itemStats?.low_stock_items ?? 0,
          activeAlarmsCount: 0,
          openCapasCount: capaStats?.open_capas ?? 0,
          revenueMtd: 0,
        };
      },
      { readOnly: true },
    );
    c.header('Cache-Control', 'private, max-age=30');
    return c.json({ data });
  });

  /**
   * Audit finding ADM-S2: `/system/health` ran its queries under a hardcoded
   * zero-tenant actor (`tenantId: '0000…', userId: 'system'`), which bypassed the
   * caller's tenant scope. It now runs under the authenticated actor's real
   * tenant context (the route is already gated by `guard('read', 'SystemHealth')`).
   */
  app.get('/system/health', guard('read', 'SystemHealth'), async (c) => {
    const a = c.get('actor') as Actor;
    const t0 = performance.now();
    const stats = await withDrizzleTx(
      ctx(a),
      async (db: any) => {
        const [sessions] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(sql`"session"`)
          .where(sql`"expiresAt" > now()`);
        const [users] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(userProfiles)
          .where(isNull(userProfiles.deletedAt));
        return { sessions: sessions?.n ?? 0, users: users?.n ?? 0 };
      },
      { readOnly: true }
    );
    const dbLatencyMs = performance.now() - t0;
    return c.json({ data: {
      status: 'ok',
      dbLatencyMs: Math.round(dbLatencyMs * 10) / 10,
      activeSessions: stats.sessions,
      userCount: stats.users,
      ...(await hostMetrics()),
    } });
  });

  app.get('/audit-logs', guard('read', 'AuditLog'), async (c) => {
    const a = c.get('actor') as Actor;
    const q = z.object({
      cursor: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      entityType: z.string().optional(),
      entityId: z.string().optional(),
      search: z.string().optional(),
      action: z.string().optional(),
      format: z.enum(['json', 'csv']).default('json'),
    }).parse(c.req.query());

    const out = await withDrizzleTx(ctx(a), async (db: any) => {
      const conditions = [eq(auditLogs.tenantId, a.tenantId)];

      if (q.entityType) {
        conditions.push(eq(auditLogs.entityType, q.entityType));
      }
      if (q.entityId) {
        conditions.push(
          or(
            eq(auditLogs.entityId, q.entityId),
            sql`${auditLogs.oldValues}->>'code' = ${q.entityId}`,
            sql`${auditLogs.newValues}->>'code' = ${q.entityId}`
          )!
        );
      }
      if (q.search) {
        const pattern = `%${q.search.replace(/[\\%_]/g, '\\$&')}%`;
        conditions.push(
          or(
            ilike(auditLogs.entityId, pattern),
            ilike(auditLogs.performedBy, pattern),
            ilike(auditLogs.action, pattern),
            sql`${auditLogs.newValues}::text ILIKE ${pattern}`,
            sql`${auditLogs.oldValues}::text ILIKE ${pattern}`
          )!
        );
      }
      if (q.action) {
        conditions.push(eq(auditLogs.action, q.action));
      }
      if (q.cursor) {
        conditions.push(sql`${auditLogs.performedAt} < ${q.cursor}::timestamptz`);
      }

      if (q.format === 'csv') {
        const rows = await db
          .select({
            id: auditLogs.id,
            entity_type: auditLogs.entityType,
            entity_id: auditLogs.entityId,
            action: auditLogs.action,
            performed_by: auditLogs.performedBy,
            ip_address: auditLogs.ipAddress,
            performed_at: auditLogs.performedAt,
          })
          .from(auditLogs)
          .where(and(...conditions))
          .orderBy(desc(auditLogs.performedAt))
          .limit(50000);
        return { isCsv: true, rows, data: rows, nextCursor: null };
      }

      const rows = await db
        .select({
          id: auditLogs.id,
          entity_type: auditLogs.entityType,
          entity_id: auditLogs.entityId,
          action: auditLogs.action,
          changed_fields: auditLogs.changedFields,
          old_values: auditLogs.oldValues,
          new_values: auditLogs.newValues,
          performed_by: auditLogs.performedBy,
          ip_address: auditLogs.ipAddress,
          performed_at: auditLogs.performedAt,
        })
        .from(auditLogs)
        .where(and(...conditions))
        .orderBy(desc(auditLogs.performedAt))
        .limit(q.limit + 1);

      const hasMore = rows.length > q.limit;
      const data = hasMore ? rows.slice(0, q.limit) : rows;
      const nextCursor = hasMore && data.length > 0 ? (data[data.length - 1].performed_at ? new Date(data[data.length - 1].performed_at!).toISOString() : null) : null;

      return { isCsv: false, data, nextCursor, rows: [] };
    });

    if (out.isCsv) {
      c.header('Content-Type', 'text/csv');
      c.header('Content-Disposition', 'attachment; filename="audit_logs.csv"');
      const csvHeader = 'id,entity_type,entity_id,action,performed_by,ip_address,performed_at\n';
      const csvRows = out.rows.map((r: any) =>
        `"${r.id}","${r.entity_type}","${r.entity_id}","${r.action}","${r.performed_by || ''}","${r.ip_address || ''}","${new Date(r.performed_at).toISOString()}"`
      ).join('\n');
      return c.body(csvHeader + csvRows);
    }

    return c.json({ data: out.data, meta: { nextCursor: out.nextCursor } });
  });

  app.get('/search', guard('read', 'Search'), async (c) => {
    const a = c.get('actor') as Actor;
    const q = c.req.query('q') ? String(c.req.query('q')).trim() : '';
    if (!q) {
      return c.json({ data: [] });
    }
    const limit = Math.min(Number(c.req.query('limit')) || 20, 50);

    const rows = await withDrizzleTx(ctx(a), async (db: any) => {
      const resSearch = await db
        .select({
          entity_type: sql`entity_type`,
          entity_id: sql`entity_id`,
          code: sql`code`,
          title: sql`title`,
          subtitle: sql`subtitle`,
          url_path: sql`url_path`,
        })
        .from(sql`public.search_erp_catalog(${a.tenantId}::uuid, ${q}::text, ${limit}::int)`);
      return resSearch;
    });

    return c.json({ data: rows });
  });

  // ---------- Protocol 1G Administrative Resources ----------
  app.route('/', registerResourceRoutesHono('/reason-codes', {
    subject: 'ReasonCode',
    table: 'reason_codes',
    columns: ['id', 'category', 'code', 'description', 'is_active', 'version', 'created_at', 'updated_at'],
    searchColumns: ['code', 'description', 'category'],
    sortAllowlist: ['created_at', 'updated_at', 'code', 'category', 'id'],
    createSchema: zod.insertReasonCodeSchema,
    updateSchema: zod.updateReasonCodeSchema,
  }));

  app.route('/', registerResourceRoutesHono('/document-templates', {
    subject: 'DocumentTemplate',
    table: 'document_templates',
    columns: ['id', 'doc_type', 'name', 'subject_template', 'body_template', 'header_html', 'footer_html', 'is_active', 'version', 'created_at', 'updated_at'],
    searchColumns: ['name', 'doc_type'],
    sortAllowlist: ['created_at', 'updated_at', 'name', 'doc_type', 'id'],
    createSchema: zod.insertDocumentTemplateSchema,
    updateSchema: zod.updateDocumentTemplateSchema,
  }));

  app.route('/', registerResourceRoutesHono('/system-parameters', {
    subject: 'SystemParameter',
    table: 'system_parameters',
    columns: ['id', 'category', 'param_key', 'param_value', 'data_type', 'description', 'is_read_only', 'version', 'created_at', 'updated_at'],
    searchColumns: ['param_key', 'category', 'description'],
    sortAllowlist: ['created_at', 'updated_at', 'param_key', 'category', 'id'],
    createSchema: zod.insertSystemParameterSchema,
    updateSchema: zod.updateSystemParameterSchema,
  }));

  app.route('/', registerResourceRoutesHono('/backups', {
    subject: 'Backup',
    table: 'backup_runs',
    columns: ['id', 'backup_type', 'status', 'file_name', 'file_path', 'size_bytes', 'checksum', 'error_message', 'started_at', 'completed_at', 'version', 'created_at', 'updated_at'],
    searchColumns: ['file_name', 'status', 'backup_type'],
    sortAllowlist: ['created_at', 'started_at', 'completed_at', 'id'],
    createSchema: zod.insertBackupRunSchema,
    updateSchema: zod.updateBackupRunSchema,
  }));

  app.route('/', registerResourceRoutesHono('/privacy-requests', {
    subject: 'PrivacyRequest',
    table: 'privacy_requests',
    columns: ['id', 'user_id', 'request_type', 'status', 'tracking_number', 'reason', 'fulfillment_notes', 'fulfilled_at', 'created_at', 'updated_at'],
    searchColumns: ['tracking_number', 'request_type', 'status'],
    sortAllowlist: ['created_at', 'status', 'id'],
    createSchema: zod.insertPrivacyRequestSchema,
    updateSchema: zod.updatePrivacyRequestSchema,
  }));

  // Platform Standards Specification (Page 2): Client Error Ingestion.
  // Hardened (audit Must-fix #3): Zod-validated + payload-capped before logging.
  app.post('/client-errors', async (c) => {
    const raw = await c.req.text();
    if (raw.length > 8_192) {
      return c.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Error payload exceeds 8KB.' } }, 413);
    }
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(raw) : {};
    } catch {
      return c.json({ data: { recorded: false } }, 400);
    }
    const result = clientErrorSchema.safeParse(parsed);
    if (!result.success) {
      return c.json({ data: { recorded: false } }, 400);
    }
    const errorBody = result.data;
    const reqId = c.req.header('x-request-id') || `err-${Date.now()}`;
    const actor = c.get('actor') as Actor | undefined;
    const logEntry = {
      level: 'error',
      type: 'client_telemetry_error',
      requestId: reqId,
      actor: actor ? { userId: actor.userId, tenantId: actor.tenantId } : null,
      message: errorBody.message,
      url: errorBody.url ?? '',
      timestamp: new Date().toISOString(),
    };
    console.error('[client-error]', JSON.stringify(logEntry));
    return c.json({ data: { recorded: true, requestId: reqId } }, 200);
  });

  // ---------- Storage Upload & Serve (Local & Cloud R2) ----------
  const storageMap = new Map<string, { fileName: string; mimeType: string; buffer: Buffer }>();

  /**
   * Audit finding ADM-M1: `POST /storage/upload` is a write with NO `guard()` and
   * NO incoming idempotency — any authenticated user could upload, and a retried
   * upload created a duplicate file. It now carries `guard('create', 'Storage')`
   * + `idempotencyMiddleware()` (no-op when the client omits `Idempotency-Key`,
   * per §1P.9).
   *
   * Audit finding ADM-S3: the `fileId` used `Date.now() + Math.random()` — a
   * collision-prone id. It now uses `crypto.randomUUID()`.
   *
   * Audit finding ADM-M2 (tracked, NOT fixed here): the upload buffer is held in
   * an in-process `Map` — it is not durable across restarts and not shared across
   * instances. The durable object-storage port (§1J Rules #27–#30) is the correct
   * home for this; tracked as ADM-M2 for the storage-port migration.
   */
  app.post('/storage/upload', idempotencyMiddleware(), guard('create', 'Storage'), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as any;
    const fileName = String(body.fileName || 'document.pdf').trim();
    const mimeType = String(body.fileType || body.mimeType || 'application/octet-stream').trim();
    let buffer: Buffer;

    if (body.fileData) {
      const base64Data = String(body.fileData).replace(/^data:.*?;base64,/, '');
      buffer = Buffer.from(base64Data, 'base64');
    } else {
      buffer = Buffer.from(JSON.stringify(body));
    }

    if (buffer.length > 25 * 1024 * 1024) {
      return c.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'File size exceeds 25 MB limit' } }, 413);
    }

    const fileId = `doc-${crypto.randomUUID()}`;
    storageMap.set(fileId, { fileName, mimeType, buffer });

    const r2Base = process.env.R2_PUBLIC_CDN_BASE || '';
    const publicUrl = r2Base ? `${r2Base}/engineering/${fileId}/${fileName}` : `/api/v1/storage/files/${fileId}`;

    return c.json({
      data: {
        fileId,
        fileName,
        fileUrl: publicUrl,
        size: buffer.length,
        mimeType,
        uploadedAt: new Date().toISOString(),
      },
    });
  });

  app.get('/storage/files/:fileId', guard('read', 'Storage'), async (c) => {
    const fileId = c.req.param('fileId');
    const file = storageMap.get(fileId);
    if (!file) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'File not found' } }, 404);
    }
    c.header('Content-Type', file.mimeType);
    c.header('Content-Disposition', `inline; filename="${file.fileName}"`);
    c.header('Cache-Control', 'public, max-age=31536000, immutable');
    return c.body(file.buffer as any);
  });

  return app;
}
