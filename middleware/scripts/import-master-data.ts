/**
 * Master-data importer (Drizzle ORM only — no raw SQL).
 *
 * Reads .xlsx / .csv files from a drop folder and upserts rows into the
 * business master-data tables (items, customers, suppliers, warehouses, machines).
 *
 * Usage:
 *   npx tsx scripts/import-master-data.ts                 # import everything in data/import/
 *   npx tsx scripts/import-master-data.ts items           # import only the items file
 *   npx tsx scripts/import-master-data.ts --dry-run       # validate + report, write nothing
 *
 * Drop files here (name them by table):
 *   data/import/items.xlsx        (or items.csv)
 *   data/import/customers.xlsx
 *   data/import/suppliers.xlsx
 *   data/import/warehouses.xlsx
 *   data/import/machines.xlsx
 *
 * Column headers are matched case-insensitively and ignore spaces/underscores,
 * so "Item Code", "item_code" and "itemcode" all map to the same field.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, extname, basename } from 'node:path';
import * as XLSXns from 'xlsx';

// xlsx 0.18.x ships CJS; under tsx/ESM the named exports are not always
// hoisted onto the namespace object, so fall back to the default export.
const XLSX: typeof XLSXns = (XLSXns as any).default ?? XLSXns;
import { eq, and, isNull } from 'drizzle-orm';
import { getDrizzle, schema, initNodeDatabase, closeNodeDatabase, getGlobalPool } from '../src/database.js';
import { config } from '../src/config.js';

type Row = Record<string, unknown>;

const IMPORT_DIR = resolve(process.cwd(), 'data', 'import');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Normalise a header: lowercase, strip everything that is not a-z0-9. */
const norm = (s: string): string => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Build a lookup from normalised header -> original header for a row. */
function headerMap(row: Row): Map<string, string> {
  const m = new Map<string, string>();
  for (const k of Object.keys(row)) m.set(norm(k), k);
  return m;
}

/** Read a cell by any of the accepted header aliases. */
function pick(row: Row, map: Map<string, string>, aliases: string[]): unknown {
  for (const a of aliases) {
    const key = map.get(norm(a));
    if (key !== undefined) {
      const v = row[key];
      if (v !== undefined && v !== null && String(v).trim() !== '') return v;
    }
  }
  return undefined;
}

const str = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s === '' ? undefined : s;
};

const num = (v: unknown): string | undefined => {
  if (v === undefined || v === null || String(v).trim() === '') return undefined;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? String(n) : undefined;
};

const int = (v: unknown): number | undefined => {
  const n = num(v);
  return n === undefined ? undefined : Math.trunc(Number(n));
};

/** Read a spreadsheet (xlsx/xls/csv) into an array of row objects. */
function readSheet(file: string): Row[] {
  const ext = extname(file).toLowerCase();
  if (ext === '.csv') {
    const text = readFileSync(file, 'utf8');
    const wb = XLSX.read(text, { type: 'string', raw: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json<Row>(ws, { defval: '' });
  }
  const wb = XLSX.readFile(file);
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<Row>(ws, { defval: '' });
}

// ---------------------------------------------------------------------------
// Table importers — each returns { inserted, updated, skipped }
// ---------------------------------------------------------------------------

interface ImportResult { inserted: number; updated: number; skipped: number; errors: string[] }

interface Ctx {
  tenantId: string;
  plantId: string | null;
  dryRun: boolean;
}

async function importItems(rows: Row[], ctx: Ctx): Promise<ImportResult> {
  const db = getDrizzle();
  const res: ImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  for (const [i, row] of rows.entries()) {
    const map = headerMap(row);
    // 'item' is the legacy Items-master.xls column that carries the item code.
    const code = str(pick(row, map, ['code', 'item code', 'itemcode', 'sku', 'item']));
    const name = str(pick(row, map, ['name', 'item name', 'description']));
    // 'item class' is the legacy Items-master.xls column for the category.
    const category = str(pick(row, map, ['category', 'item category', 'group', 'item class'])) ?? 'Uncategorised';
    if (!code || !name) { res.skipped++; res.errors.push(`row ${i + 2}: missing code/name`); continue; }

    const values = {
      code,
      name,
      category,
      entityType: str(pick(row, map, ['entity type', 'entitytype', 'type'])) ?? 'Finished Molded Component',
      unit: str(pick(row, map, ['unit', 'uom'])) ?? 'NOS',
      stock: num(pick(row, map, ['stock', 'qty', 'quantity'])) ?? '0',
      minStock: num(pick(row, map, ['min stock', 'minstock'])) ?? '0',
      maxStock: num(pick(row, map, ['max stock', 'maxstock'])) ?? '0',
      reorderPoint: num(pick(row, map, ['reorder point', 'reorderpoint'])) ?? '0',
      cost: num(pick(row, map, ['cost', 'unit cost', 'rate'])) ?? '0',
      sellingPrice: num(pick(row, map, ['selling price', 'sellingprice', 'price'])) ?? '0',
      status: str(pick(row, map, ['status'])) ?? 'active',
      approval: str(pick(row, map, ['approval'])) ?? 'approved',
      partWeightGrams: num(pick(row, map, ['part weight', 'partweight', 'part weight grams'])) ?? '0',
      runnerWeightGrams: num(pick(row, map, ['runner weight', 'runnerweight'])) ?? '0',
      cavityCount: int(pick(row, map, ['cavity', 'cavity count', 'cavitycount'])) ?? 1,
      cycleTime: num(pick(row, map, ['cycle time', 'cycletime'])) ?? '0',
      cycleTimeSeconds: num(pick(row, map, ['cycle time seconds', 'cycletimeseconds'])) ?? '0',
      moldCode: str(pick(row, map, ['mold code', 'moldcode', 'mould code'])),
      safetyStock: num(pick(row, map, ['safety stock', 'safetystock'])) ?? '0',
      valuationMethod: str(pick(row, map, ['valuation method', 'valuationmethod'])) ?? 'FIFO',
      description: str(pick(row, map, ['description', 'remarks'])),
      itemGroup: str(pick(row, map, ['item group', 'itemgroup'])),
      resinType: str(pick(row, map, ['resin type', 'resintype', 'material'])),
      color: str(pick(row, map, ['color', 'colour'])),
      hsnCode: str(pick(row, map, ['hsn', 'hsn code', 'hsncode'])),
      supplier: str(pick(row, map, ['supplier', 'vendor'])),
      leadTime: str(pick(row, map, ['lead time', 'leadtime'])),
      defaultWarehouse: str(pick(row, map, ['default warehouse', 'warehouse'])),
      defaultBin: str(pick(row, map, ['default bin', 'bin'])),
      tenantId: ctx.tenantId,
      plantId: ctx.plantId,
    };

    const existing = await db
      .select({ id: schema.items.id })
      .from(schema.items)
      .where(and(eq(schema.items.tenantId, ctx.tenantId), eq(schema.items.code, code), isNull(schema.items.deletedAt)))
      .limit(1);

    if (existing.length > 0) {
      if (!ctx.dryRun) {
        await db.update(schema.items).set({ ...values, updatedAt: new Date() }).where(eq(schema.items.id, existing[0].id));
      }
      res.updated++;
    } else {
      if (!ctx.dryRun) await db.insert(schema.items).values(values);
      res.inserted++;
    }
  }
  return res;
}

async function importCustomers(rows: Row[], ctx: Ctx): Promise<ImportResult> {
  const db = getDrizzle();
  const res: ImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  for (const [i, row] of rows.entries()) {
    const map = headerMap(row);
    const code = str(pick(row, map, ['code', 'customer code', 'customercode']));
    const name = str(pick(row, map, ['name', 'customer name', 'company']));
    if (!code || !name) { res.skipped++; res.errors.push(`row ${i + 2}: missing code/name`); continue; }

    const values = {
      id: code,
      code,
      name,
      customerType: str(pick(row, map, ['customer type', 'type'])) ?? 'OEM',
      tier: str(pick(row, map, ['tier'])) ?? 'Tier 1',
      gstin: str(pick(row, map, ['gstin', 'gst'])),
      pan: str(pick(row, map, ['pan'])),
      creditLimit: num(pick(row, map, ['credit limit', 'creditlimit'])) ?? '1000000',
      creditDays: int(pick(row, map, ['credit days', 'creditdays'])) ?? 30,
      status: str(pick(row, map, ['status'])) ?? 'active',
      paymentTerms: str(pick(row, map, ['payment terms', 'paymentterms'])) ?? 'Net 30 Days',
      incoterms: str(pick(row, map, ['incoterms'])) ?? 'DAP',
      currency: str(pick(row, map, ['currency'])) ?? 'INR (₹)',
      tenantId: ctx.tenantId,
      plantId: ctx.plantId,
    };

    const existing = await db
      .select({ id: schema.customers.id })
      .from(schema.customers)
      .where(and(eq(schema.customers.tenantId, ctx.tenantId), eq(schema.customers.code, code), isNull(schema.customers.deletedAt)))
      .limit(1);

    if (existing.length > 0) {
      if (!ctx.dryRun) await db.update(schema.customers).set({ ...values, updatedAt: new Date() }).where(eq(schema.customers.id, existing[0].id));
      res.updated++;
    } else {
      if (!ctx.dryRun) await db.insert(schema.customers).values(values);
      res.inserted++;
    }
  }
  return res;
}

async function importSuppliers(rows: Row[], ctx: Ctx): Promise<ImportResult> {
  const db = getDrizzle();
  const res: ImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  for (const [i, row] of rows.entries()) {
    const map = headerMap(row);
    const code = str(pick(row, map, ['code', 'supplier code', 'suppliercode']));
    const name = str(pick(row, map, ['name', 'supplier name', 'vendor name', 'company']));
    if (!code || !name) { res.skipped++; res.errors.push(`row ${i + 2}: missing code/name`); continue; }

    const values = {
      id: code,
      code,
      name,
      type: str(pick(row, map, ['type', 'supplier type'])) ?? 'Raw Material',
      category: str(pick(row, map, ['category'])),
      rating: num(pick(row, map, ['rating'])) ?? '4.0',
      status: str(pick(row, map, ['status'])) ?? 'active',
      paymentTerms: str(pick(row, map, ['payment terms', 'paymentterms'])) ?? 'Net 30 Days',
      currency: str(pick(row, map, ['currency'])) ?? 'INR (₹)',
      tenantId: ctx.tenantId,
      plantId: ctx.plantId,
    };

    const existing = await db
      .select({ id: schema.suppliers.id })
      .from(schema.suppliers)
      .where(and(eq(schema.suppliers.tenantId, ctx.tenantId), eq(schema.suppliers.code, code), isNull(schema.suppliers.deletedAt)))
      .limit(1);

    if (existing.length > 0) {
      if (!ctx.dryRun) await db.update(schema.suppliers).set({ ...values, updatedAt: new Date() }).where(eq(schema.suppliers.id, existing[0].id));
      res.updated++;
    } else {
      if (!ctx.dryRun) await db.insert(schema.suppliers).values(values);
      res.inserted++;
    }
  }
  return res;
}

async function importWarehouses(rows: Row[], ctx: Ctx): Promise<ImportResult> {
  const db = getDrizzle();
  const res: ImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  for (const [i, row] of rows.entries()) {
    const map = headerMap(row);
    const code = str(pick(row, map, ['code', 'warehouse code', 'warehousecode']));
    const name = str(pick(row, map, ['name', 'warehouse name']));
    if (!code || !name) { res.skipped++; res.errors.push(`row ${i + 2}: missing code/name`); continue; }

    const values = {
      id: code,
      code,
      name,
      plantId: str(pick(row, map, ['plant id', 'plantid', 'plant'])) ?? ctx.plantId ?? '',
      locationType: str(pick(row, map, ['location type', 'locationtype', 'type'])) ?? 'Main',
      address: str(pick(row, map, ['address'])),
      tenantId: ctx.tenantId,
    };

    const existing = await db
      .select({ id: schema.warehouses.id })
      .from(schema.warehouses)
      .where(and(eq(schema.warehouses.tenantId, ctx.tenantId), eq(schema.warehouses.code, code), isNull(schema.warehouses.deletedAt)))
      .limit(1);

    if (existing.length > 0) {
      if (!ctx.dryRun) await db.update(schema.warehouses).set({ ...values, updatedAt: new Date() }).where(eq(schema.warehouses.id, existing[0].id));
      res.updated++;
    } else {
      if (!ctx.dryRun) await db.insert(schema.warehouses).values(values);
      res.inserted++;
    }
  }
  return res;
}

async function importMachines(rows: Row[], ctx: Ctx): Promise<ImportResult> {
  const db = getDrizzle();
  const res: ImportResult = { inserted: 0, updated: 0, skipped: 0, errors: [] };
  for (const [i, row] of rows.entries()) {
    const map = headerMap(row);
    const code = str(pick(row, map, ['code', 'machine code', 'machinecode']));
    const name = str(pick(row, map, ['name', 'machine name']));
    const tonnage = int(pick(row, map, ['tonnage', 'ton']));
    if (!code || !name || tonnage === undefined) { res.skipped++; res.errors.push(`row ${i + 2}: missing code/name/tonnage`); continue; }

    const values = {
      id: code,
      code,
      name,
      tonnage,
      plant: str(pick(row, map, ['plant'])) ?? 'Plant 1',
      status: str(pick(row, map, ['status'])) ?? 'running',
      brand: str(pick(row, map, ['brand', 'make'])),
      model: str(pick(row, map, ['model'])),
      hourlyRate: num(pick(row, map, ['hourly rate', 'hourlyrate', 'rate'])) ?? '850.0',
      tenantId: ctx.tenantId,
      plantId: ctx.plantId,
    };

    const existing = await db
      .select({ id: schema.machines.id })
      .from(schema.machines)
      .where(and(eq(schema.machines.tenantId, ctx.tenantId), eq(schema.machines.code, code), isNull(schema.machines.deletedAt)))
      .limit(1);

    if (existing.length > 0) {
      if (!ctx.dryRun) await db.update(schema.machines).set({ ...values, updatedAt: new Date() }).where(eq(schema.machines.id, existing[0].id));
      res.updated++;
    } else {
      if (!ctx.dryRun) await db.insert(schema.machines).values(values);
      res.inserted++;
    }
  }
  return res;
}

const IMPORTERS: Record<string, (rows: Row[], ctx: Ctx) => Promise<ImportResult>> = {
  items: importItems,
  customers: importCustomers,
  suppliers: importSuppliers,
  warehouses: importWarehouses,
  machines: importMachines,
};

/**
 * Filename -> table alias. Lets legacy/descriptive filenames (e.g. the shared
 * `Items-master.xls`) route to the right importer without renaming the file.
 */
const FILE_ALIASES: Record<string, string> = {
  itemsmaster: 'items',
  itemmaster: 'items',
  item: 'items',
  itemlist: 'items',
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const only = args.find((a) => !a.startsWith('--'));

  await initNodeDatabase();
  const db = getDrizzle();

  const [tenant] = await db
    .select({ id: schema.tenants.id })
    .from(schema.tenants)
    .where(eq(schema.tenants.code, config.tenantCode))
    .limit(1);
  if (!tenant) throw new Error(`Tenant '${config.tenantCode}' not found. Start the API once so bootstrap runs.`);

  const [plant] = await db
    .select({ id: schema.plants.id })
    .from(schema.plants)
    .where(and(eq(schema.plants.tenantId, tenant.id), eq(schema.plants.isDefault, true), isNull(schema.plants.deletedAt)))
    .limit(1);

  const ctx: Ctx = { tenantId: tenant.id, plantId: plant?.id ?? null, dryRun };

  if (!existsSync(IMPORT_DIR)) {
    console.log(`No import folder found. Create it and drop your files there:\n  ${IMPORT_DIR}`);
    await closeNodeDatabase(getGlobalPool());
    return;
  }

  const files = readdirSync(IMPORT_DIR).filter((f) => ['.xlsx', '.xls', '.csv'].includes(extname(f).toLowerCase()));
  if (files.length === 0) {
    console.log(`No .xlsx/.csv files found in ${IMPORT_DIR}`);
    await closeNodeDatabase(getGlobalPool());
    return;
  }

  console.log(`Tenant: ${config.tenantCode} (${tenant.id})  Plant: ${plant?.id ?? 'none'}  Dry-run: ${dryRun}\n`);

  let total = { inserted: 0, updated: 0, skipped: 0 };
  for (const file of files) {
    const rawName = norm(basename(file, extname(file)));
    const table = FILE_ALIASES[rawName] ?? rawName;
    if (only && norm(only) !== table && norm(only) !== rawName) continue;
    const importer = IMPORTERS[table];
    if (!importer) { console.log(`- ${file}: no importer for '${table}' (skipped)`); continue; }

    const rows = readSheet(resolve(IMPORT_DIR, file));
    const r = await importer(rows, ctx);
    total.inserted += r.inserted; total.updated += r.updated; total.skipped += r.skipped;
    console.log(`- ${file}: ${rows.length} rows -> inserted ${r.inserted}, updated ${r.updated}, skipped ${r.skipped}`);
    for (const e of r.errors.slice(0, 10)) console.log(`    ! ${e}`);
    if (r.errors.length > 10) console.log(`    ! ...and ${r.errors.length - 10} more`);
  }

  console.log(`\nTotal: inserted ${total.inserted}, updated ${total.updated}, skipped ${total.skipped}${dryRun ? ' (dry-run, nothing written)' : ''}`);
  await closeNodeDatabase(getGlobalPool());
}

main().catch((err) => { console.error(err); process.exit(1); });
