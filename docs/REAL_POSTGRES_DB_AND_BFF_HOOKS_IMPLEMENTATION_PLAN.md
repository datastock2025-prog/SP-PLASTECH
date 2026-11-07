# Real PostgreSQL Database Refactoring & Domain BFF Hook Cleanup Plan
**Objectives:**
1. **Decommission `PGlite` (`@electric-sql/pglite`) & Inline `CREATE TABLE` SQL Test Suites**: Remove all in-memory `PGlite` files and raw `CREATE TABLE` DDL blocks across the workspace, refactoring all backend & BFF verification suites to execute against the **real PostgreSQL 16 database** and its real migrated tables (`items`, `bill_of_materials`, `sales_orders`, `customers`, `purchase_orders`, `suppliers`, `warehouse_stock`, `work_orders`, `machines`, `journal_entries`, `qc_inspections`, `audit_logs`).
2. **Complete the 5 Remaining Domain Hook BFF & Primitive `queryKey` Cleanups + Master Data Alignment**: Refactor `useSales.ts`, `useProcurement.ts`, `useManufacturing.ts`, `useFinance.ts`, `useWarehouse.ts`, and `useMasterData.ts` / `useEngineering.ts` so every module uses **flat primitive tuple `queryKey`s**, consumes the **real PostgreSQL BFF endpoints (`/api/v1/bff/*`)**, and removes static client-side seed arrays (`INITIAL_INVENTORY_STOCK`).

---

## 1. Forensic Inventory: What Is Already There vs. What Needs to Change

### 1.1 Backend Database & Test Suite Inventory (`middleware/`)

| File / Component | What Is Already There Today | Problem / Why It Must Change | What We Will Do (Target State) |
| :--- | :--- | :--- | :--- |
| **`middleware/src/db.ts`** & **`schema/erp.ts`** | Full `pg.Pool` (`node-postgres`) + `drizzle-orm/node-postgres` (`getDrizzle()`, `withDrizzleTx()`, `withTx()`) connected to real PostgreSQL (`sp_plastech`) with 40+ real migrated ERP tables and RLS policies. | Already production-ready, but test files bypass `db.ts` and spin up fake `new PGlite()` instances with manually pasted `CREATE TABLE` strings. | Use `initNodeDatabase()`, `getDrizzle()`, and `withDrizzleTx()` directly against the real PostgreSQL database in all verification suites. |
| **`middleware/src/modules/masterdata/items.pglite.test.ts`** | Uses `new PGlite()` + `drizzle-orm/pglite` and 48 lines of hardcoded `CREATE TABLE items (...)` SQL DDL. | Duplicates table schema in raw SQL strings; does not test real PostgreSQL indexes, triggers, or constraints. | **DELETE `items.pglite.test.ts`** and consolidate real PostgreSQL item repository verification into `items.contract.test.ts`. |
| **`middleware/src/bff/bff.pglite.test.ts`** | Uses `new PGlite()` + hardcoded `CREATE TABLE items (...)` SQL DDL, and only mocks formatters for BOM/Sales/PO/Warehouse/WO. | Does not execute the real SQL `LEFT JOIN` projectors (`BOM_BFF_LIST_COLUMNS`, `SO_BFF_LIST_COLUMNS`, `PO_BFF_LIST_COLUMNS`, `WO_BFF_LIST_COLUMNS`) against real PostgreSQL tables. | **DELETE `bff.pglite.test.ts`** and replace with **`middleware/src/bff/bff.postgres.test.ts`** executing real Drizzle BFF queries against the real PostgreSQL tables (`items`, `bill_of_materials`, `sales_orders`, `customers`, `purchase_orders`, `suppliers`, `warehouse_stock`, `work_orders`, `machines`, `journal_entries`). |
| **`middleware/src/modules/masterdata/items.contract.test.ts`** | Uses `new PGlite()` + 48 lines of hardcoded `CREATE TABLE items (...)` SQL DDL. | Bypasses real PostgreSQL `items` table and real `tenants` foreign key constraints. | **Refactor `items.contract.test.ts`** to remove `PGlite` and inline `CREATE TABLE` SQL, running all CRUD, OCC version check, summary, and pagination assertions against the **real PostgreSQL `items` table** (cleaning up test records in a `finally` block). |
| **`middleware/src/core/resource.test.ts`** & **`events.test.ts`** | Both import `PGlite` and execute raw `CREATE TABLE qc_inspections ...`, `CREATE TABLE audit_logs ...`, `CREATE TABLE idempotency_keys ...`. | Uses in-memory WASM emulator instead of the real PostgreSQL tables and triggers already created by `db/migrations/`. | **Refactor both files** to connect to the real PostgreSQL database via `initNodeDatabase()` / `pool` and run against the real `qc_inspections`, `audit_logs`, and `idempotency_keys` tables with zero `CREATE TABLE` SQL. |
| **`middleware/package.json`** | Contains `"@electric-sql/pglite": "^0.5.10"` dependency and `"test:items": "tsx src/modules/masterdata/items.pglite.test.ts"`. | Retains unused WASM PGlite dependency and script pointing to deleted file. | Remove `@electric-sql/pglite` from `dependencies` and update scripts (`test:items`, `test:bff`, `test:contract`) to run against real PostgreSQL. |

---

### 1.2 Frontend Domain Hooks Inventory (`frontend/src/modules/*/api/`)

| Module & File | What Is Already There Today | What Needs to Be Added / Refactored |
| :--- | :--- | :--- |
| **1. Master Data & Engineering** (`useMasterData.ts`, `useEngineering.ts`) | `usePaginatedItems` and `useItemDetail` already use `/bff/masterdata/items-workspace` and `/bff/masterdata/items/:id` with flat primitive `queryKey`s. However, `useBoms(filter)` in `useEngineering.ts` still passes a mutable `filter` object into `queryKeys.engineering.boms(filter)` and fetches full `lines` JSONB via `/bill-of-materials`. | • In `useMasterData.ts`: Ensure `useItems` also uses `/bff/masterdata/items-workspace` so any caller of `useItems` benefits from the lean BFF projection + KPI cache hydration.<br>• In `useEngineering.ts`: Refactor `useBoms` queryKey to a flat primitive tuple (`['engineering', 'boms', page, limit, search, status]`) and wire `useBomWorkspaceBff` (`/bff/engineering/bom-workspace`) so BOM lists and KPIs hydrate from real PostgreSQL without downloading megabytes of raw `lines` JSONB. |
| **2. Sales Module** (`useSales.ts`) | `useSalesOrders(filter)` passes mutable `filter` object into `queryKey: queryKeys.sales.orders(filter)` and calls `/sales-orders` + client-side `normalizeSalesOrder`. `useSalesSummary()` makes a second separate HTTP call. | • Replace object `queryKey` with flat primitive tuple `['sales', 'orders', page, limit, search, status, sortBy, sortOrder]`.<br>• Route list fetches through `/bff/sales/orders-workspace` (which `LEFT JOIN`s `customers` in PostgreSQL and returns `kpis` in 1 round-trip), automatically populating `queryClient.setQueryData(queryKeys.sales.summary(), kpis)`. |
| **3. Procurement Module** (`useProcurement.ts`) | `usePurchaseOrders(filter)` passes mutable `filter` object into `queryKey: queryKeys.procurement.purchaseOrders(filter)` and calls `/purchase-orders` + client-side `normalizePurchaseOrder`. `useProcurementSummary()` makes a second HTTP call. | • Replace object `queryKey` with flat primitive tuple `['procurement', 'purchaseOrders', page, limit, search, status, sortBy, sortOrder]`.<br>• Route list fetches through `/bff/procurement/po-workspace` (which `LEFT JOIN`s `suppliers` in PostgreSQL and returns PO/PR KPIs in 1 round-trip), hydrating `queryClient.setQueryData(queryKeys.procurement.summary(), kpis)`. |
| **4. Manufacturing Module** (`useManufacturing.ts`) | `useWorkOrders(status, filter)` passes `{ status, ...filter }` object into `queryKey`, calls `/work-orders`, and filters `status` on the client (`mapped.filter(...)`). | • Replace object `queryKey` with flat primitive tuple `['manufacturing', 'workOrders', status || 'ALL', page, limit, search]`.<br>• Route through `/bff/manufacturing/shopfloor-workspace` so PostgreSQL performs the `status` filter, `LEFT JOIN`s `items` & `machines`, computes `progressPct`, and returns shopfloor KPIs in 1 round-trip. |
| **5. Finance Module** (`useFinance.ts`) | `useAccounts(filter)` uses `[...queryKeys.finance.accounts(), filter]` (object in `queryKey`) and `useJournalEntries()` downloads full `lines` JSONB for every journal entry. | • Replace object `queryKey`s in `useAccounts` and `useJournalEntries` with flat primitive tuples (`['finance', 'accounts', page, limit, search]`, `['finance', 'journalEntries', page, limit, status]`).<br>• Wire `useJournalEntries` to `/bff/finance/ledger-workspace` to strip heavy `lines` JSONB on list load and hydrate Finance KPIs in 1 round-trip. |
| **6. Warehouse Module** (`useWarehouse.ts`) | Lines 40–41 import static `INITIAL_INVENTORY_STOCK` and `INITIAL_STOCK_MOVEMENT_LEDGER` from `@/src/data/warehouseData` (`let inMemoryStock = [...INITIAL_INVENTORY_STOCK]`), violating Rule 3 (SSOT) and bloating the bundle. | • Remove `INITIAL_INVENTORY_STOCK` and `INITIAL_STOCK_MOVEMENT_LEDGER` imports from `useWarehouse.ts` (initialize `inMemoryStock = []` and `inMemoryLedger = []`, synced purely from real PostgreSQL queries).<br>• Wire `useWarehouseStock` to `/bff/warehouse/stock-workspace` with flat primitive tuple `queryKey` (`['warehouse', 'stock', page, limit, search]`). |

---

## 2. Architecture Diagram: Real PostgreSQL + End-to-End BFF Flow

```mermaid
flowchart TD
    subgraph UI ["React 19 Frontend (Zero Static Seed Data / Zero Object QueryKeys)"]
        MD["useMasterData.ts\n['masterData', 'paginatedItems', page, limit, ...]"]
        ENG["useEngineering.ts\n['engineering', 'boms', page, limit, ...]"]
        SAL["useSales.ts\n['sales', 'orders', page, limit, ...]"]
        PROC["useProcurement.ts\n['procurement', 'purchaseOrders', page, limit, ...]"]
        MFG["useManufacturing.ts\n['manufacturing', 'workOrders', status, page, ...]"]
        FIN["useFinance.ts\n['finance', 'journalEntries', page, limit, ...]"]
        WH["useWarehouse.ts\n['warehouse', 'stock', page, limit, ...]"]
    end

    subgraph BFF ["Hono + Drizzle BFF Layer (middleware/src/bff/)"]
        B1["GET /api/v1/bff/masterdata/items-workspace"]
        B2["GET /api/v1/bff/engineering/bom-workspace"]
        B3["GET /api/v1/bff/sales/orders-workspace"]
        B4["GET /api/v1/bff/procurement/po-workspace"]
        B5["GET /api/v1/bff/manufacturing/shopfloor-workspace"]
        B6["GET /api/v1/bff/finance/ledger-workspace"]
        B7["GET /api/v1/bff/warehouse/stock-workspace"]
    end

    subgraph PG ["Real PostgreSQL 16 Database (sp_plastech)"]
        T1[("Real Tables:\nitems • bill_of_materials • sales_orders\ncustomers • purchase_orders • suppliers\nwork_orders • machines • warehouse_stock\ngl_accounts • journal_entries • audit_logs")]
    end

    MD --> B1
    ENG --> B2
    SAL --> B3
    PROC --> B4
    MFG --> B5
    FIN --> B6
    WH --> B7

    B1 & B2 & B3 & B4 & B5 & B6 & B7 ===>|"withDrizzleTx (Real pg.Pool)\nZero PGlite • Zero Inline DDL"| T1
```

---

## 3. Step-by-Step Execution Plan

### Step 1: Remove `PGlite` & Refactor Backend Tests to Real PostgreSQL Tables
1. **Delete `PGlite`-only test files**:
   - Delete `middleware/src/modules/masterdata/items.pglite.test.ts`.
   - Delete `middleware/src/bff/bff.pglite.test.ts`.
2. **Refactor `middleware/src/modules/masterdata/items.contract.test.ts` to Real PostgreSQL**:
   - Remove `import { PGlite } from '@electric-sql/pglite'` and remove the 48-line `CREATE TABLE items` SQL string.
   - Connect to the real PostgreSQL database via `initNodeDatabase()` and `getDrizzle()` (`middleware/src/db.ts`), resolve a real `tenant_id` from `schema.tenants` (or bootstrap tenant), run all Item Master repository + BFF lean projection tests against the real `items` table, and clean up created test rows in `finally`.
3. **Create `middleware/src/bff/bff.postgres.test.ts`**:
   - Connect to the real PostgreSQL database (`initNodeDatabase()`, `withDrizzleTx`) and verify all 7 BFF SQL projectors (`ITEM_BFF_LIST_COLUMNS`, `BOM_BFF_LIST_COLUMNS`, `SO_BFF_LIST_COLUMNS`, `PO_BFF_LIST_COLUMNS`, `WAREHOUSE_BFF_LIST_COLUMNS`, `WO_BFF_LIST_COLUMNS`, `JE_BFF_LIST_COLUMNS`) and formatters directly against the real PostgreSQL tables.
4. **Refactor `middleware/src/core/resource.test.ts` & `middleware/src/core/events.test.ts`**:
   - Replace `new PGlite()` and raw `CREATE TABLE` blocks with the real PostgreSQL connection pool (`initNodeDatabase()`, `getGlobalPool()`) operating on the real `qc_inspections`, `audit_logs`, and `idempotency_keys` tables.
5. **Clean `middleware/package.json`**:
   - Remove `"@electric-sql/pglite"` from `dependencies`.
   - Update npm scripts: `"test:items": "tsx src/modules/masterdata/items.contract.test.ts"` and `"test:bff": "tsx src/bff/bff.postgres.test.ts"`.

### Step 2: Execute the 5 Domain Hook BFF & Primitive `queryKey` Cleanups (+ Master Data / Engineering)
1. **Master Data (`useMasterData.ts`)**:
   - Update `useItems` to fetch from `/bff/masterdata/items-workspace` and hydrate `['masterData', 'itemCatalogStats']` in 1 round-trip.
2. **Sales (`useSales.ts`)**:
   - Refactor `useSalesOrders` to use a flat primitive tuple `queryKey` and fetch from `/bff/sales/orders-workspace`, hydrating Sales KPIs in 1 round-trip.
3. **Procurement (`useProcurement.ts`)**:
   - Refactor `usePurchaseOrders` to use a flat primitive tuple `queryKey` and fetch from `/bff/procurement/po-workspace`, hydrating Procurement KPIs in 1 round-trip.
4. **Manufacturing (`useManufacturing.ts`)**:
   - Refactor `useWorkOrders` to use a flat primitive tuple `queryKey` and fetch from `/bff/manufacturing/shopfloor-workspace` with server-side status filtering and joined item/machine names.
5. **Finance (`useFinance.ts`)**:
   - Refactor `useAccounts` and `useJournalEntries` to use flat primitive tuple `queryKey`s and fetch journal entries via `/bff/finance/ledger-workspace`.
6. **Warehouse (`useWarehouse.ts`)**:
   - Remove static `INITIAL_INVENTORY_STOCK` and `INITIAL_STOCK_MOVEMENT_LEDGER` seed imports from `inMemoryStock` / `inMemoryLedger` initialization and wire `useWarehouseStock` to `/bff/warehouse/stock-workspace` with flat primitive tuple `queryKey`s.

### Step 3: Verification & Governance Sync (✅ 100% COMPLETED)
1. **TypeScript Compilation (`0` Errors)**:
   - Verified `npm --prefix middleware run typecheck` (`0` errors).
   - Verified `node ./node_modules/typescript/bin/tsc -p frontend/tsconfig.json --noEmit` (`0` errors).
2. **Real PostgreSQL Test Suites Refactored (Zero `PGlite`, Zero Inline `CREATE TABLE` DDL)**:
   - Deleted `middleware/src/modules/masterdata/items.pglite.test.ts` and `middleware/src/bff/bff.pglite.test.ts`.
   - Removed `@electric-sql/pglite` from `middleware/package.json` and updated `"test:items"` and `"test:bff"` scripts.
   - Refactored `middleware/src/modules/masterdata/items.contract.test.ts`, `middleware/src/bff/bff.postgres.test.ts`, `middleware/src/core/resource.test.ts`, and `middleware/src/core/events.test.ts` to run directly against real PostgreSQL tables via `initNodeDatabase()`, `getDrizzle()`, and `getGlobalPool()`.
3. **All Domain Hooks (Primary + Secondary) & `queryKeys.ts` Aligned to BFF & Flat Primitive `queryKey`s**:
   - `frontend/src/modules/masterdata/api/useMasterData.ts` (`useItems`, `usePaginatedItems`, `useItemDetail`)
   - `frontend/src/modules/engineering/api/useEngineering.ts` (`useBoms`, `useBomWorkspaceBff`)
   - `frontend/src/modules/sales/api/useSales.ts` (`useSalesOrders`, `useSalesWorkspaceBff`)
   - `frontend/src/modules/procurement/api/useProcurement.ts` (`usePurchaseOrders`, `useProcurementWorkspaceBff`)
   - `frontend/src/modules/manufacturing/api/useManufacturing.ts` (`useWorkOrders`, `useShopfloorWorkspaceBff`)
   - `frontend/src/modules/finance/api/useFinance.ts` (`useAccounts`, `useJournalEntries`, `useFinanceWorkspaceBff`)
   - `frontend/src/modules/warehouse/api/useWarehouse.ts` (`useWarehouseStock`, `useStockLedger`, `useWarehouseWorkspaceBff` — static `INITIAL_INVENTORY_STOCK` and `INITIAL_STOCK_MOVEMENT_LEDGER` seed imports removed)
   - `frontend/src/modules/quality/api/useQuality.ts` (`useNcrs`, `useCapas`, `useCoas` — flat primitive tuple `queryKey`s)
   - `frontend/src/modules/maintenance/api/useMaintenance.ts` (`useMaintenanceWorkOrders`, `useEquipmentAssets` — flat primitive tuple `queryKey`s)
   - `frontend/src/modules/hr/api/useHr.ts` (`useEmployees`, `useAttendance`, `useDepartments` — flat primitive tuple `queryKey`s, static `INITIAL_HR_DEPARTMENTS` seed import removed)
   - `frontend/src/modules/analytics/api/useAnalytics.ts` (`useExecutiveKpis` — flat primitive tuple `queryKey`)
   - `frontend/src/shared/queryKeys.ts` (all 20 domain key factories converted from `{ filter }` / `{ plantId }` object wrappers to flat primitive tuples)
4. **Governance Updated**:
   - Added Rule 18 to `GEMINI.md` enforcing real PostgreSQL 16 verification and prohibiting `PGlite` or inline `CREATE TABLE` test DDL.

