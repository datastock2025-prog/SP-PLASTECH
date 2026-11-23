/**
 * RLS Cross-Tenant Isolation Test (Enterprise Audit Should-fix #8)
 * ----------------------------------------------------------------------------
 * The audit calls this "the single most valuable test you can add" and notes
 * that "the most important security control in the system is untested".
 *
 * WHY THIS IS A REAL-POSTGRES TEST (not PGlite):
 *   Row-Level Security is only enforced for roles that are NOT superusers and
 *   do NOT have BYPASSRLS. PGlite runs everything as the bootstrap superuser,
 *   so `SET ROLE erp_app` there would either fail (role does not exist) or be
 *   bypassed. The ONLY faithful way to prove tenant isolation is to run against
 *   the real Podman Postgres, connect as the owner, and let `withTx` switch the
 *   session to the non-owner `erp_app` role — exactly the production path.
 *
 * WHAT IT PROVES (per tenant-scoped table):
 *   1. A transaction scoped to tenant A sees ONLY tenant A's rows.
 *   2. A cross-tenant SELECT by primary key returns ZERO rows (not a 403 — the
 *      row is simply invisible, which is the RLS guarantee).
 *   3. A cross-tenant UPDATE / DELETE affects ZERO rows (WITH CHECK + USING).
 *   4. An INSERT that tries to forge another tenant's `tenant_id` is REJECTED
 *      by the WITH CHECK clause.
 *   5. The connected role is genuinely RLS-enforcing (not superuser/BYPASSRLS).
 *
 * RUN:
 *   DATABASE_URL=postgresql://app_user:app_local_only@localhost:5432/sp_plastech \
 *     node --import tsx apps/api/src/security/rls-isolation.postgres.test.ts
 *
 * It is self-contained: it seeds its own two tenants + rows, asserts, and
 * cleans up. It never touches pre-existing data.
 */
import assert from 'node:assert/strict';
import { initNodeDatabase, withTx, getGlobalPool, closeNodeDatabase } from '../database.js';

// Two distinct, well-formed tenant UUIDs. The `4` in the 3rd group marks them
// as v4 UUIDs so any uuid-typed column accepts them.
const TENANT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER = 'rls-isolation-test';

// Every tenant-scoped table that carries an `*_tenant_isolation` RLS policy.
// Kept as (table, insertColumns, insertValues) so the test is data-driven and
// adding a new tenant table is a one-line change.
interface TenantTable {
  name: string;
  /** Columns for the seed INSERT (tenant_id is always injected). */
  columns: string[];
  /** One row of values per tenant; `$T` is replaced with the tenant id. */
  values: string[];
}

const TABLES: TenantTable[] = [
  { name: 'ar_invoices', columns: ['invoice_no', 'customer_name', 'amount'], values: ['RLS-INV', 'RLS Customer', '100.00'] },
  { name: 'finance_payments_receipts', columns: ['reference_no', 'amount'], values: ['RLS-RCPT', '50.00'] },
  { name: 'finance_credit_debit_notes', columns: ['note_no', 'amount'], values: ['RLS-NOTE', '25.00'] },
  { name: 'finance_reports', columns: ['report_code', 'report_name'], values: ['RLS-RPT', 'RLS Report'] },
];

function ownerPool() {
  const pool = getGlobalPool();
  assert.ok(pool, 'global pool must be initialised by initNodeDatabase()');
  return pool;
}

async function seedAsOwner(table: TenantTable, tenantId: string): Promise<string> {
  // Seed through the OWNER connection (the pool's default role), bypassing RLS
  // so we can create rows for BOTH tenants. This mirrors how migrations/backfills
  // write data; the app itself always goes through withTx (erp_app).
  const pool = ownerPool();
  const cols = ['tenant_id', ...table.columns];
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  const res = await pool.query<{ id: string }>(
    `INSERT INTO ${table.name} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING id`,
    [tenantId, ...table.values],
  );
  return res.rows[0].id;
}

async function cleanupAsOwner(table: TenantTable): Promise<void> {
  const pool = ownerPool();
  await pool.query(`DELETE FROM ${table.name} WHERE tenant_id = ANY($1::uuid[])`, [[TENANT_A, TENANT_B]]);
}

async function run() {
  console.log('🔒 [RLS Cross-Tenant Isolation Suite] Proving tenant isolation at the database layer...');
  await initNodeDatabase();

  // 0. The connected role MUST be RLS-enforcing. If it is a superuser or has
  //    BYPASSRLS, every assertion below would be a false pass — fail loudly.
  await withTx({ tenantId: TENANT_A, userId: USER }, async (client) => {
    const { rows } = await client.query<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>(
      `SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    const role = rows[0];
    assert.ok(role, 'current_user must exist in pg_roles');
    assert.equal(role.rolsuper, false, `RLS is NOT enforced: role "${role.rolname}" is SUPERUSER`);
    assert.equal(role.rolbypassrls, false, `RLS is NOT enforced: role "${role.rolname}" has BYPASSRLS`);
    console.log(`   ✓ connected as "${role.rolname}" (NOSUPERUSER, NOBYPASSRLS) — RLS is enforced`);
  });

  let checked = 0;
  for (const table of TABLES) {
    const idA = await seedAsOwner(table, TENANT_A);
    const idB = await seedAsOwner(table, TENANT_B);

    try {
      // 1 + 2. Tenant A sees only its own row; tenant B's row is invisible.
      await withTx({ tenantId: TENANT_A, userId: USER }, async (client) => {
        const own = await client.query(`SELECT id FROM ${table.name} WHERE id = $1`, [idA]);
        assert.equal(own.rowCount, 1, `${table.name}: tenant A must see its own row`);

        const cross = await client.query(`SELECT id FROM ${table.name} WHERE id = $1`, [idB]);
        assert.equal(cross.rowCount, 0, `${table.name}: tenant A must NOT see tenant B's row (RLS leak!)`);

        const all = await client.query(`SELECT tenant_id FROM ${table.name}`);
        for (const r of all.rows) {
          assert.equal(r.tenant_id, TENANT_A, `${table.name}: tenant A saw a foreign tenant_id ${r.tenant_id}`);
        }
      });

      // 3. Cross-tenant UPDATE / DELETE affect ZERO rows.
      await withTx({ tenantId: TENANT_A, userId: USER }, async (client) => {
        const upd = await client.query(`UPDATE ${table.name} SET tenant_id = tenant_id WHERE id = $1`, [idB]);
        assert.equal(upd.rowCount, 0, `${table.name}: cross-tenant UPDATE must affect 0 rows`);

        const del = await client.query(`DELETE FROM ${table.name} WHERE id = $1`, [idB]);
        assert.equal(del.rowCount, 0, `${table.name}: cross-tenant DELETE must affect 0 rows`);
      });

      // 4. Forging another tenant's tenant_id on INSERT is rejected by WITH CHECK.
      await withTx({ tenantId: TENANT_A, userId: USER }, async (client) => {
        const cols = ['tenant_id', ...table.columns];
        const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
        await assert.rejects(
          () => client.query(`INSERT INTO ${table.name} (${cols.join(', ')}) VALUES (${placeholders})`, [TENANT_B, ...table.values]),
          (e: any) => /row-level security|violates row-level security policy/i.test(String(e?.message ?? e)),
          `${table.name}: forging tenant_id must be rejected by the RLS WITH CHECK clause`,
        );
      });

      checked++;
      console.log(`   ✓ ${table.name}: isolation verified (select / update / delete / insert)`);
    } finally {
      await cleanupAsOwner(table);
    }
  }

  await closeNodeDatabase(ownerPool());
  console.log(`\n✅ RLS isolation: all assertions passed across ${checked} tenant-scoped table(s).`);
}

run().catch((e) => {
  console.error('\n❌ RLS isolation suite FAILED:', e?.message ?? e);
  process.exitCode = 1;
});
