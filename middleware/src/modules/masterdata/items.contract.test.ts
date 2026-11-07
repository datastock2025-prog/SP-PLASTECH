import assert from 'node:assert/strict';
import { eq, inArray } from 'drizzle-orm';
import { initNodeDatabase, getDrizzle, getGlobalPool, closeNodeDatabase, schema } from '../../database.js';
import { verifySchemaVersion } from '../../schemaMigrations.js';
import { itemRepository } from './items.repository.js';

export async function runItemContractTests() {
  console.log('🧪 [Real PostgreSQL Contract Test] Starting Item Master Contract, BFF Projection & OCC Verification...');
  const t0 = performance.now();

  await initNodeDatabase();
  await verifySchemaVersion();
  const db = getDrizzle() as any;

  // Ensure two real isolated test tenants exist in the real PostgreSQL `tenants` table
  const tenantA = '11111111-1111-4111-8111-111111111101';
  const tenantB = '22222222-2222-4222-8222-222222222202';
  const actor = 'real-pg-contract-runner';
  const testCode = `CONTRACT-PG-${Date.now()}`;

  await db
    .insert(schema.tenants)
    .values([
      { id: tenantA, code: 'TEST_TENANT_A', name: 'Test Tenant A' },
      { id: tenantB, code: 'TEST_TENANT_B', name: 'Test Tenant B' },
    ])
    .onConflictDoNothing();

  try {
    // 1. Contract: Create item in real PostgreSQL `items` table with version = 1
    const item = await itemRepository.create(
      db,
      tenantA,
      {
        code: testCode,
        name: 'High Precision Cap 28mm',
        category: 'Finished Good',
        entityType: 'Finished Molded Component',
        unit: 'NOS',
        stock: '250',
        minStock: '50',
        reorderPoint: '300',
        cost: '0.5200',
        sellingPrice: '0.9500',
        partWeightGrams: '12.40',
        runnerWeightGrams: '1.20',
        cavityCount: 8,
        cycleTimeSeconds: '18.50',
        moldCode: 'MOLD-CAP-08',
        approval: 'approved',
        status: 'active',
        description: 'Extended technical description stored in real PostgreSQL table',
      },
      actor
    );

    assert.ok(item.id, 'Item must have generated UUID from PostgreSQL gen_random_uuid()');
    assert.equal(item.version, 1, 'Initial version must be 1');
    assert.equal(item.tenantId, tenantA);
    console.log('  ✔ Contract 1: Item created in real PostgreSQL `items` table with version = 1 & tenant isolation');

    // 2. Contract: Read full item detail by code
    const byCode = await itemRepository.findByCode(db, tenantA, testCode);
    assert.ok(byCode);
    assert.equal(byCode?.id, item.id);
    assert.equal(byCode?.code, testCode);
    console.log('  ✔ Contract 2: Read item by code from real PostgreSQL table');

    // 3. Contract: Multi-tenant boundary enforcement
    const crossTenant = await itemRepository.findByCode(db, tenantB, testCode);
    assert.equal(crossTenant, null, 'Tenant B must NOT access Tenant A records');
    console.log('  ✔ Contract 3: Multi-tenant boundary verified on real PostgreSQL table');

    // 4. Contract: OCC Atomic Update (version 1 -> 2)
    const updated = await itemRepository.update(
      db,
      tenantA,
      item.id,
      1,
      {
        name: 'High Precision Cap 28mm Revision B',
        cycleTimeSeconds: '17.80',
      },
      actor
    );

    assert.ok(updated, 'Valid OCC update must return updated entity');
    assert.equal(updated.version, 2, 'Version must increment from 1 to 2');
    assert.equal(updated.name, 'High Precision Cap 28mm Revision B');
    console.log('  ✔ Contract 4: Atomic OCC update (version 1 -> 2) verified in PostgreSQL');

    // 5. Contract: Stale OCC Rejection (stale version 1 on version 2 entity)
    const staleAttempt = await itemRepository.update(
      db,
      tenantA,
      item.id,
      1,
      { name: 'Stale attempt that must fail' },
      actor
    );

    assert.equal(staleAttempt, null, 'Stale OCC update must return null (409 Conflict)');
    console.log('  ✔ Contract 5: Stale OCC update rejected');

    // 6. Contract: Single-Pass Window Count & BFF Lean Projection on Real PostgreSQL Table
    const leanPage = await itemRepository.findLeanPaginated(db, tenantA, { page: 1, limit: 10, search: testCode });
    assert.equal(leanPage.meta.total, 1);
    assert.equal(leanPage.data[0]?.code, testCode);
    assert.equal(leanPage.data[0]?.stockHealth, 'LOW_STOCK', 'Stock 250 <= reorderPoint 300 computed as LOW_STOCK');
    assert.equal(leanPage.data[0]?._normalized, true);
    assert.equal((leanPage.data[0] as any)?.description, undefined, 'BFF lean projection strips heavy description');
    console.log('  ✔ Contract 6: BFF Lean SQL projection & single-pass window count verified on real PostgreSQL table');

    // 7. Contract: Soft delete governance
    const deleted = await itemRepository.softDelete(db, tenantA, item.id, actor);
    assert.equal(deleted, true);
    const afterDelete = await itemRepository.findByCode(db, tenantA, testCode);
    assert.equal(afterDelete, null, 'Soft-deleted items must be excluded');
    console.log('  ✔ Contract 7: Soft delete exclusion verified');

    const dur = Math.round(performance.now() - t0);
    console.log(`\n🎉 ALL 7 REAL POSTGRESQL CONTRACT TESTS PASSED in ${dur}ms!\n`);
  } finally {
    // Clean up test artifacts from real PostgreSQL tables
    await db.delete(schema.auditLogs).where(inArray(schema.auditLogs.tenantId, [tenantA, tenantB]));
    await db.delete(schema.items).where(inArray(schema.items.tenantId, [tenantA, tenantB]));
    await db.delete(schema.tenants).where(inArray(schema.tenants.id, [tenantA, tenantB]));
    const pool = getGlobalPool();
    if (pool) await closeNodeDatabase(pool);
  }
}

runItemContractTests().catch((err) => {
  console.error('❌ Real PostgreSQL Contract test failed:', err);
  process.exit(1);
});
