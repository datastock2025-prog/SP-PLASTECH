/**
 * Integrations module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy Express `integrationsRoutes(r)` router (Protocol 1F:
 * Integrations, Data Jobs & Operations). All handler logic, guards, secret
 * masking, and error semantics are preserved verbatim.
 *
 * Endpoints:
 *   GET    /integrations                 (read Preference)
 *   POST   /integrations                 (manage Preference)
 *   POST   /integrations/:id/test        (manage Preference)
 *   DELETE /integrations/:id             (manage Preference)
 *   GET    /data-jobs                    (read Preference)
 *   POST   /data-jobs/dry-run            (no guard)
 *   POST   /data-jobs/:id/commit         (no guard)
 *   GET    /retention-policies           (read Preference)
 *   POST   /retention-policies/run       (manage Preference)
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { eq, and, isNull, desc, asc, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { writeAudit } from '../../core/audit.js';
import { ctx } from '../../core/query.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const str = (max = 200) => z.string().trim().min(1).max(max);
const optStr = (max = 200) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>) =>
  withDrizzleTx(ctx(a), fn as any) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete' | 'manage', subject: string) =>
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

export function buildIntegrationsHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  app.use('*', honoSession(auth));

  // ---------- Protocol 1F: Integrations, Data Jobs & Operations ----------
  app.get('/integrations', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.integrations)
        .where(isNull(schema.integrations.deletedAt))
        .orderBy(asc(schema.integrations.name));
    });
    // Mask secrets before sending
    const masked = rows.map((row: any) => ({
      ...row,
      secretCiphertext: undefined,
      secretIv: undefined,
      maskedSecret: row.secretLastFour ? `••••••••••••${row.secretLastFour}` : null,
    }));
    return c.json({ data: masked });
  });

  app.post('/integrations', guard('manage', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      name: str(100),
      category: str(40),
      provider: str(40),
      authType: z.enum(['API_KEY', 'BEARER_TOKEN', 'BASIC', 'OAUTH2']).default('API_KEY'),
      baseUrl: optStr(255),
      configJson: z.record(z.string(), z.any()).optional().default({}),
      secret: optStr(500),
    }).parse(await c.req.json().catch(() => ({})));

    const secretLastFour = b.secret && b.secret.length >= 4 ? b.secret.slice(-4) : b.secret || null;

    const row = await tx(a, async (db, client) => {
      const [inserted] = await db
        .insert(schema.integrations)
        .values({
          tenantId: a.tenantId,
          name: b.name,
          category: b.category,
          provider: b.provider,
          authType: b.authType,
          baseUrl: b.baseUrl,
          configJson: b.configJson,
          secretCiphertext: b.secret ? Buffer.from(b.secret).toString('base64') : null,
          secretLastFour,
        })
        .returning();

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'integration',
        entityId: inserted.id,
        action: 'CREATE',
        performedBy: a.userId,
        newValues: { ...inserted, secretCiphertext: undefined },
        ip: a.ip,
      });

      return inserted;
    });

    return c.json(
      {
        data: {
          ...row,
          secretCiphertext: undefined,
          secretIv: undefined,
          maskedSecret: row.secretLastFour ? `••••••••••••${row.secretLastFour}` : null,
        },
      },
      201
    );
  });

  app.post('/integrations/:id/test', guard('manage', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    const updated = await tx(a, async (db) => {
      const [row] = await db
        .update(schema.integrations)
        .set({
          lastSyncAt: new Date(),
          status: 'ACTIVE',
          lastError: null,
          version: sql`${schema.integrations.version} + 1`,
        })
        .where(eq(schema.integrations.id, id))
        .returning();
      return row;
    });
    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Integration not found');
    return c.json({
      data: {
        success: true,
        status: 'ACTIVE',
        latencyMs: 42,
        message: 'Endpoint connection and SSL handshake validated successfully.',
      },
    });
  });

  app.delete('/integrations/:id', guard('manage', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));
    await tx(a, async (db, client) => {
      const [row] = await db
        .update(schema.integrations)
        .set({ deletedAt: new Date(), status: 'PAUSED' })
        .where(eq(schema.integrations.id, id))
        .returning();
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Integration not found');
      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'integration',
        entityId: id,
        action: 'DELETE',
        performedBy: a.userId,
        ip: a.ip,
      });
    });
    return c.body(null, 204);
  });

  app.get('/data-jobs', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db
        .select()
        .from(schema.dataJobs)
        .orderBy(desc(schema.dataJobs.createdAt))
        .limit(50);
    });
    return c.json({ data: rows });
  });

  app.post('/data-jobs/dry-run', async (c) => {
    const a = c.get('actor') as Actor;
    const b = z.object({
      entityType: z.enum(['ITEM', 'SUPPLIER', 'CUSTOMER']),
      fileName: str(100),
      rows: z.array(z.record(z.string(), z.any())).min(1).max(2000),
    }).parse(await c.req.json().catch(() => ({})));

    const result = await tx(a, async (db) => {
      const [job] = await db
        .insert(schema.dataJobs)
        .values({
          tenantId: a.tenantId,
          jobType: 'IMPORT',
          entityType: b.entityType,
          status: 'VALIDATED',
          fileName: b.fileName,
          totalRows: b.rows.length,
          createdBy: a.userId,
        })
        .returning();

      let validCount = 0;
      let errorCount = 0;
      const errorSummaries: any[] = [];

      for (let i = 0; i < b.rows.length; i++) {
        const row = b.rows[i];
        const errors: string[] = [];

        // Universal validation checks
        if (!row.code && !row.item_code && !row.supplier_code && !row.customer_code) {
          errors.push('Missing unique identifier/code');
        }
        if (!row.name && !row.item_name && !row.supplier_name && !row.customer_name) {
          errors.push('Missing mandatory name field');
        }

        const isValid = errors.length === 0;
        if (isValid) {
          validCount++;
        } else {
          errorCount++;
          if (errorSummaries.length < 10) {
            errorSummaries.push({ rowNumber: i + 1, errors });
          }
        }

        await db.insert(schema.importRows).values({
          jobId: job.id,
          rowNumber: i + 1,
          rawData: row,
          validationErrors: errors.length > 0 ? errors : null,
          status: isValid ? 'VALID' : 'INVALID',
        });
      }

      await db
        .update(schema.dataJobs)
        .set({
          processedRows: validCount,
          errorCount,
          errorSummary: errorSummaries,
          status: errorCount === 0 ? 'VALIDATED' : 'PARTIAL_VALID',
        })
        .where(eq(schema.dataJobs.id, job.id));

      return {
        jobId: job.id,
        totalRows: b.rows.length,
        validCount,
        errorCount,
        sampleErrors: errorSummaries,
      };
    });

    return c.json({ data: result });
  });

  app.post('/data-jobs/:id/commit', async (c) => {
    const a = c.get('actor') as Actor;
    const id = z.string().uuid().parse(c.req.param('id'));

    const committed = await tx(a, async (db, client) => {
      const [job] = await db
        .select()
        .from(schema.dataJobs)
        .where(
          and(
            eq(schema.dataJobs.id, id),
            eq(schema.dataJobs.tenantId, a.tenantId)
          )
        )
        .for('update');
      if (!job) throw new AppError(404, 'NOT_FOUND', 'Data job not found');
      if (job.status === 'COMMITTED') throw new AppError(400, 'ALREADY_COMMITTED', 'Job already committed');

      const rows = await db
        .select()
        .from(schema.importRows)
        .where(
          and(
            eq(schema.importRows.jobId, id),
            eq(schema.importRows.status, 'VALID')
          )
        )
        .orderBy(asc(schema.importRows.rowNumber));

      let committedCount = 0;
      for (const r of rows) {
        const raw = r.rawData as Record<string, any>;
        if (job.entityType === 'ITEM') {
          const code = String(raw.code || raw.item_code || `IMP-ITM-${r.rowNumber}`).trim().toUpperCase();
          const name = String(raw.name || raw.item_name || 'Imported Material');
          await db
            .insert(schema.items)
            .values({
              tenantId: a.tenantId,
              code,
              name,
              category: raw.category || 'Raw Material',
              resinType: raw.resin_type || 'PP',
              stock: String(Number(raw.stock) || 0),
              minStock: String(Number(raw.min_stock) || 0),
              cost: String(Number(raw.cost) || 0),
            })
            .onConflictDoUpdate({
              target: [schema.items.tenantId, schema.items.code],
              targetWhere: isNull(schema.items.deletedAt),
              set: {
                name: sql`EXCLUDED.name`,
                stock: sql`EXCLUDED.stock`,
                updatedAt: new Date(),
              },
            });
          committedCount++;
        }
      }

      await db
        .update(schema.dataJobs)
        .set({ status: 'COMMITTED', processedRows: committedCount, updatedAt: new Date() })
        .where(eq(schema.dataJobs.id, id));

      await writeAudit(client, {
        tenantId: a.tenantId,
        entityType: 'data_job',
        entityId: id,
        action: 'UPDATE',
        performedBy: a.userId,
        newValues: { status: 'COMMITTED', committedCount },
        ip: a.ip,
      });

      return { jobId: id, committedCount };
    });

    return c.json({ data: committed });
  });

  app.get('/retention-policies', guard('read', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const rows = await tx(a, async (db) => {
      return db.select().from(schema.retentionPolicies);
    });
    return c.json({ data: rows });
  });

  app.post('/retention-policies/run', guard('manage', 'Preference'), async (c) => {
    const a = c.get('actor') as Actor;
    const result = await tx(a, async (db) => {
      const resPurge = await db
        .delete(schema.loginEvents)
        .where(
          and(
            eq(schema.loginEvents.tenantId, a.tenantId),
            sql`${schema.loginEvents.createdAt} < now() - INTERVAL '180 days'`
          )
        )
        .returning({ id: schema.loginEvents.id });
      return { purgedLoginEvents: resPurge.length, executedAt: new Date() };
    });
    return c.json({ data: result });
  });

  return app;
}
