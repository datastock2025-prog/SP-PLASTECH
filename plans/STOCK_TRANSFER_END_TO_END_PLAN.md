# Stock Transfer & Movement System — End-to-End Live Data Plan

## Goal
Remove every static/dummy/array seed from the **Stock Transfer & Movement System** screen and make all tabs work end-to-end against PostgreSQL via middleware REST APIs. Where schema or middleware routes are missing, create them.

## Current State (verified)

### Frontend — static data surface
| File | Static imports | Used for |
|------|----------------|----------|
| [`StockTransferManager.tsx`](frontend/src/modules/warehouse/components/stockTransfer/StockTransferManager.tsx:31) | `INITIAL_STOCK_TRANSFERS`, `INITIAL_RETURNABLE_DCS`, `MASTER_MOLDS_CATALOG` | transfers, returnable DCs, asset registry; plus a hardcoded `shortageNotifications` array (line 55) |
| [`IntraPlantRequisitionsView.tsx`](frontend/src/modules/warehouse/components/stockTransfer/IntraPlantRequisitionsView.tsx:35) | `INITIAL_PRODUCTION_CMRS`, `INITIAL_ASSEMBLY_REQUISITIONS`, `INITIAL_DEFLASH_REQUISITIONS`, `INITIAL_PRODUCTION_RETURNS` | REQUISITIONS tab (4 sub-tabs) |
| [`CreateTransferWizard.tsx`](frontend/src/modules/warehouse/components/stockTransfer/CreateTransferWizard.tsx:50) | `MASTER_PLANTS`, `MASTER_STORES`, `MASTER_ITEMS_CATALOG`, `MASTER_MOLDS_CATALOG`, `INITIAL_PRODUCTION_CMRS`, `INITIAL_ASSEMBLY_REQUISITIONS`, `INITIAL_DEFLASH_REQUISITIONS` | CREATE tab (4-step wizard) |
| [`AssetMoldTransferScreen.tsx`](frontend/src/modules/warehouse/components/stockTransfer/AssetMoldTransferScreen.tsx:25) | `MASTER_MOLDS_CATALOG` | ASSETS tab |
| `InboundReceiptScreen.tsx`, `ReturnableDCScreen.tsx`, `InterPlantTaxComplianceScreen.tsx` | none (props only) | RECEIPT / RETURNABLE / TAX tabs — data flows from manager |

All static arrays live in [`stockTransferData.ts`](frontend/src/data/stockTransferData.ts:1) (1323 lines).

### Middleware — existing
- [`warehouse/routes.ts`](middleware/src/modules/warehouse/routes.ts:10): `registerResourceRoutes` for `/warehouses`, `/warehouse-bins`, `/warehouse-stock`, `/stock`, `/stock-movement-ledger`, `/stock-transactions`; atomic `POST /stock/transfers` + `POST /warehouse/transfers`; `GET /warehouse/transfers`; `GET /warehouse/quarantine`.
- **Missing**: dedicated tables/routes for transfers (header+lines), returnable DCs, asset/mold registry, shortage notifications, maintenance work orders, production CMRs, assembly requisitions, deflash requisitions, production returns, plants, stores.

### DB — existing
- [`business.ts`](middleware/src/schema/business.ts:309): `warehouse_stock`, `stock_movement_ledger`, `warehouses`, `machines`, `items`, `bill_of_materials`, `bom_lines`, `work_orders`.
- **Missing**: all transfer-domain tables listed above.

### Reusable masters (already live — do NOT duplicate)
- Plants → `plants` table (org module). Stores → `warehouses` table. Items → `items` table. Machines → `machines` table. BOMs → `bill_of_materials` + `bom_lines`.

---

## Architecture Decision
Follow the established **`registerResourceRoutes` + zod alias + dbmate migration + React Query hook** pattern used by every other module. One new migration, one new schema block, one new routes block, one new frontend API file, then rewire the 4 components.

```mermaid
flowchart LR
  A[stockTransferData.ts static arrays] -->|DELETE| B[React Query hooks]
  B --> C[useStockTransferApi.ts]
  C --> D[middleware warehouse routes]
  D --> E[registerResourceRoutes]
  E --> F[(PostgreSQL new tables)]
  G[plants/warehouses/items/machines/BOM] -->|reuse live| C
```

---

## Phase 1 — Database Schema (migration)

Create [`db/migrations/20261113000000_stock_transfer_domain.sql`](db/migrations/20261113000000_stock_transfer_domain.sql) following the exact conventions in [`20261027000000_warehouse_stock_ledger.sql`](db/migrations/20261027000000_warehouse_stock_ledger.sql:1) (`-- migrate:up`, `CREATE TABLE IF NOT EXISTS`, unique indexes, RLS enable/force + tenant policy, `GRANT ... TO erp_app`).

Tables (all: `id uuid PK`, `tenant_id uuid NOT NULL`, `plant_id uuid`, `version int`, `created_by/updated_by text`, `created_at/updated_at timestamptz`, `deleted_at timestamptz`):

1. `stock_transfers` — header: transfer_number (unique per tenant), transfer_type, status, from_plant_id, from_store_id, to_plant_id, to_store_id, vehicle_number, eway_bill_number, eway_bill_valid_until, distance_km, assessable_value, tax_breakdown jsonb, logistics jsonb, audit_trail jsonb, notes.
2. `stock_transfer_lines` — line items: transfer_id FK, item_code, item_name, uom, quantity, batch_lot, requisition_ref_number, source_type, unit_cost_inr.
3. `returnable_dcs` — dc_number, transfer_id, customer/party, issued_qty, returned_qty, pending_return_qty, aging_status, converted_to_tax_invoice bool, tax_invoice_number, item_code, item_name.
4. `asset_mold_registry` — asset_code, asset_name, asset_type (MOLD/ASSET), status, current_plant_id, current_store_id, cavity_count, tonnage, last_transfer_date, passport jsonb.
5. `transfer_shortage_notifications` — transfer_number, date_reported, item_code, item_name, dispatched_qty, received_qty, short_qty, source_plant, dest_plant, reason, status, decision_notes.
6. `maintenance_work_orders` — mwo_number, asset_code, asset_name, issue_description, priority, status, raised_by, target_date.
7. `production_cmrs` — cmr_number, schedule_date, machine_id, machine_bay, finished_good_sku, finished_good_name, planned_qty, uom, status, mixing_reference_number, mixing_materials jsonb, secondary_bom_items jsonb.
8. `assembly_requisitions` — req_number, schedule_date, assembly_line, status, required_parts jsonb.
9. `deflash_requisitions` — req_number, schedule_date, machine_id, status, items jsonb.
10. `production_store_returns` — return_number, mix_reference, return_date, reason, returned_items jsonb, status.

Add RLS + tenant isolation policy + `GRANT SELECT, INSERT, UPDATE, DELETE ON <table> TO erp_app` for each.

## Phase 2 — Drizzle Schema
Add the 10 `pgTable` definitions to [`middleware/src/schema/business.ts`](middleware/src/schema/business.ts:309) (jsonb columns typed `jsonb('...').$type<any[]>().default([])`), and export from [`middleware/src/schema/index.ts`](middleware/src/schema/index.ts:1).

## Phase 3 — Zod Schemas
Add `normalize*Input` + `insert*Schema` + `*CreateSchema`/`*UpdateSchema` aliases in [`middleware/src/schema/zod.ts`](middleware/src/schema/zod.ts:1600) following the existing preprocess pattern (snake_case passthrough, coerce numbers, default arrays).

## Phase 4 — Middleware Routes
Extend [`warehouse/routes.ts`](middleware/src/modules/warehouse/routes.ts:10) with `registerResourceRoutes` blocks for each new table:
- `/stock-transfers` (+ `/stock_transfers` alias), `/stock-transfer-lines`, `/returnable-dcs`, `/asset-mold-registry`, `/transfer-shortage-notifications`, `/maintenance-work-orders`, `/production-cmrs`, `/assembly-requisitions`, `/deflash-requisitions`, `/production-store-returns`.
- Keep the existing atomic `POST /stock/transfers` for ledger posting; add a `POST /stock-transfers/:id/dispatch` and `POST /stock-transfers/:id/receipt` that update status + post to `stock_movement_ledger` in one transaction.
- Reuse live masters: add `GET /plants` (if not present), `GET /warehouses` (exists), `GET /items` (exists), `GET /machines` (exists), `GET /bill-of-materials` (exists).

## Phase 5 — Frontend API Layer
Create [`frontend/src/modules/warehouse/api/useStockTransferApi.ts`](frontend/src/modules/warehouse/api/useStockTransferApi.ts) with React Query hooks mirroring [`useWarehouse.ts`](frontend/src/modules/warehouse/api/useWarehouse.ts:517):
- Queries: `useStockTransfers`, `useReturnableDcs`, `useAssetMoldRegistry`, `useShortageNotifications`, `useMaintenanceWorkOrders`, `useProductionCmrs`, `useAssemblyRequisitions`, `useDeflashRequisitions`, `useProductionReturns`, `usePlants`, `useStores`, `useItemsCatalog`, `useMachinesCatalog`.
- Mutations: `useSaveStockTransfer`, `useDispatchTransfer`, `usePostReceipt`, `useReceiveReturn`, `useConvertToInvoice`, `useCreateShortageNotification`, `useCreateMaintenanceWorkOrder`, `useTransferCmr`, `useCreateReturn`.
- Add keys to [`queryKeys.ts`](frontend/src/shared/queryKeys.ts:119) under `warehouse`.

## Phase 6 — Rewire Components (remove static data)
1. [`StockTransferManager.tsx`](frontend/src/modules/warehouse/components/stockTransfer/StockTransferManager.tsx:53): replace `useState(INITIAL_*)` with query hooks; replace hardcoded `shortageNotifications`; wire handlers to mutations; keep optimistic UI via `queryClient.setQueryData`.
2. [`IntraPlantRequisitionsView.tsx`](frontend/src/modules/warehouse/components/stockTransfer/IntraPlantRequisitionsView.tsx:57): replace 4 `useState(INITIAL_*)` with query hooks + mutations.
3. [`CreateTransferWizard.tsx`](frontend/src/modules/warehouse/components/stockTransfer/CreateTransferWizard.tsx:50): replace `MASTER_PLANTS`/`MASTER_STORES`/`MASTER_ITEMS_CATALOG`/`MASTER_MOLDS_CATALOG`/`INITIAL_PRODUCTION_CMRS`/`INITIAL_ASSEMBLY_REQUISITIONS`/`INITIAL_DEFLASH_REQUISITIONS` with live hooks; keep `INITIAL_BOMS` swap to live BOM query.
4. [`AssetMoldTransferScreen.tsx`](frontend/src/modules/warehouse/components/stockTransfer/AssetMoldTransferScreen.tsx:25): replace `MASTER_MOLDS_CATALOG` with `useAssetMoldRegistry`.
5. Delete [`stockTransferData.ts`](frontend/src/data/stockTransferData.ts:1) once zero imports remain (verify with search).

## Phase 7 — Verification
- `npx tsc --noEmit` in `frontend/` and `middleware/`.
- Run migration via dbmate; confirm tables + RLS.
- `podman restart sp-plastech-dev-web-1` (stale Vite module graph) then hard-refresh.
- Smoke each tab: DASHBOARD, REQUISITIONS, CREATE, RECEIPT, RETURNABLE, ASSETS, TAX_COMPLIANCE — confirm data loads from API and mutations persist.

---

## Risks / Notes
- **Masters already exist** (plants, warehouses, items, machines, BOM) — reuse, do not recreate.
- **RLS**: every new table needs the tenant policy or queries return empty.
- **Vite staleness**: after edits, restart the web container (proven necessary earlier).
- **jsonb payloads** (mixing_materials, required_parts, audit_trail) keep the existing frontend interfaces intact — no type churn.
- **Idempotency**: `registerResourceRoutes` already wraps POST with `withIdempotency`.
