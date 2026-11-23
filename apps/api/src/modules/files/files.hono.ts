// ============================================================================
// §1J Platform-Agnostic Object Storage — HTTP surface (Rules #27-#30)
// ----------------------------------------------------------------------------
// This route module is the ONLY place the app exposes object storage over HTTP.
// It imports the pure `StoragePort` via the `getStorage()` factory and NEVER
// touches a vendor SDK (Rule #27) or the concrete adapter (Rule #28). Swapping
// R2 -> MinIO -> S3 is a pure env change; this file never changes.
//
// §1G Rule #16.1 — migrated from the standalone `filesRoutes` Hono instance
// (modules/files/files.route.ts, now deleted per §1K Rule #31) to a native
// chained Hono sub-app factory `buildFilesHonoApp(auth)` that uses the shared
// `honoSession(auth)` bridge (no bespoke inline auth).
//
// Mounted at `/api/v1/files` in app.ts, so paths here are RELATIVE to that:
//   POST /presign-upload    -> { uploadUrl, key, expiresIn }
//   GET  /:id/download-url  -> { downloadUrl, key, expiresIn }
//
// Rule #29: 100% private buckets, presigned URLs only, UUID flat keys, no
// object tagging/ACLs. Rule #30: config is env-validated in config.ts.
// ============================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { getStorage } from '../../infrastructure/storage/index.js';
import { StorageError } from '../../infrastructure/storage/s3-fetch.adapter.js';
import { AppError } from '../../core/errors.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

// Rule #29: flat, collision-free, tenant-scoped keys. No user-supplied path
// segments ever reach the object store (prevents traversal + overwrite).
const SAFE_EXT = /^[a-z0-9]{1,8}$/i;
function buildObjectKey(tenantId: string, fileName: string | undefined): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  let ext = '';
  if (fileName && fileName.includes('.')) {
    const raw = fileName.split('.').pop() || '';
    if (SAFE_EXT.test(raw)) ext = `.${raw.toLowerCase()}`;
  }
  return `uploads/${tenantId}/${yyyy}/${mm}/${randomUUID()}${ext}`;
}

const presignUploadSchema = z.object({
  fileName: z.string().max(255).optional(),
  contentType: z.string().min(1).max(255),
  expiresIn: z.number().int().positive().max(604800).optional(),
});

// Rule #13 (centralized error translation): the factory fails fast when the
// storage env is missing (Rule #30). Translate that into a clean 503 so the
// client sees an actionable "not configured" signal instead of a raw 500.
function resolveStorage() {
  try {
    return getStorage();
  } catch (err) {
    throw new AppError(
      503,
      'STORAGE_NOT_CONFIGURED',
      err instanceof Error ? err.message : 'Object storage is not configured'
    );
  }
}

/**
 * §1G Rule #16.1 — native chained Hono sub-app factory.
 * Mounted at `/api/v1/files` in app.ts.
 */
export function buildFilesHonoApp(auth: Auth) {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  // Shared session bridge — resolves the actor via the SAME requireSession logic
  // used by every other migrated module (no bespoke inline auth).
  app.use('*', honoSession(auth));

  // POST /presign-upload — client uploads directly to the object store.
  app.post('/presign-upload', async (c) => {
    const actor = c.get('actor') as Actor | undefined;
    const body = await c.req.json().catch(() => ({}));
    const parsed = presignUploadSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid presign-upload payload', parsed.error.flatten());
    }
    const { fileName, contentType, expiresIn } = parsed.data;
    const key = buildObjectKey(actor?.tenantId ?? '', fileName);
    try {
      const storage = resolveStorage();
      const uploadUrl = await storage.getPresignedUploadUrl({ key, contentType, expiresIn });
      return c.json({
        data: {
          uploadUrl,
          key,
          expiresIn: expiresIn ?? 900,
          method: 'PUT',
          headers: { 'Content-Type': contentType },
        },
      });
    } catch (err) {
      if (err instanceof StorageError) {
        throw new AppError(502, 'STORAGE_UNAVAILABLE', err.message, { key: err.key });
      }
      throw err;
    }
  });

  // GET /:id/download-url — `:id` is the object key (URL-encoded).
  app.get('/:id/download-url', async (c) => {
    const key = decodeURIComponent(c.req.param('id'));
    if (!key || key.includes('..')) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid object key');
    }
    const expiresInRaw = c.req.query('expiresIn');
    const expiresIn = expiresInRaw ? Number(expiresInRaw) : undefined;
    if (expiresIn !== undefined && (!Number.isInteger(expiresIn) || expiresIn <= 0 || expiresIn > 604800)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'expiresIn must be a positive integer <= 604800');
    }
    try {
      const storage = resolveStorage();
      const exists = await storage.exists(key);
      if (!exists) {
        throw new AppError(404, 'NOT_FOUND', `Object '${key}' not found`);
      }
      const downloadUrl = await storage.getPresignedDownloadUrl({ key, expiresIn });
      return c.json({
        data: { downloadUrl, key, expiresIn: expiresIn ?? 3600, method: 'GET' },
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof StorageError) {
        throw new AppError(502, 'STORAGE_UNAVAILABLE', err.message, { key: err.key });
      }
      throw err;
    }
  });

  return app;
}
