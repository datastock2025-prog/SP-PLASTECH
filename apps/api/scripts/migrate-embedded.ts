/**
 * One-shot: start the embedded Postgres, apply db/migrations via dbmate, stop.
 *
 * The E2E gate (playwright.config.ts) runs the middleware against its embedded
 * Postgres so the suite never depends on a running Podman container. The
 * embedded data dir (.pgdata) is created empty, so migrations must be applied
 * once before the middleware can boot (verifySchemaVersion requires
 * schema_migrations to exist).
 *
 * Usage: npx tsx middleware/scripts/migrate-embedded.ts
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const dataDir = resolve(repoRoot, 'apps/api/.pgdata');
const migrationsDir = resolve(repoRoot, 'db/migrations');
const port = Number(process.env.EMBEDDED_PG_PORT ?? 54329);
const database = 'reboot_auth';
const url = `postgres://postgres:postgres@localhost:${port}/${database}?sslmode=disable`;

async function main() {
  const initialised = existsSync(resolve(dataDir, 'PG_VERSION'));
  const server = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: true,
    // The migrations contain UTF-8 characters (e.g. the rupee sign). A default
    // Windows initdb picks the WIN1252 encoding, which rejects them. Force a
    // UTF8 cluster with the C locale so the SQL applies verbatim on any host.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: (m: unknown) => { if (process.env.PG_DEBUG) console.log('[pg]', String(m)); },
    onError: (e: unknown) => console.error('[pg]', e),
  });

  if (!initialised) await server.initialise();
  await server.start();
  console.log(`[migrate-embedded] postgres up on :${port} (dataDir=${dataDir})`);

  try {
    const res = spawnSync(
      'npx',
      ['dbmate', '--no-dump-schema', '--migrations-dir', migrationsDir, '--url', url, 'up'],
      {
        cwd: repoRoot,
        stdio: 'inherit',
        shell: true,
        // The embedded Postgres inherits the Windows client encoding (WIN1252),
        // which cannot represent UTF-8 characters in the migrations (e.g. the
        // rupee sign). Force UTF8 so the migration SQL is accepted verbatim.
        env: { ...process.env, PGCLIENTENCODING: 'UTF8' },
      },
    );
    if (res.status !== 0) throw new Error(`dbmate exited with code ${res.status}`);
    console.log('[migrate-embedded] migrations applied');
  } finally {
    await server.stop();
    console.log('[migrate-embedded] postgres stopped');
  }
}

main().catch((e) => {
  console.error('[migrate-embedded] fatal', e);
  process.exit(1);
});
