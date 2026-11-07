# Item Master — Approval Workflow, Plant Mapping, Race Fix, Filters & Import

## Objective
Deliver an enterprise-grade Item Master with a real approval workflow, plant assignment, a
race-free boot, correct counts, fast (no N+1) queries, and a user-friendly filter — plus import
of `data/import/Items-master.xls` (1719 rows).

## Confirmed Decisions
- Approval workflow is the **primary objective**. Reuse an existing `approval_workflows` row for
  `entityType='Item'` if present; otherwise refactor/seed a default single-step admin workflow.
- **Gating rule:** an item is released to any other required screen (BOM, procurement, warehouse,
  sales, etc.) **only after it is approved and the approval is confirmed**. Unapproved items stay
  in Item Master only.
- Plant: assign any one available plant now; the user can change it later via the **Quick Modify**
  button. In live, the dropdown is scoped to the user's mapped plants (default = admin-assigned
  primary plant).
- Remove on-hand / available columns **everywhere** (grid + detail).
- Grid row click and **all buttons/tabs** must fetch data from the DB via API call.
- Use session/cache to make the user view faster (enterprise pattern).

---

## Root-Cause Findings
- **Race condition:** [`useAppNavigation()`](frontend/src/hooks/useAppNavigation.ts:11) seeds
  `currentView` from 3 competing sources (URL path, `history.state.view`, `sessionStorage`), then a
  mount-only effect at [`useAppNavigation.ts:63`](frontend/src/hooks/useAppNavigation.ts:63) rewrites
  the URL. [`App.tsx:48`](frontend/src/App.tsx:48) paints blank → Login → AppLayout, and
  [`ViewRouter`](frontend/src/routes/ViewRouter.tsx:159) keys `<ErrorBoundary key={currentView}>` on a
  transient view, so a mid-boot view change mounts a second lazy subtree before the first unmounts.
- **Count bug:** [`usePaginatedItems`](frontend/src/modules/masterdata/api/useMasterData.ts:182) reads
  `res.meta` but the BFF returns `meta` inside the envelope ([`bff/index.ts:92`](middleware/src/bff/index.ts:92)),
  so `total` falls back to `items.length`. `useItemCatalogStats` also calls `/items/summary` separately,
  creating two writers to the same cache key.
- **Perf:** [`findLeanPaginated`](middleware/src/modules/masterdata/items.repository.ts:346) is single-query,
  but search uses 4× leading-wildcard `ilike` (seq scan), `getSummary` is a second full scan, and the BFF
  runs list+summary+lookups as 3 round-trips. `ItemMasterGridRow` calls `getItemStockData` per row (O(n²)).

---

## Task-01 — Approval Workflow + Plant + Remove On-Hand/Available

### 1A. Remove on-hand / available everywhere
- [`ItemMasterGridRow.tsx`](frontend/src/modules/masterdata/components/ItemMasterGridRow.tsx:181): remove the
  two `<td>` cells, the `getItemStockData` import/call, and `stock`/`allocated` memo comparisons.
- [`MasterDataViews.tsx`](frontend/src/modules/masterdata/screens/MasterDataViews.tsx:1402): remove the two
  `<th>` headers, fix `colSpan={10}` → `colSpan={8}`, drop the `avail` sort alias at
  [`setItemSorting`](frontend/src/modules/masterdata/screens/MasterDataViews.tsx:310).
- [`normalizeItemMaster`](frontend/src/modules/masterdata/screens/MasterDataViews.tsx:148): drop `stock`/`avail`.
- [`ItemDetailView.tsx`](frontend/src/modules/masterdata/screens/ItemDetailView.tsx:28): remove on-hand/available
  tiles and the `getItemStockData` import.
- Backend: keep `items.stock` (used by `lowStock` KPI) but stop projecting it in `ITEM_BFF_LIST_COLUMNS`.

### 1B. Plant assignment
- Import: assign any one available active plant per row (deterministic by row index for reproducibility).
- Wizard: default plant = user's primary plant (`me.activePlantId` / `userProfiles.primaryPlantId`), replacing
  the hardcoded default at [`CreateItemWizardModal.tsx:90`](frontend/src/modules/masterdata/components/CreateItemWizardModal.tsx:90).
- Dropdown scoped to `me.plants` (already joined via `plant_user` at
  [`identity/routes.ts:64`](middleware/src/modules/identity/routes.ts:64)); 1 plant → locked; super-admin → all.
- Quick Modify: allow changing plant (persist via PATCH `/items/:id`).
- Admin user-create/update ([`identity/routes.ts:570`](middleware/src/modules/identity/routes.ts:570)) persists
  `primaryPlantId` + `plant_user` rows.

### 1C. Enterprise approval workflow (primary objective)
- Reuse existing `approval_workflows` (`entityType='Item'`) if present; else seed a default single-step
  admin workflow in [`firstRunSetup.ts`](middleware/src/db/firstRunSetup.ts:10).
- Wizard submit ([`CreateItemWizardModal.tsx:1294`](frontend/src/modules/masterdata/components/CreateItemWizardModal.tsx:1294))
  creates a real `approval_requests` row via [`POST /approval-requests`](middleware/src/modules/approvals/routes.ts:123)
  and sets `items.approval='pending'`.
- [`POST /approval-requests/:id/decide`](middleware/src/modules/approvals/routes.ts:163) must, in the **same
  transaction**, update `items.approval` + `items.status` (approved → active; rejected → inactive). SoD already
  enforced at [`approvals/routes.ts:187`](middleware/src/modules/approvals/routes.ts:187).
- **Release gating:** downstream screens (BOM, procurement, warehouse, sales) must only surface items where
  `approval='approved'`. Enforce server-side in each list query (default filter), not client-side.

---

## Task-2 — Race Condition + Design Alignment + Count

### 2A. Boot race (single source of truth)
- [`useAppNavigation`](frontend/src/hooks/useAppNavigation.ts:11): URL is the only source; remove the
  `sessionStorage['sp_active_view']` fallback; keep `history.state` as a transient hint only.
- Remove the mount-only `replaceState` effect ([`useAppNavigation.ts:63`](frontend/src/hooks/useAppNavigation.ts:63)).
- [`App.tsx`](frontend/src/App.tsx:48): render a stable skeleton until `meQuery` settles **and** the first
  `currentView` resolves; never mount `AppLayout`/`ViewRouter` twice.
- [`ViewRouter`](frontend/src/routes/ViewRouter.tsx:159): key the boundary on a resolved view, not a transient one.

### 2B. Count correctness
- [`usePaginatedItems`](frontend/src/modules/masterdata/api/useMasterData.ts:182): read `res.data.meta.total`.
- Single KPI source: BFF hydrates `['masterData','itemCatalogStats']`; drop the separate `/items/summary` call
  in [`useItemCatalogStats`](frontend/src/modules/masterdata/api/useMasterData.ts:76) (or read the same cache key).
- Verify chip counts equal `meta.total` for the active filter.

### 2C. Design alignment
- Re-align header/body widths after removing 2 columns; fix `colSpan`; verify KPI chip row wraps; consistent padding.

---

## Task-3 — User-Friendly Filter + Fast Queries

### 3A. Filter UX
- Filter panel: Item Type, Category, Plant, Status, Approval, has-BOM toggle, clear-all.
- Persist active filters in the URL query string (single source of truth) so refresh restores them.
- Keep 300ms debounced search; show result count.

### 3B. Query performance (best Big-O, no N+1)
- Add `pg_trgm` GIN index on `code,name,description` → index scan for search (migration).
- Composite indexes: `(tenant_id, deleted_at, approval)`, `(tenant_id, deleted_at, entity_type)`,
  `(tenant_id, deleted_at, plant_id)`, `(tenant_id, deleted_at, created_at DESC, id DESC)`.
- Fold `getSummary` into the list query via `count(*) FILTER (...)` window aggregates → BFF does 1 query.
- Confirm no per-row queries in the list path; remove the per-row `getItemStockData` O(n²) scan (done in 1A).
- Verify with `EXPLAIN` (index usage, no seq scan on search).

---

## Import — Items-master.xls (1719 rows)
- Map `Item Class` → `category`/`entityType`, `Item` → `code`, `Description` → `name`, `UOM` → `unit`.
- Assign any one available plant; set `approval='approved'`, `status='active'`.
- Idempotent upsert by `(tenant_id, code)`; chunked batch inserts (no N+1).

---

## Execution Order
1. Backend: migration (indexes + pg_trgm) → repository (fold summary, search) → BFF (single query, meta) →
   approvals wiring + release gating → importer.
2. Frontend: remove on-hand/available → plant scoping → approval submit → boot race fix → count fix →
   filter panel → design alignment.
3. Import the .xls.
4. Typecheck + gates (`check-no-select-star`, `check-sql`, `check-imports`) + `EXPLAIN` verification.

```mermaid
flowchart TD
  A[Refresh] --> B{me settled AND view resolved}
  B -- no --> C[Stable skeleton]
  B -- yes --> D[Mount AppLayout once]
  D --> E[ViewRouter single subtree]
  E --> F[MasterDataViews]
  F --> G[BFF items-workspace single query]
  G --> H[rows + kpis + meta.total]
  H --> I{approval approved}
  I -- yes --> J[Release to BOM procurement warehouse sales]
  I -- no --> K[Item Master only]
```
