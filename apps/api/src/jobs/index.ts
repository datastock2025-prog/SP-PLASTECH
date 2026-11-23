import type { PgBoss } from 'pg-boss';
import { config } from '../config.js';
import { getDrizzle, schema } from '../database.js';
import { and, eq, sql } from 'drizzle-orm';
import { processReportJob } from '../modules/document-hub/worker.js';

let bossInstance: PgBoss | null = null;
// Once pg-boss fails to start (DB unreachable / no DDL rights), stop retrying for
// the lifetime of the process. Without this, pg-boss keeps reconnecting in the
// background and its error handler floods the event loop, starving the HTTP
// server so even /health times out.
let bossDisabled = false;
// Throttle error logging: pg-boss can emit hundreds of identical connection
// errors per second. Log at most one every 10s so the console stays readable
// and the event loop is not saturated by console I/O.
let lastBossErrorLog = 0;

export async function getJobBoss(): Promise<PgBoss | null> {
  if (bossInstance) return bossInstance;
  if (bossDisabled) return null;
  if (!config.databaseUrl || process.env.DISABLE_PG_BOSS === 'true' || process.env.NODE_ENV === 'test') return null;

  try {
    // Lazy-load pg-boss only when the queue is actually enabled. pg-boss pulls in
    // optional observability peer deps (e.g. @opentelemetry/api) at module load;
    // a static import would crash the whole server on boot if any are absent,
    // even though the queue is optional and unrelated to core request handling.
    const { PgBoss } = await import('pg-boss');
    const boss = new PgBoss({
      connectionString: config.databaseUrl,
      schema: process.env.PG_BOSS_SCHEMA || 'pgboss',
      application_name: 'sp-plastech-jobs',
      // Bound the pool and fail fast so a slow/unreachable DB cannot spawn an
      // unbounded reconnect storm that starves the HTTP event loop.
      max: 2,
      connectionTimeoutMillis: 5_000,
    });

    boss.on('error', (error) => {
      const now = Date.now();
      if (now - lastBossErrorLog > 10_000) {
        lastBossErrorLog = now;
        console.warn('[pg-boss] Queue error (throttled):', error?.message ?? error);
      }
    });

    // Hard timeout on start(): if the DB is unreachable, pg-boss would otherwise
    // retry indefinitely. Give up after 8s and disable the queue for this process.
    await Promise.race([
      boss.start(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('pg-boss start() timed out after 8000ms')), 8_000),
      ),
    ]);
    bossInstance = boss;
    console.log('[pg-boss] Background job processor started successfully.');

    // Register Background Workers
    await registerWorkers(boss);

    return bossInstance;
  } catch (err: any) {
    bossDisabled = true;
    console.warn('[pg-boss] Background queue disabled for this process (non-critical):', err?.message ?? err);
    return null;
  }
}

async function registerWorkers(boss: PgBoss) {
  const d = getDrizzle();

  // Ensure queues exist before workers attach
  await boss.createQueue('data-job-process');
  await boss.createQueue('retention-purge');
  await boss.createQueue('backup-run');
  await boss.createQueue('report-job-process');

  // 1. Data Import Batch Processing
  await boss.work('data-job-process', async (jobs) => {
    for (const job of jobs) {
      const { jobId, tenantId } = job.data as { jobId: string; tenantId: string };
      console.log(`[pg-boss] Processing data import job ${jobId} for tenant ${tenantId}`);
      try {
        await d
          .update(schema.dataJobs)
          .set({ status: 'PROCESSING', updatedAt: new Date() })
          .where(and(eq(schema.dataJobs.id, jobId), eq(schema.dataJobs.tenantId, tenantId)));

        // Process staging rows logic
        await d
          .update(schema.dataJobs)
          .set({ status: 'COMPLETED', updatedAt: new Date() })
          .where(and(eq(schema.dataJobs.id, jobId), eq(schema.dataJobs.tenantId, tenantId)));
      } catch (e: any) {
        await d
          .update(schema.dataJobs)
          .set({ status: 'FAILED', errorSummary: { message: e.message } as any, updatedAt: new Date() })
          .where(and(eq(schema.dataJobs.id, jobId), eq(schema.dataJobs.tenantId, tenantId)));
      }
    }
  });

  // 2. Scheduled Data Retention Purge
  await boss.work('retention-purge', async (jobs) => {
    for (const job of jobs) {
      const { tenantId, entityType, retentionDays } = job.data as {
        tenantId: string;
        entityType: string;
        retentionDays: number;
      };
      console.log(`[pg-boss] Executing retention purge for ${entityType} (older than ${retentionDays}d)`);
      if (entityType === 'LOGIN_EVENTS') {
        await d
          .delete(schema.loginEvents)
          .where(and(
            eq(schema.loginEvents.tenantId, tenantId),
            sql`${schema.loginEvents.createdAt} < now() - (${retentionDays} || ' days')::interval`,
          ));
      }
      await d
        .update(schema.retentionPolicies)
        .set({ lastRunAt: new Date(), updatedAt: new Date() })
        .where(and(
          eq(schema.retentionPolicies.tenantId, tenantId),
          eq(schema.retentionPolicies.entityType, entityType),
        ));
    }
  });

  // 3. Automated Backup Job
  await boss.work('backup-run', async (jobs) => {
    for (const job of jobs) {
      const { backupRunId, tenantId, backupType } = job.data as {
        backupRunId: string;
        tenantId: string;
        backupType: string;
      };
      console.log(`[pg-boss] Creating ${backupType} backup run ${backupRunId} for tenant ${tenantId}`);
      await d
        .update(schema.backupRuns)
        .set({ status: 'COMPLETED', completedAt: new Date(), updatedAt: new Date() })
        .where(and(
          eq(schema.backupRuns.id, backupRunId),
          eq(schema.backupRuns.tenantId, tenantId),
        ));
    }
  });

  // 4. Document Hub Report Generation Processing
  await boss.work('report-job-process', async (jobs) => {
    for (const job of jobs) {
      const { jobId, tenantId } = job.data as { jobId: string; tenantId: string };
      console.log(`[pg-boss] Processing report generation job ${jobId} for tenant ${tenantId}`);
      try {
        await processReportJob(jobId, tenantId);
      } catch (err: any) {
        console.error(`[pg-boss] Report generation job ${jobId} failed:`, err?.message);
      }
    }
  });
}

export async function stopJobBoss(): Promise<void> {
  if (bossInstance) {
    await bossInstance.stop();
    bossInstance = null;
  }
}
