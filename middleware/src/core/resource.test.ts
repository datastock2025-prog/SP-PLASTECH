import assert from 'node:assert/strict';
import { z } from 'zod';
import { inArray } from 'drizzle-orm';
import { initNodeDatabase, getDrizzle, getGlobalPool, closeNodeDatabase, schema } from '../database.js';
import { verifySchemaVersion } from '../schemaMigrations.js';
import { registerResourceRoutes } from './resource.js';

/**
 * Behavioural test of the core/resource.ts adapter against the REAL PostgreSQL database:
 * real handlers -> withDrizzleTx -> Drizzle -> PostgreSQL `qc_inspections`, `audit_logs`, `idempotency_keys`.
 */
const A = '11111111-1111-4111-8111-111111111121';
const B = '22222222-2222-4222-8222-222222222222';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22';
const COLS = ['id', 'tenant_id', 'plant_id', 'inspection_no', 'item_code', 'disposition', 'inspected_qty', 'version', 'created_at'];

await initNodeDatabase();
await verifySchemaVersion();
const db = getDrizzle() as any;
const pgPool = getGlobalPool()!;

await db
  .insert(schema.tenants)
  .values([
    { id: A, code: 'RES_TEST_A', name: 'Resource Test Tenant A' },
    { id: B, code: 'RES_TEST_B', name: 'Resource Test Tenant B' },
  ])
  .onConflictDoNothing();

await db
  .insert(schema.plants)
  .values([
    { id: P1, tenantId: A, code: 'PLT_RES_1', name: 'Resource Test Plant 1' },
    { id: P2, tenantId: A, code: 'PLT_RES_2', name: 'Resource Test Plant 2' },
  ])
  .onConflictDoNothing();

const hookCalls: string[] = [];
const handlers = new Map<string, Function>();
const reg = (m: string) => (path: string, ...fns: Function[]) => { handlers.set(`${m} ${path}`, fns[fns.length - 1]); };
registerResourceRoutes({ get: reg('GET'), post: reg('POST'), patch: reg('PATCH'), delete: reg('DELETE') }, '/qc', {
  subject: 'QcInspection' as any, table: 'qc_inspections', columns: COLS,
  searchColumns: ['inspection_no', 'item_code', 'name'], // 'name' does not exist: must be ignored, not crash
  sortAllowlist: ['created_at', 'inspection_no'],
  createSchema: z.object({ inspection_no: z.string(), doc_id: z.string(), item_code: z.string(), inspected_qty: z.string().optional(), id: z.string().optional() }),
  updateSchema: z.object({ version: z.number(), disposition: z.string().optional(), notes: z.string().optional() }),
  mapRow: (r: any) => ({ ...r, mapped: true }),
  beforeCreate: async (c: any, _a: any, d: any) => { hookCalls.push('create'); await c.query('select 1'); return { notes: `hook:${d.inspection_no}` }; },
  beforeUpdate: (_c: any, _a: any, _id: string, _d: any, cur: any) => { hookCalls.push(`update:${cur.inspection_no}`); return {}; },
  beforeDelete: (_c: any, _a: any, _id: string, cur: any) => { hookCalls.push(`delete:${cur.inspection_no}`); },
});

type Actor = { tenantId: string; userId: string; roleCode?: string; activePlantId?: string | null; plantIds?: string[] };
const sa = (t = A): Actor => ({ tenantId: t, userId: 'u1', roleCode: 'SUPER_ADMIN' });
const plant: Actor = { tenantId: A, userId: 'u2', roleCode: 'QC', activePlantId: P1 };

async function call(method: string, path: string, actor: Actor, o: { query?: any; params?: any; body?: any; headers?: Record<string, string> } = {}) {
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 200, body: undefined, headers: {} };
  const res: any = {
    setHeader(k: string, v: string) { out.headers[k] = v; return res; }, status(s: number) { out.status = s; return res; },
    json(b: unknown) { out.body = JSON.parse(JSON.stringify(b)); return res; }, end() { return res; },
  };
  const req: any = { actor, query: o.query ?? {}, params: o.params ?? {}, body: o.body ?? {}, headers: new Headers(o.headers ?? {}) };
  let err: any;
  await handlers.get(`${method} ${path}`)!(req, res, (e: any) => { err = e; });
  if (err?.name === 'ZodError') err.status = 400;
  if (err && !err.status) console.error('[unexpected]', err.cause?.message ?? err.message);
  return err ? { ...out, status: err.status ?? 500, body: { code: err.code ?? err.name } } : out;
}
const create = (no: string, actor = sa(), extra: any = {}, headers?: Record<string, string>) =>
  call('POST', '/qc', actor, { body: { inspection_no: no, doc_id: 'WO', item_code: 'CAP', inspected_qty: '5', ...extra }, headers });

const own = '33333333-3333-4333-8333-333333333399';

try {
  // Clean any prior test rows for tenants A & B
  await db.delete(schema.idempotencyKeys).where(inArray(schema.idempotencyKeys.tenantId, [A, B]));
  await db.delete(schema.auditLogs).where(inArray(schema.auditLogs.tenantId, [A, B]));
  await db.delete(schema.qcInspections).where(inArray(schema.qcInspections.tenantId, [A, B]));

  const c1 = await create('QC-1', sa(), { id: own });
  assert.equal(c1.status, 201);
  assert.equal(c1.body.data.id, own); assert.equal(c1.body.data.tenant_id, A); assert.equal(c1.body.data.version, 1); assert.equal(c1.body.data.mapped, true);
  assert.equal(c1.headers['X-Invalidate'], 'qc_inspections');
  assert.deepEqual(hookCalls, ['create']);
  assert.equal((await pgPool.query<{ notes: string }>('select notes from qc_inspections where id = $1', [own])).rows[0].notes, 'hook:QC-1');
  assert.equal((await create('X', sa(), { doc_id: undefined })).status, 400, 'createSchema validates');
  const cPlant = await create('QC-2', plant);
  assert.equal(cPlant.body.data.plant_id, P1, 'plant defaults from actor');
  await create('QC-3', sa(B));

  // IDEMPOTENCY
  const k = { 'idempotency-key': 'key-1' };
  const i1 = await create('QC-IDEM', sa(), {}, k);
  const i2 = await create('QC-IDEM', sa(), {}, k);
  assert.equal(i1.status, 201); assert.equal(i2.status, 200); assert.equal(i2.headers['X-Cache'], 'IDEMPOTENT-HIT');
  assert.equal(i2.body.data.id, i1.body.data.id);
  assert.equal((await create('QC-OTHER', sa(), {}, k)).status, 409);
  assert.equal((await pgPool.query<{ n: number }>(`select count(*)::int n from qc_inspections where inspection_no = 'QC-IDEM' and tenant_id = $1`, [A])).rows[0].n, 1);

  await pgPool.query(`INSERT INTO qc_inspections (tenant_id, plant_id, inspection_no, doc_id, item_code) VALUES ($1,$2,'QC-P2','WO','CAP')`, [A, P2]);

  // LIST / COUNT
  const l1 = await call('GET', '/qc', sa(), { query: { limit: '2' } });
  assert.equal(l1.body.data.length, 2); assert.equal(l1.body.meta.total, 4); assert.equal(l1.body.meta.hasMore, true);
  assert.equal(l1.headers['Cache-Control'], 'no-store, no-cache, must-revalidate');
  assert.equal((await call('GET', '/qc', sa(), { query: { search: 'qc-idem' } })).body.data.length, 1);
  const seenByPlant = (await call('GET', '/qc', plant)).body.data.map((r: any) => r.inspection_no).sort();
  assert.deepEqual(seenByPlant, ['QC-1', 'QC-2', 'QC-IDEM'], 'plant P1 actor sees P1 + plant-less rows, never P2');
  assert.equal((await call('GET', '/qc', sa(B))).body.meta.total, 1);
  assert.equal((await call('GET', '/qc/count', sa())).body.data.count, 4);

  // PATCH: OCC (200 then 409)
  const p1 = await call('PATCH', '/qc/:id', sa(), { params: { id: 'QC-1' }, body: { version: 1, disposition: 'REJECTED' } });
  assert.equal(p1.status, 200); assert.equal(p1.body.data.version, 2); assert.equal(p1.body.data.disposition, 'REJECTED');
  assert.equal((await call('PATCH', '/qc/:id', sa(), { params: { id: 'QC-1' }, body: { version: 1, disposition: 'REWORK' } })).body.code, 'CONCURRENCY_CONFLICT');

  // DELETE
  assert.equal((await call('DELETE', '/qc/:id', sa(), { params: { id: 'QC-1' } })).status, 204);
  assert.equal((await call('GET', '/qc/:id', sa(), { params: { id: 'QC-1' } })).status, 404);

  console.log('core/resource.ts adapter (Real PostgreSQL): all assertions passed');
} finally {
  await db.delete(schema.idempotencyKeys).where(inArray(schema.idempotencyKeys.tenantId, [A, B]));
  await db.delete(schema.auditLogs).where(inArray(schema.auditLogs.tenantId, [A, B]));
  await db.delete(schema.qcInspections).where(inArray(schema.qcInspections.tenantId, [A, B]));
  await db.delete(schema.plants).where(inArray(schema.plants.id, [P1, P2]));
  await db.delete(schema.tenants).where(inArray(schema.tenants.id, [A, B]));
  await closeNodeDatabase(pgPool);
}
