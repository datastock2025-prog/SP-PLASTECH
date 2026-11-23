// ============================================================================
// Task-01 live master-data seed — SP-Plastech ERP
// ----------------------------------------------------------------------------
// Creates REAL records via the running REST API (no mock/static data):
//   - 3 machines            -> POST /machines
//   - 3 finished goods      -> POST /items
//   - 3 raw materials       -> POST /items
//   - 1 assembly (semi-fg)  -> POST /items
//   - 3 BOMs (each >2 RM + assembly line, versioned) -> POST /bill-of-materials
// Idempotent: existing codes are skipped (409 tolerated).
// ============================================================================

const ORIGIN = process.env.API_ORIGIN || 'http://localhost:4000';
const AUTH_BASE = `${ORIGIN}/api`; // Better-Auth is mounted at /api/auth/*
const BASE = `${ORIGIN}/api/v1`; // Resource routes are mounted at /api/v1/*
const USER = process.env.SEED_USER || 'admin';
const PASS = process.env.SEED_PASS || 'Plas!Tech#Boot91';

let cookie = '';

async function req(method, path, body, base = BASE) {
  const headers = {
    'Content-Type': 'application/json',
    Origin: 'http://localhost:3000',
    Referer: 'http://localhost:3000/',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* no body */
  }
  return { status: res.status, json };
}

async function login() {
  const r = await req('POST', '/auth/sign-in/username', { username: USER, password: PASS }, AUTH_BASE);
  if (r.status >= 400) {
    throw new Error(`Login failed (${r.status}): ${JSON.stringify(r.json)}`);
  }
  console.log(`[login] ok as ${USER}`);
}

async function createMachine(m) {
  const r = await req('POST', '/machines', m);
  if (r.status === 201) console.log(`[machine] created ${m.code}`);
  else if (r.status === 409) console.log(`[machine] exists  ${m.code}`);
  else console.log(`[machine] FAIL ${m.code} (${r.status}): ${JSON.stringify(r.json)}`);
}

async function createItem(it) {
  const r = await req('POST', '/items', it);
  if (r.status === 201) console.log(`[item] created ${it.code}`);
  else if (r.status === 409) console.log(`[item] exists  ${it.code}`);
  else console.log(`[item] FAIL ${it.code} (${r.status}): ${JSON.stringify(r.json)}`);
}

async function createBom(b) {
  const r = await req('POST', '/bill-of-materials', b);
  if (r.status === 201) console.log(`[bom] created ${b.item_code} ${b.bom_version}`);
  else if (r.status === 409) console.log(`[bom] exists  ${b.item_code} ${b.bom_version}`);
  else console.log(`[bom] FAIL ${b.item_code} (${r.status}): ${JSON.stringify(r.json)}`);
}

// Explicit machine<->item linkage: set machineGroup (machine code) on the BOM
// metadata so the Production Schedule & Feasibility Engine surfaces the
// assigned machine per item. Uses the BOM update (PATCH) option and re-sends
// the identity fields the update schema requires (item_code + string
// bom_version) alongside the OCC `version` guard. The existing recipe lines
// are preserved (the update schema replaces `lines` wholesale). Idempotent.
async function linkBomToMachine(itemCode, machineCode) {
  const list = await req('GET', `/bill-of-materials?item_code=${encodeURIComponent(itemCode)}&limit=1`);
  const rows = list.json?.data?.data || list.json?.data || [];
  const bom = Array.isArray(rows) ? rows[0] : null;
  if (!bom) {
    console.log(`[link] FAIL ${itemCode} -> ${machineCode} (bom not found)`);
    return;
  }
  const r = await req('PATCH', `/bill-of-materials/${bom.id}`, {
    item_code: bom.item_code || itemCode,
    bom_version: String(bom.bom_version || 'v1.0'),
    machineGroup: machineCode,
    lines: Array.isArray(bom.lines) ? bom.lines : [],
    version: bom.version,
  });
  if (r.status >= 200 && r.status < 300) console.log(`[link] ${itemCode} -> ${machineCode}`);
  else console.log(`[link] FAIL ${itemCode} -> ${machineCode} (${r.status}): ${JSON.stringify(r.json)}`);
}

const MACHINES = [
  { code: 'IMM-101', name: 'Injection Molding 101 (150T)', tonnage: 150, plant: 'Plant 01: Injection Molding Unit', status: 'running', brand: 'Haitian', model: 'MA1500', hourly_rate: '850.0' },
  { code: 'IMM-102', name: 'Injection Molding 102 (250T)', tonnage: 250, plant: 'Plant 01: Injection Molding Unit', status: 'running', brand: 'Engel', model: 'Victory 250', hourly_rate: '1100.0' },
  { code: 'IMM-103', name: 'Injection Molding 103 (400T)', tonnage: 400, plant: 'Plant 01: Injection Molding Unit', status: 'running', brand: 'Arburg', model: '470A', hourly_rate: '1450.0' },
];

const FG_ITEMS = [
  { code: 'FG-CAP-001', name: 'HDPE Screw Cap 28mm', category: 'Finished Good', entityType: 'finished_good', unit: 'PCS', stock: 0, plant: 'Plant 01: Injection Molding Unit' },
  { code: 'FG-BTL-002', name: 'PET Bottle 500ml', category: 'Finished Good', entityType: 'finished_good', unit: 'PCS', stock: 0, plant: 'Plant 01: Injection Molding Unit' },
  { code: 'FG-CRT-003', name: 'PP Crate 20L', category: 'Finished Good', entityType: 'finished_good', unit: 'PCS', stock: 0, plant: 'Plant 01: Injection Molding Unit' },
];

const RM_ITEMS = [
  { code: 'RM-HDPE-001', name: 'HDPE Granules (Blow Grade)', category: 'Raw Material', entityType: 'raw_material', unit: 'KG', stock: 5000, plant: 'Plant 01: Injection Molding Unit' },
  { code: 'RM-PET-002', name: 'PET Resin (Bottle Grade)', category: 'Raw Material', entityType: 'raw_material', unit: 'KG', stock: 4200, plant: 'Plant 01: Injection Molding Unit' },
  { code: 'RM-PP-003', name: 'PP Homopolymer Granules', category: 'Raw Material', entityType: 'raw_material', unit: 'KG', stock: 3800, plant: 'Plant 01: Injection Molding Unit' },
  { code: 'RM-MB-004', name: 'White Masterbatch', category: 'Raw Material', entityType: 'raw_material', unit: 'KG', stock: 600, plant: 'Plant 01: Injection Molding Unit' },
  { code: 'RM-MB-005', name: 'Blue Masterbatch', category: 'Raw Material', entityType: 'raw_material', unit: 'KG', stock: 450, plant: 'Plant 01: Injection Molding Unit' },
];

const ASSY_ITEMS = [
  { code: 'ASSY-CAP-001', name: 'Cap Assembly Sub-Assembly', category: 'Semi-Finished Good', entityType: 'semi_finished', unit: 'PCS', stock: 0, plant: 'Plant 01: Injection Molding Unit' },
];

// BOM line shape consumed by the frontend "Formula & Part Components" table
// (QuickModifyBomModal / BomMasterViews). Field names MUST match what the UI
// reads: item, name, qty, uom, category, scrapPct. The item master's own
// name/category/uom are carried through so the recipe shows live data.
function bomLine(lineNo, code, name, category, qty, uom, scrapPct, critical) {
  return {
    lineNo,
    line_no: lineNo,
    item: code,
    item_code: code,
    name,
    componentItemName: name,
    category,
    qty,
    quantityPerUnit: qty,
    uom,
    scrapPct,
    scrap_pct: scrapPct,
    isCritical: critical,
    is_critical: critical,
  };
}

const BOMS = [
  {
    item_code: 'FG-CAP-001',
    bom_version: 'v1.0',
    status: 'released',
    parentName: 'HDPE Screw Cap 28mm',
    plant: 'Plant 01: Injection Molding Unit',
    cycleTimeSec: 12,
    cavities: 8,
    lines: [
      bomLine(1, 'RM-HDPE-001', 'HDPE Granules (Blow Grade)', 'Raw Material', 0.0045, 'KG', 2, true),
      bomLine(2, 'RM-MB-004', 'White Masterbatch', 'Raw Material', 0.0002, 'KG', 1, false),
      bomLine(3, 'ASSY-CAP-001', 'Cap Assembly Sub-Assembly', 'Semi-Finished', 1, 'PCS', 0, true),
    ],
  },
  {
    item_code: 'FG-BTL-002',
    bom_version: 'v1.0',
    status: 'released',
    parentName: 'PET Bottle 500ml',
    plant: 'Plant 01: Injection Molding Unit',
    cycleTimeSec: 18,
    cavities: 4,
    lines: [
      bomLine(1, 'RM-PET-002', 'PET Resin (Bottle Grade)', 'Raw Material', 0.028, 'KG', 3, true),
      bomLine(2, 'RM-MB-005', 'Blue Masterbatch', 'Raw Material', 0.0004, 'KG', 1, false),
      bomLine(3, 'ASSY-CAP-001', 'Cap Assembly Sub-Assembly', 'Semi-Finished', 1, 'PCS', 0, false),
    ],
  },
  {
    item_code: 'FG-CRT-003',
    bom_version: 'v1.0',
    status: 'released',
    parentName: 'PP Crate 20L',
    plant: 'Plant 01: Injection Molding Unit',
    cycleTimeSec: 45,
    cavities: 1,
    lines: [
      bomLine(1, 'RM-PP-003', 'PP Homopolymer Granules', 'Raw Material', 1.15, 'KG', 4, true),
      bomLine(2, 'RM-MB-005', 'Blue Masterbatch', 'Raw Material', 0.012, 'KG', 1, false),
      bomLine(3, 'ASSY-CAP-001', 'Cap Assembly Sub-Assembly', 'Semi-Finished', 1, 'PCS', 0, false),
    ],
  },
];

// Explicit machine<->item linkage (item code -> machine code)
const MACHINE_LINKS = [
  ['FG-CAP-001', 'IMM-101'],
  ['FG-BTL-002', 'IMM-102'],
  ['FG-CRT-003', 'IMM-103'],
];

async function main() {
  await login();
  for (const m of MACHINES) await createMachine(m);
  for (const it of [...FG_ITEMS, ...RM_ITEMS, ...ASSY_ITEMS]) await createItem(it);
  for (const b of BOMS) await createBom(b);
  for (const [itemCode, machineCode] of MACHINE_LINKS) await linkBomToMachine(itemCode, machineCode);
  console.log('[seed] done');
}

main().catch((e) => {
  console.error('[seed] fatal:', e.message);
  process.exit(1);
});
