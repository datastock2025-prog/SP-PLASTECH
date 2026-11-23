/**
 * P2S Live E2E Harness — Procure-to-Stock across three role-based logins.
 *
 * Drives the REAL backend (no mocks) through the exact endpoints the frontend
 * calls, one persona at a time, and enforces the approval workflow at every
 * gated stage. Instruments per-endpoint SQL query counts to surface N+1s.
 *
 * Flow:
 *   Purchase Manager : create Supplier -> create PO -> submit PO approval -> approve
 *   Store User       : create GRN against issued PO -> submit GRN approval -> approve
 *   Quality User     : create QC inspection -> disposition ACCEPTED -> inward GRN to stock
 *
 * Run (server up on :4000):  npx tsx middleware/scripts/e2e-p2s-live.ts
 * Evidence written to:       middleware/scripts/out/p2s-e2e-evidence.json
 */
import pg from 'pg';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE ?? 'http://localhost:4000';
const API = `${BASE}/api/v1`;
const DB_URL = process.env.DATABASE_URL ?? 'postgresql://app_user:app_local_only@localhost:5432/sp_plastech';
const PASSWORD = 'P2sPersona#2026';
const ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91';
// A real raw-material item from the seeded item master, so the inward's
// items.stock increment is verifiable end-to-end.
const ITEM_CODE = process.env.P2S_ITEM_CODE ?? 'G-ABS-BK';
const ITEM_NAME = process.env.P2S_ITEM_NAME ?? 'H1 40B JET BLACK';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, 'out');

// ---- Query-count instrumentation -------------------------------------------
// The server emits X-Db-Query-Count (per-request SQL statement count via
// AsyncLocalStorage in database.ts). We read that header — it is the true
// server-side count, unlike wrapping a local client (separate process).
const db = new pg.Client({ connectionString: DB_URL });
const origQuery = db.query.bind(db);

interface Evidence {
  role: string;
  step: string;
  method: string;
  path: string;
  status: number;
  queryCount: number;
  ms: number;
  detail?: any;
}
const evidence: Evidence[] = [];
const failures: string[] = [];

async function signIn(username: string, password = PASSWORD): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/sign-in/username`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ username, password }),
  });
  if (res.status !== 200) throw new Error(`sign-in ${username}: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

function client(cookie: string) {
  return async (method: string, path: string, body?: unknown, role = '?', step = '') => {
    const t0 = Date.now();
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { cookie, origin: BASE, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const ms = Date.now() - t0;
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    // Server-side truth: SQL statements executed while serving this request.
    const qc = Number(res.headers.get('x-db-query-count') ?? -1);
    evidence.push({ role, step, method, path, status: res.status, queryCount: qc, ms, detail: json?.data ?? json });
    const flag = res.status >= 400 ? 'FAIL' : 'ok  ';
    console.log(`  ${flag} ${method} ${path} -> ${res.status} (${qc} queries, ${ms}ms)`);
    if (res.status >= 400) failures.push(`${role} ${step}: ${method} ${path} -> ${res.status} ${text.slice(0, 200)}`);
    return { status: res.status, json, text };
  };
}

const stamp = Date.now().toString().slice(-6);

async function main() {
  await db.connect();
  console.log(`\n=== P2S Live E2E @ ${BASE} ===\n`);

  // ==========================================================================
  // TASK 1 — PURCHASE MANAGER
  // ==========================================================================
  console.log('[Task 1] Purchase Manager');
  const pm = client(await signIn('purchase.manager'));

  // 1a. Create Supplier Master entry (table was empty)
  const supCode = `SUP-P2S-${stamp}`;
  const supRes = await pm('POST', '/suppliers', {
    code: supCode,
    name: `P2S Resin Supplier ${stamp}`,
    type: 'Raw Material',
    category: 'Polymer Resin',
    status: 'active',
    payment_terms: 'Net 30 Days',
    currency: 'INR (₹)',
    contacts: [{ name: 'Sales Desk', email: `sales${stamp}@p2s.example`, phone: '+91-9800000000' }],
  }, 'PURCHASE_MANAGER', 'create-supplier');
  const supplierId = supRes.json?.data?.id ?? supRes.json?.id;
  if (!supplierId) throw new Error('supplier create returned no id');

  // 1a-bis. Create a Supplier Price List (Commodity Price Schedule & Formula) for
  // that supplier + item. This is the screen the PO sources its unit price from.
  const priceListId = `PL-P2S-${stamp}`;
  const CONTRACT_RATE = 95.5;
  const plRes = await pm('POST', '/supplier-price-lists', {
    price_list_id: priceListId,
    supplier_id: supplierId,
    supplier_name: `P2S Resin Supplier ${stamp}`,
    group_category: 'Polymer Resin',
    item_code: ITEM_CODE,
    item_name: ITEM_NAME,
    uom: 'KG',
    currency: 'INR (₹)',
    unit_price: String(CONTRACT_RATE),
    effective_from: new Date().toISOString().split('T')[0],
    effective_to: new Date(Date.now() + 90 * 864e5).toISOString().split('T')[0],
    moq: '1000',
    lead_time_days: 7,
    price_type: 'Fixed',
    freight_included: false,
    packing_included: false,
    tax_pct: '18',
    status: 'Active',
    tiers: [],
  }, 'PURCHASE_MANAGER', 'create-price-list');
  const splId = plRes.json?.data?.id ?? plRes.json?.id;
  if (!splId) throw new Error('supplier price list create returned no id');

  // 1a-ter. Read the price list back through the same list endpoint the screen uses.
  const plList = await pm('GET', '/supplier-price-lists?limit=100', undefined, 'PURCHASE_MANAGER', 'list-price-lists');
  const plRow = (plList.json?.data ?? plList.json ?? []).find((p: any) => p.price_list_id === priceListId || p.priceListId === priceListId);
  if (!plRow) failures.push(`price list ${priceListId} not returned by list endpoint`);
  // The PO unit price is sourced from the live price list (the screen's "Create PO" handoff).
  const sourcedRate = Number(plRow?.unit_price ?? plRow?.unitPrice ?? CONTRACT_RATE);

  // 1b. Create Purchase Order against that supplier, priced from the live price list
  const poNumber = `PO-P2S-${stamp}`;
  const poRes = await pm('POST', '/purchase-orders', {
    po_number: poNumber,
    supplier_id: supplierId,
    status: 'open',
    order_date: new Date().toISOString().split('T')[0],
    expected_delivery_date: new Date(Date.now() + 7 * 864e5).toISOString().split('T')[0],
    total_amount: String((2000 * sourcedRate).toFixed(2)),
    items: [
      { item_code: ITEM_CODE, item_name: ITEM_NAME, qty: 2000, uom: 'KG', price: sourcedRate, received: 0 },
    ],
  }, 'PURCHASE_MANAGER', 'create-po');
  const poId = poRes.json?.data?.id ?? poRes.json?.id;
  if (!poId) throw new Error('PO create returned no id');

  // 1c. Submit PO for approval (PO_APPROVAL workflow)
  const poWf = await pm('GET', '/approval-workflows', undefined, 'PURCHASE_MANAGER', 'list-workflows');
  const poWorkflow = (poWf.json?.data ?? poWf.json ?? []).find((w: any) => w.code === 'PO_APPROVAL');
  if (!poWorkflow) throw new Error('PO_APPROVAL workflow not found');
  const poReq = await pm('POST', '/approval-requests', {
    workflowId: poWorkflow.id,
    entityType: 'PurchaseOrder',
    entityId: String(poId),
    amount: 250000,
    metadata: { po_number: poNumber, supplier_id: supplierId },
  }, 'PURCHASE_MANAGER', 'submit-po-approval');
  const poReqId = poReq.json?.data?.id;
  if (!poReqId) throw new Error('PO approval request returned no id');

  // 1d. Approve step 1 (PURCHASE_MANAGER role) — SoD blocks self-approval, so use admin
  const admin = client(await signIn('admin', ADMIN_PASSWORD));
  await admin('POST', `/approval-requests/${poReqId}/decide`, { action: 'APPROVE', comments: 'Step 1 procurement head review' }, 'SUPER_ADMIN', 'approve-po-step1');
  const poDecide2 = await admin('POST', `/approval-requests/${poReqId}/decide`, { action: 'APPROVE', comments: 'Step 2 finance sign-off' }, 'SUPER_ADMIN', 'approve-po-step2');
  const poFinalStatus = poDecide2.json?.data?.status;
  if (poFinalStatus !== 'APPROVED') failures.push(`PO approval did not reach APPROVED (got ${poFinalStatus})`);

  // 1e. Mark PO issued to supplier (status transition gated on approval)
  await pm('PATCH', `/purchase-orders/${poId}`, { status: 'sent_to_supplier', version: poRes.json?.data?.version ?? 1 }, 'PURCHASE_MANAGER', 'issue-po');

  // ==========================================================================
  // TASK 2 — STORE USER
  // ==========================================================================
  console.log('\n[Task 2] Store User');
  const su = client(await signIn('store.user'));

  // 2a. Store user sees the issued PO (read gate)
  await su('GET', `/purchase-orders?limit=50&status=sent_to_supplier`, undefined, 'STORE_USER', 'list-issued-pos');

  // 2b. Create GRN against the issued PO
  const grnNumber = `GRN-P2S-${stamp}`;
  const grnRes = await su('POST', '/goods-receipt-notes', {
    grn_number: grnNumber,
    po_id: String(poId),
    supplier_id: supplierId,
    received_date: new Date().toISOString().split('T')[0],
    status: 'qc_pending',
    total_amount: '191000.00',
    lines: [
      { item_code: ITEM_CODE, item_name: ITEM_NAME, received_qty: 2000, accepted_qty: 0, rejected_qty: 0, uom: 'KG', unit_price: 95.5, lot_number: `LOT-${stamp}` },
    ],
  }, 'STORE_USER', 'create-grn');
  const grnId = grnRes.json?.data?.id ?? grnRes.json?.id;
  if (!grnId) throw new Error('GRN create returned no id');

  // 2c. Submit GRN for approval (GRN_APPROVAL workflow)
  const grnWf = await su('GET', '/approval-workflows', undefined, 'STORE_USER', 'list-workflows');
  const grnWorkflow = (grnWf.json?.data ?? grnWf.json ?? []).find((w: any) => w.code === 'GRN_APPROVAL');
  if (!grnWorkflow) throw new Error('GRN_APPROVAL workflow not found');
  const grnReq = await su('POST', '/approval-requests', {
    workflowId: grnWorkflow.id,
    entityType: 'GoodsReceipt',
    entityId: String(grnId),
    amount: 191000,
    metadata: { grn_number: grnNumber, po_id: String(poId) },
  }, 'STORE_USER', 'submit-grn-approval');
  const grnReqId = grnReq.json?.data?.id;
  if (!grnReqId) throw new Error('GRN approval request returned no id');

  // 2d. Approve GRN step 1 (STORE_USER) via admin, step 2 (QUALITY_USER) via quality user
  await admin('POST', `/approval-requests/${grnReqId}/decide`, { action: 'APPROVE', comments: 'Stores verification' }, 'SUPER_ADMIN', 'approve-grn-step1');

  // ==========================================================================
  // TASK 3 — QUALITY USER
  // ==========================================================================
  console.log('\n[Task 3] Quality User');
  const qu = client(await signIn('quality.user'));

  // 3a. Quality user approves GRN step 2 (quality gate)
  const grnDecide2 = await qu('POST', `/approval-requests/${grnReqId}/decide`, { action: 'APPROVE', comments: 'Quality gate passed' }, 'QUALITY_USER', 'approve-grn-step2');
  if (grnDecide2.json?.data?.status !== 'APPROVED') failures.push(`GRN approval did not reach APPROVED (got ${grnDecide2.json?.data?.status})`);

  // 3b. Create QC inspection for the received lot
  const qcRes = await qu('POST', '/qc-inspections', {
    inspection_no: `QC-P2S-${stamp}`,
    doc_type: 'GRN',
    doc_id: String(grnId),
    item_code: ITEM_CODE,
    lot_number: `LOT-${stamp}`,
    inspected_qty: '2000',
    sample_size: '50',
    accepted_qty: '2000',
    rejected_qty: '0',
    disposition: 'PENDING',
    notes: 'Incoming inspection for P2S E2E',
  }, 'QUALITY_USER', 'create-qc-inspection');
  const qcId = qcRes.json?.data?.id ?? qcRes.json?.id;
  if (!qcId) throw new Error('QC inspection create returned no id');

  // 3c. Disposition ACCEPTED
  await qu('POST', `/qc-inspections/${qcId}/disposition`, { disposition: 'ACCEPTED', notes: 'Lot accepted, release to inventory' }, 'QUALITY_USER', 'qc-disposition-accepted');

  // 3d. Inward the GRN to inventory (posts stock ledger + increments items + warehouse stock)
  const inward = await su('POST', `/goods-receipt-notes/${grnId}/inward`, undefined, 'STORE_USER', 'inward-grn-to-stock');
  if (inward.json?.data?.status !== 'inwarded') failures.push(`GRN inward did not reach 'inwarded' (got ${inward.json?.data?.status})`);

  // ==========================================================================
  // VERIFICATION — read back the full chain from the DB
  // ==========================================================================
  console.log('\n[Verify] Reading back the P2S chain from the database');
  const verify = async (label: string, sql: string, params: any[]) => {
    const r = await origQuery(sql, params);
    console.log(`  ${label}: ${JSON.stringify(r.rows)}`);
    return r.rows;
  };
  const supRow = await verify('supplier', 'select id,code,name,status from suppliers where id=$1', [supplierId]);
  const splRow = await verify('supplier_price_list', 'select id,price_list_id,item_code,unit_price,status from supplier_price_lists where id=$1', [splId]);
  const poRow = await verify('purchase_order', 'select id,po_number,status,total_amount from purchase_orders where id=$1', [poId]);
  const grnRow = await verify('grn', 'select id,grn_number,status from goods_receipt_notes where id=$1', [grnId]);
  const qcRow = await verify('qc_inspection', 'select id,inspection_no,disposition from qc_inspections where id=$1', [qcId]);
  const ledgerRow = await verify('stock_ledger', 'select doc_number,sku,movement_type,quantity from stock_movement_ledger where doc_number=$1', [grnNumber]);
  const stockRow = await verify('warehouse_stock', 'select sku,total_on_hand from warehouse_stock where sku=$1', [ITEM_CODE]);
  const itemRow = await verify('item_stock', 'select code,stock from items where code=$1', [ITEM_CODE]);
  const apprRow = await verify('approval_requests', 'select entity_type,status,current_step_number from approval_requests where id in ($1,$2)', [poReqId, grnReqId]);

  // ---- N+1 audit -----------------------------------------------------------
  const n1 = evidence.filter((e) => e.queryCount > 5).map((e) => ({ path: e.path, method: e.method, queries: e.queryCount }));
  console.log(`\n[N+1 Audit] endpoints with >5 queries: ${n1.length}`);
  n1.forEach((e) => console.log(`  ${e.method} ${e.path}: ${e.queries} queries`));

  // ---- Write evidence ------------------------------------------------------
  mkdirSync(OUT_DIR, { recursive: true });
  const report = {
    generatedAt: new Date().toISOString(),
    base: BASE,
    personas: ['purchase.manager', 'store.user', 'quality.user'],
    chain: {
      supplier: supRow[0],
      supplierPriceList: splRow[0],
      purchaseOrder: poRow[0],
      grn: grnRow[0],
      qcInspection: qcRow[0],
      stockLedger: ledgerRow,
      warehouseStock: stockRow[0],
      itemStock: itemRow[0],
      approvals: apprRow,
    },
    n1Audit: n1,
    evidence,
    failures,
  };
  const outPath = resolve(OUT_DIR, 'p2s-e2e-evidence.json');
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`\nEvidence written: ${outPath}`);

  console.log(failures.length ? `\n${failures.length} FAILURE(S):\n${failures.join('\n')}` : '\nP2S E2E: all stages passed');
  await db.end();
  process.exit(failures.length ? 1 : 0);
}

main().catch(async (e) => {
  console.error('\n[e2e-p2s-live] FATAL:', e);
  try { await db.end(); } catch { /* ignore */ }
  process.exit(1);
});
