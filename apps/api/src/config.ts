import { createEnv } from '@t3-oss/env-core';
import { z } from 'zod';
import { resolveDevSecret as resolveDevSecretNode } from './config.node.js';

// T3 Env Schema for strict enterprise environment validation
export const env = createEnv({
  server: {
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.string().optional(),
    PORT: z.coerce.number().default(4000),
    AUTH_PORT: z.coerce.number().optional(),
    BETTER_AUTH_SECRET: z.string().default(''),
    BETTER_AUTH_URL: z.string().optional(),
    AUTH_TRUSTED_ORIGINS: z.string().default('http://localhost:3000,http://127.0.0.1:3000'),
    DATABASE_URL: z.string().optional(),
    AUTH_DATABASE_URL: z.string().optional(),
    EMBEDDED_PG_PORT: z.coerce.number().default(54329),
    TENANT_CODE: z.string().default('SP-PLASTECH'),
    TENANT_NAME: z.string().default('SP-PLASTECH Polymer Solutions'),
    SETUP_TOKEN: z.string().default(''),
    BOOTSTRAP_ADMIN_EMAIL: z.string().default(''),
    BOOTSTRAP_ADMIN_USERNAME: z.string().default('admin'),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().default(''),
    BOOTSTRAP_ADMIN_NAME: z.string().default('System Administrator'),
    // §1J Rule #30 — env-validated object-storage config (fail fast).
    STORAGE_DRIVER: z.enum(['s3', 'local']).default('s3'),
    S3_ENDPOINT: z.string().optional(),
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: z.string().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_PRESIGN_UPLOAD_EXPIRY: z.coerce.number().default(900),
    S3_PRESIGN_DOWNLOAD_EXPIRY: z.coerce.number().default(3600),
    // Audit Should-fix #7 — env-driven slow-query threshold (ms). Queries slower
    // than this emit a structured `slow_query` log line AND increment a counter.
    SLOW_QUERY_MS: z.coerce.number().default(500),
    // §1H Layer 3 — build id baked at deploy time, surfaced by /api/health/version.
    GIT_SHA: z.string().optional(),
    // Skill 4 — trust X-Forwarded-For / X-Real-IP only when explicitly enabled.
    TRUST_PROXY: z.string().optional(),
  },
  runtimeEnv: typeof process !== 'undefined' ? process.env : {},
});

// Runtime-agnostic configuration. On Node the values come from process.env / T3 env at
// start-up; on Cloudflare Workers `configure(env)` is called with the bindings.
const read = (rawEnv: Record<string, any>) => {
  const merged = { ...env, ...rawEnv };
  const port = Number(merged.PORT ?? merged.AUTH_PORT ?? 4000);
  return {
    isProd: merged.NODE_ENV === 'production' || merged.APP_ENV === 'production',
    port,
    secret: String(merged.BETTER_AUTH_SECRET ?? ''),
    baseURL: String(merged.BETTER_AUTH_URL ?? `http://localhost:${port}`),
    trustedOrigins: String(merged.AUTH_TRUSTED_ORIGINS ?? 'http://localhost:3000,http://127.0.0.1:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    databaseUrl: String(merged.AUTH_DATABASE_URL ?? merged.DATABASE_URL ?? ''),
    // §1H Layer 3 — build id surfaced by GET /api/health/version (no direct
    // process.env read in route handlers; see Skill 4 portability rule).
    buildId: String(merged.GIT_SHA ?? env.GIT_SHA ?? 'dev'),
    // Skill 4 — proxy-trust flag for secure client-IP extraction (core/ip.ts).
    trustProxy: String(merged.TRUST_PROXY ?? 'false') === 'true',
    // Audit Should-fix #7 — configurable slow-query threshold (default 500ms).
    slowQueryMs: Number(merged.SLOW_QUERY_MS ?? 500),
    tenantCode: String(merged.TENANT_CODE ?? 'SP-PLASTECH'),
    tenantName: String(merged.TENANT_NAME ?? 'SP-PLASTECH Polymer Solutions'),
    setupToken: String(merged.SETUP_TOKEN ?? ''),
    bootstrapAdmin: {
      email: String(merged.BOOTSTRAP_ADMIN_EMAIL ?? ''),
      username: String(merged.BOOTSTRAP_ADMIN_USERNAME ?? 'admin'),
      password: String(merged.BOOTSTRAP_ADMIN_PASSWORD ?? ''),
      name: String(merged.BOOTSTRAP_ADMIN_NAME ?? 'System Administrator'),
    },
  };
};

export const config = { root: '', ...read(typeof process !== 'undefined' ? process.env : {}) };

export function configure(rawEnv: Record<string, any>) {
  Object.assign(config, read(rawEnv));
  if (!config.secret) throw new Error('BETTER_AUTH_SECRET is required');
  assertDatabaseTarget();
}

// Hosts that are only ever valid for a local development database.
const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'db', 'host.containers.internal', 'host.docker.internal']);

/** Extract the hostname from a postgres connection string, or null if unparseable. */
function dbHost(connectionString: string): string | null {
  if (!connectionString) return null;
  try {
    // postgres://user:pass@host:port/db  ->  host
    const withoutScheme = connectionString.replace(/^[a-z]+:\/\//i, '');
    const afterCreds = withoutScheme.includes('@') ? withoutScheme.split('@').pop()! : withoutScheme;
    const hostPort = afterCreds.split('/')[0];
    const host = hostPort.split(':')[0];
    return host ? host.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Phase 3 — dev/prod database guard.
 *
 * Prevents the two most dangerous misconfigurations:
 *   - a local dev build pointing at a remote/production database, and
 *   - a production build pointing at a local/dev database.
 *
 * Set ALLOW_REMOTE_DB_IN_DEV=true to deliberately override the dev check
 * (e.g. when testing against a staging database from a laptop).
 */
export function assertDatabaseTarget(): void {
  const host = dbHost(config.databaseUrl);
  if (!host) return; // no DB configured (e.g. embedded Postgres) — nothing to guard

  const isLocal = LOCAL_DB_HOSTS.has(host);

  if (config.isProd && isLocal) {
    throw new Error(
      `Refusing to start: production build is pointed at a local database host '${host}'. ` +
        `Set DATABASE_URL to the production database.`,
    );
  }

  if (!config.isProd && !isLocal && process.env.ALLOW_REMOTE_DB_IN_DEV !== 'true') {
    throw new Error(
      `Refusing to start: development build is pointed at a non-local database host '${host}'. ` +
        `Local dev must use the Podman database. Set ALLOW_REMOTE_DB_IN_DEV=true to override.`,
    );
  }
}

export function resolveDevSecret(): string {
  return resolveDevSecretNode(config.root, config.secret, config.isProd);
}
