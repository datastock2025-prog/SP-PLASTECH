/**
 * Node-only configuration bootstrap (B1-013).
 *
 * Everything in this module touches Node built-ins (`node:path`, `node:url`,
 * `node:fs`, `node:crypto`) or the `dotenv` package, so it must ONLY be imported
 * from the Node entrypoint (`server.ts`). Keeping it out of `config.ts` lets the
 * core config module stay free of `node:*` imports and remain portable to
 * edge/Workers targets.
 *
 * Importing this module has one side effect: it loads `.env` files into
 * `process.env` before `config.ts` reads them.
 */
import dotenv from 'dotenv';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

// Load .env from the repo root and the app dir (first match wins per dotenv).
try {
  const here = dirname(fileURLToPath(import.meta.url));
  dotenv.config({ path: resolve(here, '../../.env') });
  dotenv.config({ path: resolve(here, '../.env') });
  dotenv.config();
} catch {
  // Ignore in restricted environments.
}

/**
 * Resolve the dev secret from `.dev-secret` (creating it on first run), or fall
 * back to a fixed dev-only value. Production must supply BETTER_AUTH_SECRET.
 */
export function resolveDevSecret(root: string, secret: string, isProd: boolean): string {
  if (secret) return secret;
  if (isProd) throw new Error('BETTER_AUTH_SECRET is required in production');
  try {
    const file = resolve(root, '.dev-secret');
    if (existsSync(file)) return readFileSync(file, 'utf8').trim();
    const generated = randomBytes(48).toString('hex');
    writeFileSync(file, generated, { mode: 0o600 });
    return generated;
  } catch {
    return '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  }
}
