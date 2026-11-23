/**
 * §1J Rules #27 & #29 — the concrete S3-compatible storage adapter.
 *
 * Rule #27 — No vendor SDKs: this adapter uses ONLY `aws4fetch` (`AwsClient`) and
 * the standard Web `fetch` / `Request` APIs, so it runs unchanged on Node, Bun,
 * Deno, and Cloudflare Workers. It never imports `@aws-sdk/client-s3`,
 * `@cloudflare/workers-types` (`R2Bucket`), or `@supabase/storage-js`.
 *
 * Rule #29 — Lowest-common-denominator S3 operations: no object tagging, no
 * per-object ACLs, 100% private buckets, presigned URLs for all client access,
 * path-style URLs, and a descriptive `StorageError` (HTTP status, no secret keys)
 * when a request fails.
 */
import { AwsClient } from 'aws4fetch';
import type {
  StoragePort,
  UploadOptions,
  PresignUploadOptions,
  PresignDownloadOptions,
} from '../../core/ports/storage.port.js';

/**
 * Rule #13 (centralized error translation) applied to the storage plane.
 * Carries the upstream HTTP status and a safe message — never the secret key.
 */
export class StorageError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly key?: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

export interface S3FetchStorageConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  presignUploadExpiry: number;
  presignDownloadExpiry: number;
}

export class S3FetchStorageAdapter implements StoragePort {
  private readonly client: AwsClient;
  private readonly endpoint: string;
  private readonly bucket: string;
  private readonly presignUploadExpiry: number;
  private readonly presignDownloadExpiry: number;

  constructor(config: S3FetchStorageConfig) {
    // Rule #30 — trailing slashes stripped safely so `${endpoint}/${bucket}/${key}`
    // never produces a double slash.
    this.endpoint = config.endpoint.replace(/\/+$/, '');
    this.bucket = config.bucket;
    this.presignUploadExpiry = config.presignUploadExpiry;
    this.presignDownloadExpiry = config.presignDownloadExpiry;
    this.client = new AwsClient({
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      service: 's3',
      region: config.region,
    });
  }

  /** Rule #29 — path-style URL so the same code works on MinIO, R2, and AWS S3. */
  private objectUrl(key: string): string {
    return `${this.endpoint}/${this.bucket}/${key}`;
  }

  async upload({ key, body, contentType }: UploadOptions): Promise<void> {
    const res = await this.client.fetch(this.objectUrl(key), {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: body as BodyInit,
    });
    if (!res.ok) {
      throw new StorageError(res.status, `Upload failed for key '${key}'`, key);
    }
  }

  async getPresignedUploadUrl({ key, contentType, expiresIn }: PresignUploadOptions): Promise<string> {
    const url = new URL(this.objectUrl(key));
    url.searchParams.set('X-Amz-Expires', String(expiresIn ?? this.presignUploadExpiry));
    const signed = await this.client.sign(
      new Request(url, { method: 'PUT', headers: { 'Content-Type': contentType } }),
      { aws: { signQuery: true } },
    );
    return signed.url;
  }

  async getPresignedDownloadUrl({ key, expiresIn }: PresignDownloadOptions): Promise<string> {
    const url = new URL(this.objectUrl(key));
    url.searchParams.set('X-Amz-Expires', String(expiresIn ?? this.presignDownloadExpiry));
    const signed = await this.client.sign(new Request(url, { method: 'GET' }), {
      aws: { signQuery: true },
    });
    return signed.url;
  }

  async delete(key: string): Promise<void> {
    const res = await this.client.fetch(this.objectUrl(key), { method: 'DELETE' });
    // S3 DELETE is idempotent: a 404 means the object is already gone.
    if (!res.ok && res.status !== 404) {
      throw new StorageError(res.status, `Delete failed for key '${key}'`, key);
    }
  }

  async exists(key: string): Promise<boolean> {
    const res = await this.client.fetch(this.objectUrl(key), { method: 'HEAD' });
    if (res.status === 404) return false;
    if (!res.ok) {
      throw new StorageError(res.status, `HEAD failed for key '${key}'`, key);
    }
    return true;
  }
}
