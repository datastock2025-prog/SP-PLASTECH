import { extractClientIp } from './core/ip.js';
import { z } from 'zod';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { etag } from 'hono/etag';
import { config } from './config.js';
import { createAuth } from './modules/identity/auth.js';
import { migrate } from './schemaMigrations.js';
import { bootstrap } from './db/firstRunSetup.js';
import { buildRouter } from './routes.js';
import { mapErrorToResponse } from './core/errors.js';
import { streamSSE } from 'hono/streaming';
import { csrfMiddleware, rateLimitMiddleware, requestLoggingMiddleware, requireSession } from './middleware/index.js';
import { limitedShared } from './middleware/rateLimit.js';
import { subscribe } from './core/events.js';
import { buildIdentityHonoApp } from './modules/identity/identity.hono.js';
import { buildBffHonoApp } from './modules/bff/bff.hono.js';
import { buildDocumentHubHonoApp } from './modules/document-hub/documentHub.hono.js';
import { buildExportHonoApp } from './modules/export/export.hono.js';
import { buildFilesHonoApp } from './modules/files/files.hono.js';
import { buildCrmHonoApp } from './modules/crm/crm.hono.js';
import { buildQualityHonoApp } from './modules/quality/quality.hono.js';
import { buildWarehouseHonoApp } from './modules/warehouse/warehouse.hono.js';
import { buildSalesHonoApp } from './modules/sales/sales.hono.js';
import { buildProcurementHonoApp } from './modules/procurement/procurement.hono.js';
import { buildManufacturingHonoApp } from './modules/manufacturing/manufacturing.hono.js';
import { buildFinanceHonoApp } from './modules/finance/finance.hono.js';
import { buildHrHonoApp } from './modules/hr/hr.hono.js';
import { buildEngineeringHonoApp } from './modules/engineering/engineering.hono.js';
import { buildMaintenanceHonoApp } from './modules/maintenance/maintenance.hono.js';
import { buildPlanningHonoApp } from './modules/planning/planning.hono.js';
import { buildAnalyticsHonoApp } from './modules/analytics/analytics.hono.js';
import { buildWorkspaceHonoApp } from './modules/workspace/workspace.hono.js';
import { buildMasterdataHonoApp } from './modules/masterdata/masterdata.hono.js';
import { buildApprovalsHonoApp } from './modules/approvals/approvals.hono.js';
import { buildIntegrationsHonoApp } from './modules/integrations/integrations.hono.js';
import { buildOrgHonoApp } from './modules/org/org.hono.js';
import { buildPlatformHonoApp } from './modules/platform/platform.hono.js';
import { buildProductionSchedulingHonoApp } from './modules/production-scheduling/productionScheduling.hono.js';
import { runWithQueryCounter } from './database.js';

const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

// Audit Must-fix #3: the anonymous client-error sink is Zod-validated and length-capped
// so an unauthenticated caller cannot inject unbounded/arbitrary content into the log sink.
const clientErrorSchema = z.object({
  message: z.string().min(1).max(500),
  url: z.string().max(200).optional(),
  componentStack: z.string().max(1000).optional(),
});

// Runtime-agnostic HTTP app: used by the Node dev server and by Cloudflare Pages Functions.
export function buildApp(_sqlText?: string) {
  const auth = createAuth();
  // Rule #20: `requestId` is stored on the context by requestLoggingMiddleware so
  // app.onError can read it reliably (the response headers may not exist yet).
  const app = new Hono<{ Variables: { requestId: string } }>();

  // Establish a per-request SQL query-count scope FIRST so the logging middleware
  // (registered next) runs inside it and can emit X-Db-Query-Count (N+1 observability).
  app.use('*', async (c, next) => {
    await runWithQueryCounter(() => next());
  });
  app.use('*', requestLoggingMiddleware());
  app.use('*', secureHeaders({
    xFrameOptions: 'DENY',
    xContentTypeOptions: 'nosniff',
    referrerPolicy: 'strict-origin-when-cross-origin',
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      frameAncestors: ["'none'"],
      connectSrc: ["'self'", ...config.trustedOrigins],
    },
  }));
  app.use('/api/*', etag());
  app.use('/api/*', cors({ origin: (o) => (config.trustedOrigins.includes(o) ? o : null), credentials: true, maxAge: 86400 }));
  app.use('/api/*', async (c, next) => {
    await next();
    if (!c.res.headers.has('Cache-Control')) {
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
  });
  app.use('/api/*', rateLimitMiddleware());
  app.use('/api/*', csrfMiddleware());

  app.onError((err, c) => {
    // Rule #20: prefer the context-stored correlation id (set by the logging
    // middleware) — the response headers may not exist yet when an error is
    // thrown before a response is built.
    const reqId =
      (c.get('requestId') as string | undefined) ||
      c.res.headers.get('X-Request-Id') ||
      c.req.header('x-request-id') ||
      crypto.randomUUID();
    const mapped = mapErrorToResponse(err, reqId);
    // Always echo the correlation id so the client can surface it in the UI.
    c.header('X-Request-Id', reqId);
    if (mapped.headers) {
      Object.entries(mapped.headers).forEach(([k, v]) => c.header(k, v));
    }
    if (mapped.status >= 500) {
      console.error(JSON.stringify({
        level: 'error',
        timestamp: new Date().toISOString(),
        request_id: reqId,
        method: c.req.method,
        path: c.req.path,
        status: mapped.status,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      }));
    }
    return c.json(mapped.body, mapped.status as any);
  });

  // Shallow liveness probe (no DB query, 200 OK)
  app.get('/health', (c) => c.json({ data: { status: 'ok' } }));

  // §1I Rule #26 (P1): deep DB-readiness probe for external uptime monitors.
  // Runs a lightweight `SELECT 1` bounded by a 3s timeout and returns 200
  // (`{ status: 'ok', db: 'connected', uptime }`) or 503 (`{ status: 'degraded',
  // db: 'unreachable' }`). The timeout guarantees the probe itself can never hang
  // when the pool is saturated — a monitor must always get an answer.
  app.get('/api/health', async (c) => {
    const t0 = performance.now();
    const uptime = Math.round(process.uptime());
    try {
      const { probeDb } = await import('./database.js');
      // Server-side 3s statement_timeout: Postgres cancels the probe itself, so a
      // wedged connection is freed immediately rather than held for the pool-wide 30s.
      await probeDb(3000);
      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `db;dur=${dur};desc="queries=1"`);
      c.header('Cache-Control', 'no-store');
      return c.json({ data: { status: 'ok', db: 'connected', uptime } });
    } catch (err) {
      c.header('Cache-Control', 'no-store');
      return c.json(
        { data: { status: 'degraded', db: 'unreachable', uptime }, error: { code: 'UNAVAILABLE', message: 'Database unreachable', details: err instanceof Error ? err.message : String(err) } },
        503,
      );
    }
  });

  // Deep readiness probe (executes SELECT 1 against active pool, 503 if unreachable)
  const readinessCheck = async (c: Context) => {
    const t0 = performance.now();
    try {
      const { getDrizzle } = await import('./database.js');
      const { sql } = await import('drizzle-orm');
      await getDrizzle().select({ one: sql`1` }).from(sql`(VALUES (1))`);
      const dur = Math.round((performance.now() - t0) * 10) / 10;
      c.header('Server-Timing', `db;dur=${dur};desc="queries=1"`);
      return c.json({ data: { status: 'ready', db: 'connected' } });
    } catch (err) {
      return c.json({ error: { code: 'UNAVAILABLE', message: 'Database unreachable', details: err instanceof Error ? err.message : String(err) } }, 503);
    }
  };
  app.get('/ready', readinessCheck);
  app.get('/api/ready', readinessCheck);

  // §1H Layer 3 (P2): build-version probe for the live open-tab update banner.
  // The frontend compares this against its baked-in __APP_BUILD_ID__; a mismatch
  // means a new deploy is live. Must never be cached.
  app.get('/api/health/version', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ data: { buildId: config.buildId, timestamp: Date.now() } });
  });

  // One-time provisioning of bootstrap tenant and first admin, protected by SETUP_TOKEN.
  app.post('/api/setup', async (c) => {
    const token = c.req.header('x-setup-token') ?? '';
    if (!config.setupToken || !safeEqual(token, config.setupToken)) {
      return c.json({ error: { code: 'FORBIDDEN', message: 'Setup is disabled or the token is invalid' } }, 403);
    }
    const { verifySchemaVersion } = await import('./schemaMigrations.js');
    const schemaVersion = await verifySchemaVersion();
    const { tenantId } = await bootstrap();
    return c.json({ data: { status: 'provisioned', tenantId, schemaVersion } });
  });

  // Platform Standards Specification (Page 2): Client Error Ingestion.
  // Hardened (audit Must-fix #3): anonymous by design (captures pre-login crashes)
  // but bounded — Zod-validated, payload-capped, and per-IP capped via the shared
  // rate_limit store (M1). Writes to the structured log sink only, never a table.
  app.post('/api/v1/client-errors', async (c) => {
    const ip = extractClientIp({ header: (n) => c.req.header(n), raw: c.req.raw, env: c.env as any });
    // Hard per-IP cap: 30 error reports / minute, shared across all API instances.
    if (await limitedShared(`client-errors:${ip}`, 30, 60_000)) {
      return c.json({ error: { code: 'RATE_LIMITED', message: 'Too many error reports.' } }, 429);
    }
    // Cap the raw body before parsing (reject oversized payloads early).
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
    const body = result.data;
    const reqId = c.req.header('x-request-id') || crypto.randomUUID();
    const logEntry = {
      level: 'error',
      type: 'client_telemetry_error',
      timestamp: new Date().toISOString(),
      request_id: reqId,
      message: body.message,
      url: body.url ?? '',
      component_stack: body.componentStack ?? '',
      client_ip: ip,
    };
    console.error(JSON.stringify(logEntry));
    return c.json({ data: { recorded: true, requestId: reqId } });
  });

  // Edge Input Validation for sign-in payloads (Security Checklist Item 9)
  const IDENTIFIER_CHAR_REGEX = /^[a-zA-Z0-9._%+-@]+$/;

  const signInPayloadSchema = z.object({
    username: z.string().trim().min(3).max(100).regex(IDENTIFIER_CHAR_REGEX, 'Username contains invalid characters').optional(),
    email: z.string().trim().max(100).email().optional(),
    password: z.string().min(10, 'Password must be at least 10 characters').max(128),
  }).refine((data) => Boolean(data.username || data.email), {
    message: 'Username or email must be between 3 and 100 characters.',
    path: ['identifier'],
  });

  app.post('/api/auth/sign-in/*', async (c, next) => {
    try {
      const rawBody = await c.req.raw.clone().json();
      const parsed = signInPayloadSchema.safeParse(rawBody);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return c.json({
          error: {
            code: 'INVALID_CREDENTIALS_FORMAT',
            message: issue?.message || 'Invalid credentials format.',
            details: parsed.error.issues,
          },
        }, 400);
      }
    } catch {
      return c.json({ error: { code: 'INVALID_PAYLOAD', message: 'Malformed JSON payload.' } }, 400);
    }
    await next();
  });

  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));

  // OpenAPI 3.1.0 Contract and Interactive Documentation (Part A2)
  app.get('/api/v1/openapi.json', async (c) => {
    const { openApiSpec } = await import('./openapi.js');
    c.header('Cache-Control', 'public, max-age=3600');
    return c.json(openApiSpec);
  });
  app.get('/api/v1/docs', async (c) => {
    const { swaggerDocsHtml } = await import('./openapi.js');
    return c.html(swaggerDocsHtml);
  });

  // Realtime change feed (G3). Lives outside buildRouter because the custom router buffers whole responses.
  app.get('/api/v1/events', async (c) => {
    const req: any = { headers: c.req.raw.headers, ip: null };
    await new Promise<void>((resolve, reject) => requireSession(auth)(req, null as any, (e) => (e ? reject(e) : resolve())));
    const actor = req.actor;
    const ability = actor?.ability;
    const tenantId: string = actor.tenantId;
    const TABLE_SUBJECTS: Record<string, string> = {
      items: 'Item',
      bill_of_materials: 'BillOfMaterial',
      bom_lines: 'BillOfMaterial',
      work_orders: 'WorkOrder',
      sales_orders: 'SalesOrder',
      purchase_orders: 'PurchaseOrder',
      suppliers: 'Supplier',
      customers: 'Customer',
      machines: 'Machine',
      plants: 'Plant',
      user_profiles: 'User',
      roles: 'Role',
      audit_logs: 'AuditLog',
      security_policies: 'SecurityPolicy',
    };
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    c.header('X-Accel-Buffering', 'no');
    c.header('ETag', 'W/"sse"'); // hono etag() skips hashing (and so buffering) when ETag is already set
    return streamSSE(c, async (stream) => {
      const off = subscribe(tenantId, (e) => {
        const subject = TABLE_SUBJECTS[e.table];
        if (ability && subject && !ability.can('read', subject as any)) {
          return;
        }
        void stream.writeSSE({ event: 'change', data: JSON.stringify({ table: e.table, id: e.id, op: e.op }) });
      });
      stream.onAbort(off);
      while (!stream.aborted) {
        await stream.writeSSE({ event: 'ping', data: '' });
        await stream.sleep(25_000);
      }
      off();
    });
  });

  // §1G Rule #16.1 — Document Hub + Files migrated to native chained Hono sub-apps
  // (shared `honoSession(auth)` bridge, no bespoke inline auth).
  app.route('/api/v1/document-hub', buildDocumentHubHonoApp(auth));
  app.route('/api/v1/files', buildFilesHonoApp(auth));
  // §1G Rule #16.1 — Export migrated to a native chained Hono sub-app
  // (modules/export/export.hono.ts). Mounted at BOTH prefixes so
  // EventSource('/api/export/stream') and /api/v1/export/download/:taskId keep working.
  app.route('/api/export', buildExportHonoApp(auth));
  app.route('/api/v1/export', buildExportHonoApp(auth));
  // §1G Rule #16.1 — native chained Hono sub-apps (migrated modules). Mounted at the
  // SAME `/api/v1` prefix as the legacy router, so URLs are unchanged. Each migrated
  // module adds its routes to `AppType` (below) for the frontend `hc<AppType>` client.
  app.route('/api/v1', buildCrmHonoApp(auth));
  app.route('/api/v1', buildQualityHonoApp(auth));
  app.route('/api/v1', buildWarehouseHonoApp(auth));
  app.route('/api/v1', buildSalesHonoApp(auth));
  app.route('/api/v1', buildProcurementHonoApp(auth));
  app.route('/api/v1', buildManufacturingHonoApp(auth));
  app.route('/api/v1', buildFinanceHonoApp(auth));
  app.route('/api/v1', buildHrHonoApp(auth));
  app.route('/api/v1', buildEngineeringHonoApp(auth));
  app.route('/api/v1', buildMaintenanceHonoApp(auth));
  app.route('/api/v1', buildPlanningHonoApp(auth));
  app.route('/api/v1', buildAnalyticsHonoApp(auth));
  app.route('/api/v1', buildMasterdataHonoApp(auth));
  app.route('/api/v1', buildApprovalsHonoApp(auth));
  app.route('/api/v1', buildIntegrationsHonoApp(auth));
  app.route('/api/v1', buildOrgHonoApp(auth));
  app.route('/api/v1', buildPlatformHonoApp(auth));
  app.route('/api/v1', buildWorkspaceHonoApp(auth));
  // §1G Rule #16.1 — Production Scheduling Control Tower (Phase 2: issues + QR + role routing).
  app.route('/api/v1', buildProductionSchedulingHonoApp(auth));
  // §1G Rule #16.1 — Identity + BFF migrated to native chained Hono sub-apps.
  // Identity is the auth source of truth; BFF is the cross-module aggregation
  // layer. Both now use the shared `honoSession(auth)` bridge.
  app.route('/api/v1', buildIdentityHonoApp(auth));
  app.route('/api/v1', buildBffHonoApp(auth));
  app.route('/api/v1', buildRouter(auth));

  app.notFound((c) => {
    const reqId = c.res.headers.get('X-Request-Id') || c.req.header('x-request-id') || crypto.randomUUID();
    return c.json({
      error: {
        code: 'NOT_FOUND',
        message: 'Endpoint or resource not found',
        requestId: reqId,
      },
    }, 404);
  });

  return app;
}

/**
 * §1G Rule #16 — End-to-End API Contract SSOT (per-module, de-monolithized).
 *
 * The Hono app remains the single source of truth for every endpoint, payload,
 * query param, and response. However, the MONOLITHIC `AppType` (the return type
 * of the whole `buildApp`) has been REMOVED: instantiating it forced `tsc` to
 * build the type graph of all 22 module sub-apps at once, which OOMs the
 * frontend typecheck as the API grows.
 *
 * Instead, each native chained Hono sub-app (Rule #16.1) exposes its OWN
 * contract type via `apps/api/src/module-types.ts` (e.g. `IdentityAppType`,
 * `SalesAppType`). The frontend consumes only the slice it needs, so `tsc`
 * instantiates just that module's route graph. See
 * `docs/PER_MODULE_API_CONTRACT.md` for the full architecture.
 */
