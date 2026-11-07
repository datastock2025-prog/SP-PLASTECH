import assert from 'node:assert/strict';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { initNodeDatabase, getDrizzle, getGlobalPool, closeNodeDatabase, schema } from '../database.js';
import { verifySchemaVersion } from '../schemaMigrations.js';
import { itemRepository } from '../modules/masterdata/items.repository.js';
import {
  BOM_BFF_LIST_COLUMNS,
  SO_BFF_LIST_COLUMNS,
  PO_BFF_LIST_COLUMNS,
  WAREHOUSE_BFF_LIST_COLUMNS,
  WO_BFF_LIST_COLUMNS,
  JE_BFF_LIST_COLUMNS,
} from './projectors/index.js';
import {
  formatBomListRow,
  formatSalesOrderListRow,
  formatPurchaseOrderListRow,
  formatWarehouseStockRow,
  formatWorkOrderListRow,
  formatJournalEntryListRow,
} from './formatters/index.js';
import { ItemListRowBffSchema } from './contracts/index.js';

async function runRealPostgresBffSuite() {
  console.log('🚀 [Real PostgreSQL BFF Suite] Verifying End-to-End BFF Projectors & Formatters against Real DB Tables...');
  const t0 = performance.now();

  await initNodeDatabase();
  await verifySchemaVersion();
  const db = getDrizzle() as any;

  const tenantId = '11111111-1111-4111-8111-111111111199';
  const actorId = 'bff-real-pg-admin';
  const suffix = Date.now().toString().slice(-6);

  await db
    .insert(schema.tenants)
    .values({ id: tenantId, code: `BFF_PG_${suffix}`, name: 'BFF Real Postgres Tenant' })
    .onConflictDoNothing();

  try {
    // 1. Seed Real PostgreSQL `items` Table & Verify BFF Lean Projection + On-Demand Detail
    const item = await itemRepository.create(
      db,
      tenantId,
      {
        code: `BFF-SKU-${suffix}`,
        name: 'Automotive Headlamp Housing ABS',
        category: 'Finished Good',
        unit: 'NOS',
        stock: '80',
        minStock: '100',
        reorderPoint: '120',
        cost: '120.00',
        sellingPrice: '200.00',
        moldCode: 'MOLD-HL-01',
        cavityCount: 2,
        cycleTimeSeconds: '34.5',
        description: 'Heavy technical specification stored in real PostgreSQL column',
        plant: 'Plant 2 - Chakan',
        documents: [{ name: 'CAD.step', url: 'https://example.com/cad.step' }],
      } as any,
      actorId
    );

    const leanItems = await itemRepository.findLeanPaginated(db, tenantId, { page: 1, limit: 20 });
    assert.equal(leanItems.meta.total, 1);
    const leanRow = ItemListRowBffSchema.parse(leanItems.data[0]);
    assert.equal(leanRow.code, `BFF-SKU-${suffix}`);
    assert.equal(leanRow.stockHealth, 'LOW_STOCK');
    assert.equal(leanRow.marginPct, 40);
    assert.equal(leanRow.plant, 'Plant 2 - Chakan');
    assert.equal((leanItems.data[0] as any).description, undefined, 'Lean BFF row strips description');
    console.log('  ✔ Test 1: Real PostgreSQL `items` BFF lean projection & single-pass window count verified');

    const fullDetail = await itemRepository.findById(db, tenantId, item.id);
    assert.equal(fullDetail?.description, 'Heavy technical specification stored in real PostgreSQL column');
    console.log('  ✔ Test 2: Real PostgreSQL `items` on-demand Full Detail hydration verified');

    // 2. Verify Engineering BOM BFF SQL Join (`bill_of_materials LEFT JOIN items`) on Real Tables
    const bomId = `BOM-PG-${suffix}`;
    await db.insert(schema.billOfMaterials).values({
      id: bomId,
      tenantId,
      itemCode: item.code,
      bomVersion: 'v2.0',
      status: 'approved',
      lines: [
        { component_item_code: 'RM-ABS-01', quantity_per_unit: 0.25 },
        { component_item_code: 'MB-BLK-01', quantity_per_unit: 0.01 },
      ],
    });

    const bomRows = await db
      .select(BOM_BFF_LIST_COLUMNS)
      .from(schema.billOfMaterials)
      .leftJoin(
        schema.items,
        and(
          eq(schema.items.code, schema.billOfMaterials.itemCode),
          eq(schema.items.tenantId, tenantId),
          isNull(schema.items.deletedAt)
        )
      )
      .where(and(eq(schema.billOfMaterials.tenantId, tenantId), isNull(schema.billOfMaterials.deletedAt)));

    assert.equal(bomRows.length, 1);
    const formattedBom = formatBomListRow(bomRows[0]);
    assert.equal(formattedBom.itemName, 'Automotive Headlamp Housing ABS', 'SQL LEFT JOIN resolved itemName from real items table');
    assert.equal(formattedBom.componentCount, 2, 'SQL jsonb_array_length computed 2 components without transferring raw lines JSONB');
    console.log('  ✔ Test 3: Real PostgreSQL `bill_of_materials LEFT JOIN items` BFF projection verified');

    // 3. Verify Sales Orders (`sales_orders LEFT JOIN customers`) & Procurement (`purchase_orders LEFT JOIN suppliers`) on Real Tables
    const custId = `CUST-PG-${suffix}`;
    const soId = `SO-PG-${suffix}`;
    await db.insert(schema.customers).values({
      id: custId,
      tenantId,
      code: `C-${suffix}`,
      name: 'Tata Motors Passenger Vehicles',
      tier: 'Tier 1',
    });
    await db.insert(schema.salesOrders).values({
      id: soId,
      tenantId,
      soNumber: soId,
      customerId: custId,
      status: 'confirmed',
      totalAmount: '185000.00',
      items: [{ itemCode: item.code, qty: 1000 }],
    });

    const soRows = await db
      .select(SO_BFF_LIST_COLUMNS)
      .from(schema.salesOrders)
      .leftJoin(
        schema.customers,
        and(eq(schema.customers.id, schema.salesOrders.customerId), eq(schema.customers.tenantId, tenantId))
      )
      .where(eq(schema.salesOrders.tenantId, tenantId));

    const formattedSo = formatSalesOrderListRow(soRows[0]);
    assert.equal(formattedSo.customerName, 'Tata Motors Passenger Vehicles');
    assert.equal(formattedSo.lineCount, 1);
    console.log('  ✔ Test 4: Real PostgreSQL `sales_orders LEFT JOIN customers` BFF projection verified');

    const supId = `SUP-PG-${suffix}`;
    const poId = `PO-PG-${suffix}`;
    await db.insert(schema.suppliers).values({
      id: supId,
      tenantId,
      code: `S-${suffix}`,
      name: 'Reliance Industries Polymer Div',
    });
    await db.insert(schema.purchaseOrders).values({
      id: poId,
      tenantId,
      poNumber: poId,
      supplierId: supId,
      status: 'open',
      totalAmount: '92500.00',
      items: [{ itemCode: 'RM-PP-01', qty: 500 }, { itemCode: 'MB-BLU-01', qty: 25 }],
    });

    const poRows = await db
      .select(PO_BFF_LIST_COLUMNS)
      .from(schema.purchaseOrders)
      .leftJoin(
        schema.suppliers,
        and(eq(schema.suppliers.id, schema.purchaseOrders.supplierId), eq(schema.suppliers.tenantId, tenantId))
      )
      .where(eq(schema.purchaseOrders.tenantId, tenantId));

    const formattedPo = formatPurchaseOrderListRow(poRows[0]);
    assert.equal(formattedPo.supplierName, 'Reliance Industries Polymer Div');
    assert.equal(formattedPo.lineCount, 2);
    console.log('  ✔ Test 5: Real PostgreSQL `purchase_orders LEFT JOIN suppliers` BFF projection verified');

    // 4. Verify Warehouse (`warehouse_stock`), Manufacturing (`work_orders LEFT JOIN machines`), and Finance (`journal_entries`) on Real Tables
    await db.insert(schema.warehouseStock).values({
      tenantId,
      sku: item.code,
      name: item.name,
      totalOnHand: '1500.00',
      totalValuationInr: '180000.00',
      lots: [{ lotNo: 'LOT-01' }, { lotNo: 'LOT-02' }, { lotNo: 'LOT-03' }],
    });
    const whRows = await db
      .select(WAREHOUSE_BFF_LIST_COLUMNS)
      .from(schema.warehouseStock)
      .where(eq(schema.warehouseStock.tenantId, tenantId));
    const formattedWh = formatWarehouseStockRow(whRows[0]);
    assert.equal(formattedWh.lotCount, 3);

    const machId = `MACH-PG-${suffix}`;
    const woId = `WO-PG-${suffix}`;
    await db.insert(schema.machines).values({
      id: machId,
      tenantId,
      code: `IMM-${suffix}`,
      name: 'Engel Victory 250T',
      tonnage: 250,
      plant: 'Plant 2 - Chakan',
    });
    await db.insert(schema.workOrders).values({
      id: woId,
      tenantId,
      code: woId,
      itemCode: item.code,
      machineId: machId,
      targetQty: 1000,
      producedQty: 800,
      goodQty: 790,
      rejectionQty: 10,
      status: 'running',
    });
    const woRows = await db
      .select(WO_BFF_LIST_COLUMNS)
      .from(schema.workOrders)
      .leftJoin(schema.items, and(eq(schema.items.code, schema.workOrders.itemCode), eq(schema.items.tenantId, tenantId)))
      .leftJoin(schema.machines, and(eq(schema.machines.id, schema.workOrders.machineId), eq(schema.machines.tenantId, tenantId)))
      .where(eq(schema.workOrders.tenantId, tenantId));
    const formattedWo = formatWorkOrderListRow(woRows[0]);
    assert.equal(formattedWo.machineName, 'Engel Victory 250T');
    assert.equal(formattedWo.progressPct, 80);

    await db.insert(schema.journalEntries).values({
      tenantId,
      jeNumber: `JE-PG-${suffix}`,
      description: 'Monthly Resin Consumption Posting',
      totalDebit: '50000.00',
      totalCredit: '50000.00',
      status: 'POSTED',
      lines: [{ accountCode: '5001', debit: 50000 }, { accountCode: '1201', credit: 50000 }],
    });
    const jeRows = await db
      .select(JE_BFF_LIST_COLUMNS)
      .from(schema.journalEntries)
      .where(eq(schema.journalEntries.tenantId, tenantId))
      .orderBy(desc(schema.journalEntries.jeDate));
    const formattedJe = formatJournalEntryListRow(jeRows[0]);
    assert.equal(formattedJe.lineCount, 2);
    console.log('  ✔ Test 6: Real PostgreSQL `warehouse_stock`, `work_orders`, and `journal_entries` BFF projections verified');

    const dur = Math.round(performance.now() - t0);
    console.log(`\n🎉 ALL 6 REAL POSTGRESQL BFF SUITES PASSED in ${dur}ms!\n`);
  } finally {
    // Clean up test tenant data from real PostgreSQL tables
    await db.delete(schema.journalEntries).where(eq(schema.journalEntries.tenantId, tenantId));
    await db.delete(schema.workOrders).where(eq(schema.workOrders.tenantId, tenantId));
    await db.delete(schema.machines).where(eq(schema.machines.tenantId, tenantId));
    await db.delete(schema.warehouseStock).where(eq(schema.warehouseStock.tenantId, tenantId));
    await db.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.tenantId, tenantId));
    await db.delete(schema.suppliers).where(eq(schema.suppliers.tenantId, tenantId));
    await db.delete(schema.salesOrders).where(eq(schema.salesOrders.tenantId, tenantId));
    await db.delete(schema.customers).where(eq(schema.customers.tenantId, tenantId));
    await db.delete(schema.billOfMaterials).where(eq(schema.billOfMaterials.tenantId, tenantId));
    await db.delete(schema.auditLogs).where(eq(schema.auditLogs.tenantId, tenantId));
    await db.delete(schema.items).where(eq(schema.items.tenantId, tenantId));
    await db.delete(schema.tenants).where(eq(schema.tenants.id, tenantId));
    const pool = getGlobalPool();
    if (pool) await closeNodeDatabase(pool);
  }
}

runRealPostgresBffSuite().catch((err) => {
  console.error('❌ Real PostgreSQL BFF Test Suite Failed:', err);
  process.exit(1);
});

