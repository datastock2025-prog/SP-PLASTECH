/**
 * §1J Rule #28 — Ports & Adapters Isolation (P0).
 *
 * The pure object-storage port. This file has ZERO external imports so it can be
 * depended on by business logic and Hono routes on any runtime (Node, Bun, Deno,
 * Cloudflare Workers) without pulling in a vendor SDK.
 *
 * The concrete adapter (`S3FetchStorageAdapter`, built on `aws4fetch` + Web
 * `fetch`) lives in `infrastructure/storage/s3-fetch.adapter.ts`. Business code
 * imports ONLY this port — never `aws4fetch` directly.
 */

/** Options for a server-side upload of an object body. */
export interface UploadOptions {
  /** Flat, server-generated object key, e.g. `uploads/2026/<uuid>.pdf`. */
  key: string;
  /** The object body. */
  body: Uint8Array | ArrayBuffer | string | Blob;
  /** MIME type stored as the object's `Content-Type`. */
  contentType: string;
}

/** Options for minting a presigned PUT URL the browser uploads to directly. */
export interface PresignUploadOptions {
  key: string;
  contentType: string;
  /** Seconds until the URL expires. Defaults to the adapter's configured value. */
  expiresIn?: number;
}

/** Options for minting a presigned GET URL the browser downloads from. */
export interface PresignDownloadOptions {
  key: string;
  /** Seconds until the URL expires. Defaults to the adapter's configured value. */
  expiresIn?: number;
}

/**
 * The single object-storage contract the whole app depends on.
 *
 * Rule #29 — lowest-common-denominator S3 operations only: no object tagging, no
 * per-object ACLs, 100% private buckets, presigned URLs for all client access.
 */
export interface StoragePort {
  /** Upload an object body server-side. */
  upload(options: UploadOptions): Promise<void>;

  /** Mint a presigned PUT URL for a direct browser upload. */
  getPresignedUploadUrl(options: PresignUploadOptions): Promise<string>;

  /** Mint a presigned GET URL for a direct browser download. */
  getPresignedDownloadUrl(options: PresignDownloadOptions): Promise<string>;

  /** Delete an object. Idempotent — deleting a missing key is not an error. */
  delete(key: string): Promise<void>;

  /** Whether an object exists (HTTP `HEAD`). */
  exists(key: string): Promise<boolean>;
}
