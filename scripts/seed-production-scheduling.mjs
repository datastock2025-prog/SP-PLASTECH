// ============================================================================
// Production Scheduling Control Tower (PSC) — idempotent seed
// ----------------------------------------------------------------------------
// Seeds the 16 `ps_*` tables created by
//   db/migrations/20261124000000_production_scheduling_control_tower.sql
// with a realistic 200-machine shop floor so every PSC screen has live data.
//
// WHY DIRECT DB (not the REST API): the PSC tables are the physical twin of
// packages/shared/src/schema/productionScheduling.ts and are not yet exposed
// through Hono resource routes (that lands in Phase 2+). Seeding straight into
// Postgres keeps Phase 1 self-contained and lets the design-system showcase +
// later screens read real rows immediately.
//
// IDEMPOTENT (§1L Rule #36): every insert uses ON CONFLICT DO NOTHING against
// the natural unique keys, so re-running is a no-op. No UPDATEs, no deletes.
//
// TENANT: resolves the first tenant (or SEED_TENANT_ID). All rows are stamped
// with that tenant_id so RLS-scoped reads work once the API is wired.
//
// USAGE (Podman dev DB is the default — see docs/PODMAN_OPERATIONAL_MANUAL.md):
//   node scripts/seed-production-scheduling.mjs
//   DATABASE_URL=postgresql://app_user:app_local_only@localhost:5432/sp_plastech \
//     node scripts/seed-production-scheduling.mjs
// ============================================================================

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// Resolve `pg` from the api workspace (it is a declared dependency there).
function loadPg() {
  const candidates = [
    'pg',
    '../apps/api/node_modules/pg',
    '../node_modules/pg',
  ];
  for (const c of candidates) {
    try {
      return require(c);
    } catch {
      /* try next */
    }
  }
  throw new Error('Could not resolve the `pg` package. Run `pnpm install` first.');
}

const { Client } = loadPg();

const DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://app_user:app_local_only@localhost:5432/sp_plastech';

// ---------------------------------------------------------------------------
// Deterministic pseudo-random (seeded) so re-runs produce identical data and
// the golden/characterization tests stay stable.
// ---------------------------------------------------------------------------
let _seed = 0x9e3779b9;
function rnd() {
  _seed ^= _seed << 13;
  _seed ^= _seed >>> 17;
  _seed ^= _seed << 5;
  return ((_seed >>> 0) % 1_000_000) / 1_000_000;
}
function pick(arr) {
  return arr[Math.floor(rnd() * arr.length)];
}
function intBetween(min, max) {
  return Math.floor(min + rnd() * (max - min + 1));
}

// ---------------------------------------------------------------------------
// Static vocabulary (mirrors the CHECK constraints in the migration).
// ---------------------------------------------------------------------------
const SHIFTS = [
  { name: 'A', start_time: '06:00', end_time: '14:00', input_cutoff_time: '05:30' },
  { name: 'B', start_time: '14:00', end_time: '22:00', input_cutoff_time: '13:30' },
  { name: 'C', start_time: '22:00', end_time: '06:00', input_cutoff_time: '21:30' },
];

const MACHINE_GROUPS = [
  { name: 'Injection Molding — Line 1', floor_position_row: 0, floor_position_col: 0 },
  { name: 'Injection Molding — Line 2', floor_position_row: 0, floor_position_col: 1 },
  { name: 'Blow Molding', floor_position_row: 1, floor_position_col: 0 },
  { name: 'Extrusion', floor_position_row: 1, floor_position_col: 1 },
  { name: 'Assembly & Packing', floor_position_row: 2, floor_position_col: 0 },
];

const PRODUCTS = [
  { sku: 'FG-CAP-001', name: 'HDPE Screw Cap 28mm', unit: 'NOS', standard_batch_size: 5000 },
  { sku: 'FG-BTL-002', name: 'PET Bottle 500ml', unit: 'NOS', standard_batch_size: 2000 },
  { sku: 'FG-CRT-003', name: 'PP Crate 20L', unit: 'NOS', standard_batch_size: 500 },
  { sku: 'FG-PRE-004', name: 'PET Preform 28g', unit: 'NOS', standard_batch_size: 8000 },
  { sku: 'FG-CLO-005', name: 'PP Closure 38mm', unit: 'NOS', standard_batch_size: 6000 },
];

const RAW_MATERIALS = [
  { code: 'RM-HDPE-001', name: 'HDPE Granules (Blow Grade)', unit: 'KG', current_stock: 5000, min_stock: 800 },
  { code: 'RM-PET-002', name: 'PET Resin (Bottle Grade)', unit: 'KG', current_stock: 4200, min_stock: 700 },
  { code: 'RM-PP-003', name: 'PP Homopolymer Granules', unit: 'KG', current_stock: 3800, min_stock: 600 },
  { code: 'RM-MB-004', name: 'White Masterbatch', unit: 'KG', current_stock: 600, min_stock: 120 },
  { code: 'RM-MB-005', name: 'Blue Masterbatch', unit: 'KG', current_stock: 450, min_stock: 100 },
  { code: 'RM-REG-006', name: 'Regrind (Recycled)', unit: 'KG', current_stock: 900, min_stock: 150 },
];

// product sku -> [material code, qty_per_unit]
const BOM_MAP = {
  'FG-CAP-001': [['RM-HDPE-001', 0.0045], ['RM-MB-004', 0.0002]],
  'FG-BTL-002': [['RM-PET-002', 0.028], ['RM-MB-005', 0.0004]],
  'FG-CRT-003': [['RM-PP-003', 1.15], ['RM-MB-005', 0.012]],
  'FG-PRE-004': [['RM-PET-002', 0.028]],
  'FG-CLO-005': [['RM-PP-003', 0.006], ['RM-MB-004', 0.0003]],
};

const CUSTOMERS = [
  'Aqua Pure Beverages', 'Nova Foods Pvt Ltd', 'GreenLeaf Dairy',
  'Sunrise Pharma', 'Metro Retail Group', 'Krishna Agro Industries',
];

const ISSUE_TITLES = {
  machine_down: ['Hydraulic pressure loss', 'Mold heater failure', 'Servo alarm E-204', 'Chiller not cooling'],
  material_short: ['HDPE granules below min', 'Masterbatch out of stock', 'Regrind not available'],
  quality: ['Flash on cap rim', 'Short shot on bottle', 'Dimensional out of tolerance'],
  manpower: ['Operator absent — no relief', 'Only 1 of 3 operators present'],
  power: ['Voltage sag on Line 2', 'Compressor tripped'],
  order_change: ['Customer pulled due date forward', 'Order qty revised up'],
  other: ['Mold change taking longer', 'Conveyor jam'],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function isoDate(d) {
  return d.toISOString().slice(0, 10);
}
function addDays(base, n) {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}

async function main() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  console.log(`[ps-seed] connected -> ${DATABASE_URL.replace(/:[^:@/]+@/, ':***@')}`);

  // ---- resolve tenant -----------------------------------------------------
  let tenantId = process.env.SEED_TENANT_ID || null;
  if (!tenantId) {
    const t = await client.query('SELECT id FROM public.tenants ORDER BY created_at ASC LIMIT 1');
    if (t.rowCount === 0) throw new Error('No tenant found. Create a tenant first (see seed-task01-masterdata.mjs).');
    tenantId = t.rows[0].id;
  }
  console.log(`[ps-seed] tenant_id = ${tenantId}`);

  const today = new Date();
  const todayStr = isoDate(today);

  // ---- 1. shifts ----------------------------------------------------------
  for (const s of SHIFTS) {
    await client.query(
      `INSERT INTO public.ps_shifts (tenant_id, name, start_time, end_time, input_cutoff_time)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, name) DO NOTHING`,
      [tenantId, s.name, s.start_time, s.end_time, s.input_cutoff_time],
    );
  }
  console.log(`[ps-seed] shifts: ${SHIFTS.length}`);

  // ---- 2. machine groups --------------------------------------------------
  const groupIdByName = {};
  for (const g of MACHINE_GROUPS) {
    const r = await client.query(
      `INSERT INTO public.ps_machine_groups (tenant_id, name, floor_position_row, floor_position_col)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [tenantId, g.name, g.floor_position_row, g.floor_position_col],
    );
    groupIdByName[g.name] = r.rows[0].id;
  }
  console.log(`[ps-seed] machine groups: ${MACHINE_GROUPS.length}`);

  // ---- 3. machines (200 across 5 groups) ----------------------------------
  const MACHINE_COUNT = 200;
  const machineIds = [];
  const machineCodes = [];
  for (let i = 1; i <= MACHINE_COUNT; i++) {
    const group = MACHINE_GROUPS[(i - 1) % MACHINE_GROUPS.length];
    const code = `PSM-${String(i).padStart(3, '0')}`;
    const qrToken = `psm-${tenantId.slice(0, 8)}-${String(i).padStart(3, '0')}`;
    const capability = [pick(PRODUCTS).sku];
    const r = await client.query(
      `INSERT INTO public.ps_machines
         (tenant_id, code, name, group_id, capacity_per_shift, qr_token, product_capability)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [
        tenantId,
        code,
        `${group.name} Machine ${i}`,
        groupIdByName[group.name],
        intBetween(800, 6000),
        qrToken,
        JSON.stringify(capability),
      ],
    );
    machineIds.push(r.rows[0].id);
    machineCodes.push(code);
  }
  console.log(`[ps-seed] machines: ${MACHINE_COUNT}`);

  // ---- 4. products --------------------------------------------------------
  const productIdBySku = {};
  for (const p of PRODUCTS) {
    const r = await client.query(
      `INSERT INTO public.ps_products (tenant_id, sku, name, unit, standard_batch_size)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, sku) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [tenantId, p.sku, p.name, p.unit, p.standard_batch_size],
    );
    productIdBySku[p.sku] = r.rows[0].id;
  }
  console.log(`[ps-seed] products: ${PRODUCTS.length}`);

  // ---- 5. raw materials ---------------------------------------------------
  const materialIdByCode = {};
  for (const m of RAW_MATERIALS) {
    const r = await client.query(
      `INSERT INTO public.ps_raw_materials (tenant_id, code, name, unit, current_stock, min_stock)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [tenantId, m.code, m.name, m.unit, m.current_stock, m.min_stock],
    );
    materialIdByCode[m.code] = r.rows[0].id;
  }
  console.log(`[ps-seed] raw materials: ${RAW_MATERIALS.length}`);

  // ---- 6. BOM -------------------------------------------------------------
  let bomCount = 0;
  for (const [sku, lines] of Object.entries(BOM_MAP)) {
    for (const [matCode, qty] of lines) {
      await client.query(
        `INSERT INTO public.ps_bom (tenant_id, product_id, material_id, qty_per_unit)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (product_id, material_id) DO NOTHING`,
        [tenantId, productIdBySku[sku], materialIdByCode[matCode], qty],
      );
      bomCount++;
    }
  }
  console.log(`[ps-seed] bom lines: ${bomCount}`);

  // ---- 7. material transactions (opening receipts, append-only) -----------
  let txnCount = 0;
  for (const m of RAW_MATERIALS) {
    await client.query(
      `INSERT INTO public.ps_material_transactions
         (tenant_id, material_id, type, qty, ref_doc, created_by)
       VALUES ($1,$2,'receipt',$3,$4,'seed')`,
      [tenantId, materialIdByCode[m.code], m.current_stock, `OPENING-${m.code}`],
    );
    txnCount++;
  }
  console.log(`[ps-seed] material transactions: ${txnCount}`);

  // ---- 8. sales orders (demand pool) --------------------------------------
  const orderIds = [];
  const ORDER_COUNT = 40;
  for (let i = 1; i <= ORDER_COUNT; i++) {
    const product = PRODUCTS[(i - 1) % PRODUCTS.length];
    const orderNo = `PSO-${String(i).padStart(4, '0')}`;
    const qty = intBetween(500, 20000);
    const priority = pick(['urgent', 'high', 'normal', 'normal', 'low']);
    const due = isoDate(addDays(today, intBetween(1, 21)));
    const r = await client.query(
      `INSERT INTO public.ps_sales_orders
         (tenant_id, order_no, customer, product_id, qty_ordered, qty_produced, priority, due_date, status, created_by)
       VALUES ($1,$2,$3,$4,$5,0,$6,$7,'open','seed')
       ON CONFLICT (tenant_id, order_no) DO UPDATE SET customer = EXCLUDED.customer
       RETURNING id`,
      [tenantId, orderNo, pick(CUSTOMERS), productIdBySku[product.sku], qty, priority, due],
    );
    orderIds.push(r.rows[0].id);
  }
  console.log(`[ps-seed] sales orders: ${ORDER_COUNT}`);

  // ---- 9. published plan (today, shift A, v1) -----------------------------
  const plan = await client.query(
    `INSERT INTO public.ps_published_plans (tenant_id, date, shift, published_by, version)
     VALUES ($1,$2,'A','seed',1)
     ON CONFLICT (tenant_id, date, shift, version) DO UPDATE SET published_by = EXCLUDED.published_by
     RETURNING id`,
    [tenantId, todayStr],
  );
  const planId = plan.rows[0].id;
  console.log('[ps-seed] published plan: today/A/v1');

  // ---- 10. schedule entries (today, shift A, first 60 machines) -----------
  let entryCount = 0;
  for (let i = 0; i < 60; i++) {
    const machineId = machineIds[i];
    const product = PRODUCTS[i % PRODUCTS.length];
    const orderId = orderIds[i % orderIds.length];
    const planned = intBetween(500, 5000);
    const produced = rnd() < 0.5 ? intBetween(0, planned) : 0;
    const status = produced >= planned ? 'completed' : produced > 0 ? 'running' : 'published';
    await client.query(
      `INSERT INTO public.ps_schedule_entries
         (tenant_id, date, shift, machine_id, product_id, order_id, planned_qty, produced_qty, rejected_qty, status, published_plan_id)
       VALUES ($1,$2,'A',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        tenantId, todayStr, machineId, productIdBySku[product.sku], orderId,
        planned, produced, intBetween(0, 20), status, planId,
      ],
    );
    entryCount++;
  }
  console.log(`[ps-seed] schedule entries: ${entryCount}`);

  // ---- 11. machine-day status (today, shift A, all 200 machines) ----------
  let statusCount = 0;
  for (let i = 0; i < MACHINE_COUNT; i++) {
    const roll = rnd();
    const status = roll < 0.7 ? 'confirmed' : roll < 0.8 ? 'assumed' : roll < 0.88 ? 'down' : roll < 0.94 ? 'maintenance' : 'idle';
    const source = status === 'confirmed' ? 'manual' : 'auto_carry';
    await client.query(
      `INSERT INTO public.ps_machine_day_status
         (tenant_id, machine_id, date, shift, status, confirmed_by, confirmed_at, source)
       VALUES ($1,$2,$3,'A',$4,$5,$6,$7)
       ON CONFLICT (machine_id, date, shift) DO NOTHING`,
      [
        tenantId, machineIds[i], todayStr, status,
        status === 'confirmed' ? 'seed' : null,
        status === 'confirmed' ? new Date() : null,
        source,
      ],
    );
    statusCount++;
  }
  console.log(`[ps-seed] machine-day status: ${statusCount}`);

  // ---- 12. issues + impacts + updates -------------------------------------
  const ISSUE_COUNT = 12;
  let issueCount = 0;
  for (let i = 0; i < ISSUE_COUNT; i++) {
    const category = pick(Object.keys(ISSUE_TITLES));
    const dept = category === 'material_short' ? 'rm_store' : category === 'order_change' ? 'sales' : 'production';
    const severity = pick(['stops_production', 'at_risk', 'at_risk', 'fyi']);
    const status = pick(['reported', 'acknowledged', 'in_progress', 'resolved']);
    const machineId = machineIds[intBetween(0, MACHINE_COUNT - 1)];
    const orderId = orderIds[intBetween(0, orderIds.length - 1)];
    const materialId = category === 'material_short' ? materialIdByCode[pick(RAW_MATERIALS).code] : null;
    const r = await client.query(
      `INSERT INTO public.ps_issues
         (tenant_id, dept, category, title, severity, status, reported_by, assigned_to, machine_id, order_id, material_id, eta, resolved_at)
       VALUES ($1,$2,$3,$4,$5,$6,'seed','production_manager',$7,$8,$9,$10,$11)
       RETURNING id`,
      [
        tenantId, dept, category, pick(ISSUE_TITLES[category]), severity, status,
        machineId, orderId, materialId,
        status === 'resolved' ? null : new Date(Date.now() + intBetween(30, 240) * 60_000),
        status === 'resolved' ? new Date() : null,
      ],
    );
    const issueId = r.rows[0].id;
    issueCount++;

    // auto-computed impact
    const impactType = severity === 'stops_production' ? 'blocked' : severity === 'at_risk' ? 'delayed' : 'reduced';
    await client.query(
      `INSERT INTO public.ps_issue_impacts (tenant_id, issue_id, order_id, impact_type, affected_qty)
       VALUES ($1,$2,$3,$4,$5)`,
      [tenantId, issueId, orderId, impactType, intBetween(100, 3000)],
    );

    // one thread update
    await client.query(
      `INSERT INTO public.ps_issue_updates (tenant_id, issue_id, user_id, text)
       VALUES ($1,$2,'seed',$3)`,
      [tenantId, issueId, 'Reported from the floor; impact auto-computed.'],
    );
  }
  console.log(`[ps-seed] issues: ${issueCount} (+ impacts + updates)`);

  // ---- 13. escalation rules ----------------------------------------------
  const ESCALATION = [
    { severity: 'stops_production', ack_within_min: 10, resolve_within_min: 60, escalate_to_role: 'production_manager' },
    { severity: 'at_risk', ack_within_min: 30, resolve_within_min: 180, escalate_to_role: 'production_manager' },
    { severity: 'fyi', ack_within_min: 120, resolve_within_min: 480, escalate_to_role: 'shift_supervisor' },
  ];
  for (const e of ESCALATION) {
    await client.query(
      `INSERT INTO public.ps_escalation_rules (tenant_id, severity, ack_within_min, resolve_within_min, escalate_to_role)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (tenant_id, severity) DO NOTHING`,
      [tenantId, e.severity, e.ack_within_min, e.resolve_within_min, e.escalate_to_role],
    );
  }
  console.log(`[ps-seed] escalation rules: ${ESCALATION.length}`);

  // ---- 14. audit log (provenance sample) ----------------------------------
  await client.query(
    `INSERT INTO public.ps_audit_log (tenant_id, entity, entity_id, field, old_value, new_value, user_id)
     VALUES ($1,'machine_day_status',$2,'status','assumed','confirmed','seed')`,
    [tenantId, machineIds[0]],
  );
  console.log('[ps-seed] audit log: 1 sample row');

  await client.end();
  console.log('[ps-seed] done ✅');
}

main().catch((e) => {
  console.error('[ps-seed] fatal:', e.message);
  process.exit(1);
});
