/**
 * §1G Rule #16.1 — Export module as a native chained Hono sub-app.
 *
 * Migrated from the legacy `asyncExportRoutes(r: Router)` Express-style router
 * (modules/export/asyncExportRoutes.ts, now deleted per §1K Rule #31). The module
 * was already partially Hono-aware; this sub-app unifies it onto the shared
 * `honoSession(auth)` bridge so the actor is resolved by the SAME single source of
 * truth as every other migrated module (no bespoke inline auth).
 *
 * Mounted at BOTH `/api/export` and `/api/v1/export` in app.ts so that
 * `EventSource('/api/export/stream')` and `<a href="/api/export/download/:taskId">`
 * keep working with zero response buffering.
 *
 * 3-Layer async export architecture preserved verbatim:
 *   Layer 1 — API trigger (POST /request, Drizzle upsert)
 *   Layer 2 — Background worker (processReportInBackground, 500-row memory-safe stream)
 *   Layer 3 — Real-time delivery (GET /stream, SSE via Hono streamSSE)
 *   Layer 4 — File download (GET /download/:taskId, Hono stream)
 *   Plus GET /queue status/history.
 */
import { Hono } from 'hono';
import { stream, streamSSE } from 'hono/streaming';
import { eq, desc, and, isNull, or, lt, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { getDrizzle as getDb } from '../../database.js';
import { AppError } from '../../core/errors.js';
import {
  reportsQueue,
  workOrders,
  salesOrders,
  purchaseOrders,
  journalEntries,
  items,
} from '../../schema/index.js';
import { honoSession } from '../../middleware/honoSession.js';
import { csvCell, type ReportRow } from '../../core/csv.js';
import { getDocumentStorage } from '../document-hub/storage.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

/**
 * B3-005: exports are persisted through the provider-agnostic `DocumentStorage`
 * port (§1J Rules #27–#30) instead of writing to a local temp dir with `node:fs`.
 * The port is the single source of truth for file persistence, so swapping local
 * disk for S3/R2 is a config change (`DOCUMENT_STORAGE_PROVIDER`), not a code
 * change here. The stored `reportsQueue.filePath` is now a storage KEY, not an
 * absolute filesystem path.
 */
const EXPORT_KEY_PREFIX = 'exports';
const exportKey = (taskId: string, ext: string): string => `${EXPORT_KEY_PREFIX}/report-${taskId}.${ext}`;

/**
 * B3-007: keyset-pagination predicate for a `(createdAt DESC, id DESC)` ordering.
 * Returns `(createdAt, id) < (cursorCreatedAt, cursorId)` in row-value terms, or
 * `undefined` on the first page (no cursor yet). Correct under concurrent inserts,
 * unlike OFFSET which skips/duplicates rows as the window shifts.
 */
function keysetAfter(
  createdAtCol: AnyPgColumn,
  idCol: AnyPgColumn,
  cursorCreatedAt: Date | null,
  cursorId: string | null,
): SQL | undefined {
  if (!cursorCreatedAt || !cursorId) return undefined;
  return or(
    lt(createdAtCol, cursorCreatedAt),
    and(eq(createdAtCol, cursorCreatedAt), lt(idCol, cursorId)),
  );
}

// B3-004: the runtime `CREATE TABLE IF NOT EXISTS reports_queue` DDL was removed.
// The table is owned by migration `db/migrations/20261110000001_reports_queue.sql`
// (§1L Rule #36 — schema changes are expand-only migrations, never runtime DDL).
// The old helper also swallowed its own errors, so a failed DDL silently left the
// table missing and every export 500'd with a confusing "relation does not exist".

/**
 * B3-003: the actor's tenant is the ONLY valid tenant. The previous fallback to
 * `SELECT id FROM tenants LIMIT 1` silently read/wrote the FIRST tenant's data
 * when the actor had no tenant — a cross-tenant leak. Hard-fail instead.
 */
function resolveTenantId(actorTenantId?: string): string {
  if (!actorTenantId) {
    throw new AppError(401, 'NO_TENANT', 'No tenant context on the session');
  }
  return actorTenantId;
}

export interface SseExportNotification {
  eventType: 'DOC_READY' | 'DOC_FAILED';
  taskId: string;
  reportType: string;
  reportName: string;
  format: string;
  rowCount: number;
  downloadUrl: string;
  errorMessage?: string;
  completedAt: string;
}

type SseListener = (event: SseExportNotification) => void;
const sseSubscribers = new Map<string, Set<SseListener>>();
const recentCompletedEvents = new Map<string, SseExportNotification>();

function notifyUserSubscribers(userId: string, payload: SseExportNotification): void {
  recentCompletedEvents.set(payload.taskId, payload);
  // Keep recent cache bounded
  if (recentCompletedEvents.size > 200) {
    const oldestKey = recentCompletedEvents.keys().next().value;
    if (oldestKey) recentCompletedEvents.delete(oldestKey);
  }
  const listeners = sseSubscribers.get(userId);
  if (listeners) {
    for (const listener of listeners) {
      try {
        listener(payload);
      } catch {
        // Ignore broken listener
      }
    }
  }
  const wildcardListeners = sseSubscribers.get('*');
  if (wildcardListeners) {
    for (const listener of wildcardListeners) {
      try {
        listener(payload);
      } catch {
        // Ignore broken listener
      }
    }
  }
}

// B3-001 / B3-008: use the shared `csvCell()` (RFC-4180 quoting + formula-injection
// neutralisation). The local `escapeCsvCell` was a duplicate that omitted the
// `=`,`+`,`-`,`@`,TAB,CR guard — a CSV-injection vector on every report export.
const escapeCsvCell = csvCell;

/**
 * Layer 2: The Background Worker (Memory-Safe Stream)
 * Fetches records in small chunks (500 rows per batch) and pipes them through the
 * `DocumentStorage` port with backpressure handling so Node.js RAM stays flat.
 * B3-005: the port (not `node:fs`) owns persistence, so the target can be local
 * disk or S3/R2 without changing this worker.
 */
async function processReportInBackground(
  taskId: string,
  tenantId: string,
  userId: string,
  reportType: string,
  reportName: string,
  format: string,
  parameters: Record<string, any>,
): Promise<void> {
  const ext = format === 'excel' ? 'csv' : format === 'doc' ? 'doc' : 'csv';
  const storageKey = exportKey(taskId, ext);
  const writeStream = getDocumentStorage().createWriteStream(storageKey);

  const writeChunkWithBackpressure = async (chunk: string): Promise<void> => {
    if (!writeStream.write(chunk)) {
      await new Promise<void>((resolve) => writeStream.once('drain', resolve));
    }
  };

  try {
    const db = getDb();
    const batchSize = 500;
    let totalRows = 0;

    // UTF-8 BOM for Excel/CSV compatibility
    await writeChunkWithBackpressure('\uFEFF');

    const inlineColumns = Array.isArray(parameters?.columns) ? parameters.columns : null;
    const inlineRows = Array.isArray(parameters?.rows) ? parameters.rows : null;

    if (inlineRows && inlineRows.length > 0) {
      // Stream inline report dataset in 500-row memory-safe chunks
      const headers: { key: string; label: string }[] =
        inlineColumns && inlineColumns.length > 0
          ? inlineColumns.map((col: any) =>
              typeof col === 'string'
                ? { key: col, label: col }
                : { key: String(col.key ?? col.id ?? ''), label: String(col.label ?? col.header ?? col.key ?? '') },
            )
          : Object.keys(inlineRows[0] || {}).map((k) => ({ key: k, label: k }));

      await writeChunkWithBackpressure(headers.map((h) => escapeCsvCell(h.label)).join(',') + '\n');

      for (let offset = 0; offset < inlineRows.length; offset += batchSize) {
        const batch = inlineRows.slice(offset, offset + batchSize);
        let csvChunk = '';
        for (const row of batch) {
          csvChunk += headers.map((h) => escapeCsvCell(row?.[h.key])).join(',') + '\n';
          totalRows++;
        }
        await writeChunkWithBackpressure(csvChunk);
      }
    } else {
      // B3-007: keyset (cursor) pagination instead of LIMIT/OFFSET. OFFSET over a
      // table that is being written concurrently (new orders/items arrive mid-export)
      // silently SKIPS or DUPLICATES rows as the window shifts. Keyset pagination on
      // the stable `(createdAt, id)` tuple is correct under concurrent writes and
      // avoids the O(n²) deep-offset scan (§1L Rule #33).
      const upperCode = reportType.toUpperCase();
      let keepFetching = true;
      let headerWritten = false;
      let columnKeys: string[] = [];
      // Cursor = the last row's (createdAt, id) from the previous batch.
      let cursorCreatedAt: Date | null = null;
      let cursorId: string | null = null;

      while (keepFetching) {
        // §1G Rule #15 / §1R — named-column Drizzle projections (no raw SQL, no SELECT *).
        // Column names are the Drizzle property names (camelCase) so the CSV header
        // derivation below (Object.keys(rows[0])) stays stable and typed.
        let rows: ReportRow[];
        if (upperCode.startsWith('RMFG') || upperCode.includes('PROD') || upperCode.includes('WO')) {
          rows = await db
            .select({
              id: workOrders.id,
              woNumber: workOrders.code,
              itemCode: workOrders.itemCode,
              status: workOrders.status,
              plannedQty: workOrders.targetQty,
              goodQty: workOrders.goodQty,
              scrapQty: workOrders.rejectionQty,
              startDate: workOrders.startDate,
              endDate: workOrders.dueDate,
              createdAt: workOrders.createdAt,
            })
            .from(workOrders)
            .where(
              and(
                eq(workOrders.tenantId, tenantId),
                isNull(workOrders.deletedAt),
                keysetAfter(workOrders.createdAt, workOrders.id, cursorCreatedAt, cursorId),
              ),
            )
            .orderBy(desc(workOrders.createdAt), desc(workOrders.id))
            .limit(batchSize);
        } else if (upperCode.startsWith('RSLS') || upperCode.includes('SALES')) {
          rows = await db
            .select({
              id: salesOrders.id,
              soNumber: salesOrders.soNumber,
              customerId: salesOrders.customerId,
              orderDate: salesOrders.orderDate,
              deliveryDate: salesOrders.deliveryDate,
              status: salesOrders.status,
              totalAmount: salesOrders.totalAmount,
              createdAt: salesOrders.createdAt,
            })
            .from(salesOrders)
            .where(
              and(
                eq(salesOrders.tenantId, tenantId),
                isNull(salesOrders.deletedAt),
                keysetAfter(salesOrders.createdAt, salesOrders.id, cursorCreatedAt, cursorId),
              ),
            )
            .orderBy(desc(salesOrders.createdAt), desc(salesOrders.id))
            .limit(batchSize);
        } else if (upperCode.startsWith('RPUR') || upperCode.includes('PUR')) {
          rows = await db
            .select({
              id: purchaseOrders.id,
              poNumber: purchaseOrders.poNumber,
              supplierId: purchaseOrders.supplierId,
              orderDate: purchaseOrders.orderDate,
              expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
              status: purchaseOrders.status,
              totalAmount: purchaseOrders.totalAmount,
              createdAt: purchaseOrders.createdAt,
            })
            .from(purchaseOrders)
            .where(
              and(
                eq(purchaseOrders.tenantId, tenantId),
                isNull(purchaseOrders.deletedAt),
                keysetAfter(purchaseOrders.createdAt, purchaseOrders.id, cursorCreatedAt, cursorId),
              ),
            )
            .orderBy(desc(purchaseOrders.createdAt), desc(purchaseOrders.id))
            .limit(batchSize);
        } else if (upperCode.startsWith('RF') || upperCode.includes('FIN')) {
          rows = await db
            .select({
              id: journalEntries.id,
              jeNumber: journalEntries.jeNumber,
              jeDate: journalEntries.jeDate,
              referenceNumber: journalEntries.referenceNumber,
              description: journalEntries.description,
              status: journalEntries.status,
              totalDebit: journalEntries.totalDebit,
              totalCredit: journalEntries.totalCredit,
              createdAt: journalEntries.createdAt,
            })
            .from(journalEntries)
            .where(
              and(
                eq(journalEntries.tenantId, tenantId),
                isNull(journalEntries.deletedAt),
                keysetAfter(journalEntries.createdAt, journalEntries.id, cursorCreatedAt, cursorId),
              ),
            )
            .orderBy(desc(journalEntries.createdAt), desc(journalEntries.id))
            .limit(batchSize);
        } else {
          rows = await db
            .select({
              id: items.id,
              code: items.code,
              name: items.name,
              category: items.category,
              entityType: items.entityType,
              unit: items.unit,
              stock: items.stock,
              reorderPoint: items.reorderPoint,
              cost: items.cost,
              status: items.status,
              createdAt: items.createdAt,
            })
            .from(items)
            .where(
              and(
                eq(items.tenantId, tenantId),
                isNull(items.deletedAt),
                keysetAfter(items.createdAt, items.id, cursorCreatedAt, cursorId),
              ),
            )
            .orderBy(desc(items.createdAt), desc(items.id))
            .limit(batchSize);
        }

        if (rows.length === 0) {
          if (!headerWritten) {
            await writeChunkWithBackpressure('"Report Code","Report Name","Generated At","Status"\n');
            await writeChunkWithBackpressure(
              `${escapeCsvCell(reportType)},${escapeCsvCell(reportName)},${escapeCsvCell(new Date().toISOString())},"No matching records in range"\n`,
            );
          }
          keepFetching = false;
          break;
        }

        if (!headerWritten) {
          // Exclude the internal `id` cursor column from the CSV header/rows.
          columnKeys = Object.keys(rows[0]).filter((k) => k !== 'id');
          await writeChunkWithBackpressure(columnKeys.map((k) => escapeCsvCell(k.toUpperCase())).join(',') + '\n');
          headerWritten = true;
        }

        let csvChunk = '';
        for (const row of rows) {
          csvChunk += columnKeys.map((k) => escapeCsvCell(row[k])).join(',') + '\n';
          totalRows++;
        }
        await writeChunkWithBackpressure(csvChunk);

        // Advance the cursor to the last row of this batch.
        const last = rows[rows.length - 1];
        cursorCreatedAt = last.createdAt as Date;
        cursorId = last.id as string;
        if (rows.length < batchSize) {
          keepFetching = false;
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });

    // Update database state to completed. `filePath` now stores the storage KEY
    // (B3-005), not an absolute filesystem path.
    await db
      .update(reportsQueue)
      .set({
        status: 'completed',
        filePath: storageKey,
        rowCount: totalRows,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(reportsQueue.id, taskId));

    // Broadcast real-time SSE completion event
    notifyUserSubscribers(userId, {
      eventType: 'DOC_READY',
      taskId,
      reportType,
      reportName,
      format,
      rowCount: totalRows,
      downloadUrl: `/api/v1/export/download/${taskId}`,
      completedAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    writeStream.destroy();
    const errMsg = error instanceof Error ? error.message : 'Background export worker failed';
    try {
      const db = getDb();
      await db
        .update(reportsQueue)
        .set({
          status: 'failed',
          errorMessage: errMsg,
          updatedAt: new Date(),
        })
        .where(eq(reportsQueue.id, taskId));
    } catch {
      // Ignore secondary DB error
    }
    notifyUserSubscribers(userId, {
      eventType: 'DOC_FAILED',
      taskId,
      reportType,
      reportName,
      format,
      rowCount: 0,
      downloadUrl: '',
      errorMessage: errMsg,
      completedAt: new Date().toISOString(),
    });
  }
}

const ExportRequestInputSchema = z.object({
  userId: z.string().trim().min(1).optional(),
  reportType: z.string().trim().min(1),
  reportName: z.string().trim().min(1).optional(),
  format: z.enum(['csv', 'excel', 'doc', 'pdf']).optional().default('csv'),
  parameters: z.record(z.string(), z.any()).optional().default({}),
});

/**
 * §1G Rule #16.1 — native chained Hono sub-app factory.
 * Mounted at BOTH `/api/export` and `/api/v1/export` in app.ts.
 */
export function buildExportHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  // Shared session bridge — resolves the actor via the SAME requireSession logic
  // used by every other migrated module (no bespoke inline auth).
  app.use('*', honoSession(auth));

  /**
   * Layer 1: The API Trigger (Hono + Drizzle Upsert)
   * POST /api/export/request & POST /api/v1/export/request
   */
  app.post('/request', async (c) => {
    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = ExportRequestInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid export request payload',
            details: parsed.error.flatten(),
          },
        },
        400,
      );
    }

    const db = getDb();
    const actor = c.get('actor') as Actor | undefined;
    // B3-002: the export is attributed to the REAL session actor only. The
    // previous `|| 'usr-admin-1'` fabricated an owner, and accepting a
    // client-supplied `userId` let one user read another user's export queue.
    if (!actor?.userId) {
      throw new AppError(401, 'UNAUTHENTICATED', 'An authenticated actor is required to request an export');
    }
    const tenantId = resolveTenantId(actor.tenantId);
    const userId = actor.userId;
    const reportType = parsed.data.reportType;
    const reportName = parsed.data.reportName || reportType;
    const format = parsed.data.format || 'csv';
    const parameters = parsed.data.parameters || {};

    // Layer 1: Drizzle Upsert (.insert().onConflictDoUpdate().returning())
    const [task] = await db
      .insert(reportsQueue)
      .values({
        tenantId,
        userId,
        reportType,
        reportName,
        format,
        parameters,
        status: 'processing',
        errorMessage: null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [reportsQueue.tenantId, reportsQueue.userId, reportsQueue.reportType],
        set: {
          reportName,
          format,
          parameters,
          status: 'processing',
          errorMessage: null,
          updatedAt: new Date(),
        },
      })
      .returning();

    // Trigger Layer 2 Background Worker asynchronously without awaiting
    setImmediate(() => {
      void processReportInBackground(
        task.id,
        tenantId,
        userId,
        reportType,
        reportName,
        format,
        parameters,
      );
    });

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json(
      {
        taskId: task.id,
        status: 'processing',
        reportType,
        reportName,
        format,
      },
      202,
    );
  });

  /**
   * Layer 3: Real-Time Delivery (Server-Sent Events via Hono streamSSE)
   * GET /api/export/stream & GET /api/v1/export/stream
   */
  app.get('/stream', async (c) => {
    const actor = c.get('actor') as Actor | undefined;
    const userId = c.req.query('userId') || actor?.userId || '*';
    const targetTaskId = c.req.query('taskId');

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('X-Accel-Buffering', 'no');
    c.header('ETag', 'W/"sse"'); // Prevent Hono etag() middleware from buffering SSE stream

    return streamSSE(c, async (sseStream) => {
      let closed = false;
      const queue: SseExportNotification[] = [];
      let wakeUp: (() => void) | null = null;

      const pushEvent = (evt: SseExportNotification) => {
        if (targetTaskId && evt.taskId !== targetTaskId) return;
        queue.push(evt);
        if (wakeUp) {
          const fn = wakeUp;
          wakeUp = null;
          fn();
        }
      };

      if (!sseSubscribers.has(userId)) {
        sseSubscribers.set(userId, new Set());
      }
      sseSubscribers.get(userId)!.add(pushEvent);

      sseStream.onAbort(() => {
        closed = true;
        sseSubscribers.get(userId)?.delete(pushEvent);
        if (wakeUp) {
          const fn = wakeUp;
          wakeUp = null;
          fn();
        }
      });

      if (targetTaskId && recentCompletedEvents.has(targetTaskId)) {
        pushEvent(recentCompletedEvents.get(targetTaskId)!);
      }

      await sseStream.writeSSE({
        event: 'connected',
        data: JSON.stringify({ status: 'listening', userId, taskId: targetTaskId ?? null }),
      });

      while (!closed && !sseStream.aborted) {
        while (queue.length > 0 && !closed) {
          const evt = queue.shift()!;
          await sseStream.writeSSE({
            data: JSON.stringify(evt),
            event: 'message',
            id: evt.taskId,
          });
        }
        if (closed || sseStream.aborted) break;

        await Promise.race([
          new Promise<void>((resolve) => {
            wakeUp = resolve;
          }),
          sseStream.sleep(2000),
        ]);

        if (!closed && targetTaskId && queue.length === 0) {
          try {
            const db = getDb();
            const [row] = await db
              .select()
              .from(reportsQueue)
              .where(eq(reportsQueue.id, targetTaskId))
              .limit(1);
            if (row?.status === 'completed') {
              pushEvent({
                eventType: 'DOC_READY',
                taskId: row.id,
                reportType: row.reportType,
                reportName: row.reportName,
                format: row.format,
                rowCount: row.rowCount,
                downloadUrl: `/api/v1/export/download/${row.id}`,
                completedAt: row.updatedAt.toISOString(),
              });
            } else if (row?.status === 'failed') {
              pushEvent({
                eventType: 'DOC_FAILED',
                taskId: row.id,
                reportType: row.reportType,
                reportName: row.reportName,
                format: row.format,
                rowCount: 0,
                downloadUrl: '',
                errorMessage: row.errorMessage || 'Export failed',
                completedAt: row.updatedAt.toISOString(),
              });
            }
          } catch {
            // Ignore DB fallback error
          }
        }
      }

      sseSubscribers.get(userId)?.delete(pushEvent);
    });
  });

  /**
   * Layer 4: The File Download (Hono Streaming + Explicit Content-Type & Content-Disposition Headers)
   * GET /api/export/download/:taskId & GET /api/v1/export/download/:taskId
   */
  app.get('/download/:taskId', async (c) => {
    const taskId = c.req.param('taskId');
    const db = getDb();
    const storage = getDocumentStorage();

    // B3-005: resolve the storage KEY (default to the csv key when the row is
    // missing) and read through the port — no direct `node:fs` access here.
    let storageKey = exportKey(taskId, 'csv');
    let fileName = `report-${taskId}.csv`;
    let mimeType = 'text/csv; charset=utf-8';

    try {
      const [task] = await db
        .select()
        .from(reportsQueue)
        .where(eq(reportsQueue.id, taskId))
        .limit(1);

      if (task) {
        if (task.filePath) storageKey = task.filePath;
        const safeCode = task.reportType.replace(/[^a-zA-Z0-9_-]/g, '_');
        const dateStamp = new Date().toISOString().slice(0, 10);
        const ext = task.format === 'doc' ? 'doc' : 'csv';
        fileName = `${safeCode}_${dateStamp}.${ext}`;
        if (task.format === 'excel') {
          mimeType = 'text/csv; charset=utf-8';
        } else if (task.format === 'doc') {
          mimeType = 'application/msword; charset=utf-8';
        }
      }
    } catch {
      // Fallback to the default key
    }

    if (!(await storage.exists(storageKey))) {
      return c.json(
        {
          error: {
            code: 'NOT_FOUND',
            message: 'Generated report file not found or expired on server',
          },
        },
        404,
      );
    }

    // Layer 4: Explicitly set headers to instruct the browser to download the file
    c.header('Content-Type', mimeType);
    c.header('Content-Disposition', `attachment; filename="${fileName}"`);
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('ETag', `W/"export-${taskId}"`);

    return stream(c, async (fileStream) => {
      const readStream = storage.stream(storageKey);
      for await (const chunk of readStream) {
        await fileStream.write(chunk as Uint8Array);
      }
    });
  });

  /**
   * Optional Status / Queue History Endpoint for Document Intelligence
   * GET /api/v1/export/queue
   */
  app.get('/queue', async (c) => {
    const db = getDb();
    const actor = c.get('actor') as Actor | undefined;
    const tenantId = resolveTenantId(actor?.tenantId);
    const rows = await db
      .select()
      .from(reportsQueue)
      .where(eq(reportsQueue.tenantId, tenantId))
      .orderBy(desc(reportsQueue.updatedAt))
      .limit(25);

    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    return c.json({
      data: rows,
      meta: { page: 1, limit: 25, total: rows.length, totalPages: 1 },
    });
  });

  return app;
}
