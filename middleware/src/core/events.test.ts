import assert from 'node:assert/strict';
import { inArray } from 'drizzle-orm';
import { initNodeDatabase, getDrizzle, getGlobalPool, closeNodeDatabase, schema } from '../database.js';
import { verifySchemaVersion } from '../schemaMigrations.js';
import { dispatchChange, subscribe, type ChangeEvent } from './events.js';

// Real erp_notify trigger on Real PostgreSQL -> dispatchChange -> tenant-filtered subscribers.
const A = '11111111-1111-4111-8111-111111111131';
const B = '22222222-2222-4222-8222-222222222232';

await initNodeDatabase();
await verifySchemaVersion();
const db = getDrizzle() as any;
const pgPool = getGlobalPool()!;
const listenerClient = await pgPool.connect();

await db
  .insert(schema.tenants)
  .values([
    { id: A, code: 'EVT_TEST_A', name: 'Events Test Tenant A' },
    { id: B, code: 'EVT_TEST_B', name: 'Events Test Tenant B' },
  ])
  .onConflictDoNothing();

try {
  const gotA: ChangeEvent[] = [];
  const gotB: ChangeEvent[] = [];
  const offA = subscribe(A, (e) => gotA.push(e));
  subscribe(B, (e) => gotB.push(e));

  listenerClient.on('notification', (msg) => {
    if (msg.channel === 'erp_changes') dispatchChange(msg.payload);
  });
  await listenerClient.query('LISTEN erp_changes');

  const [{ id }] = (
    await pgPool.query<{ id: string }>(
      `INSERT INTO qc_inspections (tenant_id, inspection_no, doc_id, item_code) VALUES ($1, 'QC-EVT-1', 'WO-1', 'CAP') RETURNING id`,
      [A]
    )
  ).rows;
  await pgPool.query(`UPDATE qc_inspections SET notes = 'y' WHERE id = $1`, [id]);
  await pgPool.query(`UPDATE qc_inspections SET deleted_at = now() WHERE id = $1`, [id]);
  await new Promise((r) => setTimeout(r, 100));

  assert.deepEqual(gotA.map((e) => e.op), ['CREATE', 'UPDATE', 'DELETE']);
  assert.ok(gotA.every((e) => e.table === 'qc_inspections' && e.id === id));
  assert.equal(gotB.length, 0, 'other tenant receives nothing');

  offA();
  dispatchChange('not json');
  dispatchChange(undefined);
  dispatchChange('{}');

  console.log('core/events.ts + erp_notify trigger (Real PostgreSQL): all assertions passed');
} finally {
  listenerClient.release();
  await db.delete(schema.auditLogs).where(inArray(schema.auditLogs.tenantId, [A, B]));
  await db.delete(schema.qcInspections).where(inArray(schema.qcInspections.tenantId, [A, B]));
  await db.delete(schema.tenants).where(inArray(schema.tenants.id, [A, B]));
  await closeNodeDatabase(pgPool);
}
