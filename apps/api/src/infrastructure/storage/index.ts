/**
 * §1J Rules #28 & #30 — env-driven singleton factory for the storage port.
 *
 * Reads the validated env config (Rule #30) and exports a single `storage:
 * StoragePort`. Business logic and Hono routes import ONLY this module (or the
 * port type) — never `aws4fetch` directly (Rule #28).
 *
 * Switching between Cloudflare R2, local MinIO, AWS S3, Backblaze B2, or
 * Supabase Storage is a pure `.env` change — zero code changes.
 */
import { env } from '../../config.js';
import type { StoragePort } from '../../core/ports/storage.port.js';
import { S3FetchStorageAdapter } from './s3-fetch.adapter.js';

let instance: StoragePort | null = null;

/**
 * Build (once) and return the configured storage adapter.
 *
 * Rule #30 — fail fast: if the driver is `s3` but any required S3 variable is
 * missing, throw a clear error at first use rather than failing mid-upload.
 */
export function getStorage(): StoragePort {
  if (instance) return instance;

  const driver = env.STORAGE_DRIVER ?? 's3';

  if (driver === 'local') {
    // A local filesystem adapter can be dropped in here later without touching
    // any consumer — the port surface is identical.
    throw new Error(
      "STORAGE_DRIVER='local' is not implemented yet. Set STORAGE_DRIVER=s3 and configure S3_* variables.",
    );
  }

  const endpoint = env.S3_ENDPOINT;
  const bucket = env.S3_BUCKET;
  const accessKeyId = env.S3_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY;

  const missing = (
    [
      ['S3_ENDPOINT', endpoint],
      ['S3_BUCKET', bucket],
      ['S3_ACCESS_KEY_ID', accessKeyId],
      ['S3_SECRET_ACCESS_KEY', secretAccessKey],
    ] as const
  )
    .filter(([, v]) => !v)
    .map(([k]) => k);

  if (missing.length) {
    throw new Error(
      `Object storage is not configured. Missing required env: ${missing.join(', ')}. ` +
        'Set these in .env (see .env.example) or set STORAGE_DRIVER=local.',
    );
  }

  instance = new S3FetchStorageAdapter({
    endpoint: endpoint!,
    region: env.S3_REGION ?? 'auto',
    bucket: bucket!,
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
    presignUploadExpiry: env.S3_PRESIGN_UPLOAD_EXPIRY ?? 900,
    presignDownloadExpiry: env.S3_PRESIGN_DOWNLOAD_EXPIRY ?? 3600,
  });

  return instance;
}

/** Test seam — reset the singleton (used by unit tests). */
export function resetStorage(): void {
  instance = null;
}

export type { StoragePort } from '../../core/ports/storage.port.js';
