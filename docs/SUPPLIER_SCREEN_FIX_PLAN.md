# Supplier Master Directory — Debug & Fix Implementation Plan

**Status:** Awaiting user confirmation (no code changes made yet)
**Scope:** 3 defects on the Supplier Master Directory screen
**Techniques applied:** Ponytail (smallest complete change), Headroom (lean context), Graphify (map before mutation)

---

## 1. Executive Summary

| # | Defect | Severity | Root Cause (one line) |
|---|--------|----------|-----------------------|
| 1 | `Cannot read properties of undefined (reading 'taxId')` crash | **Critical** | Backend returns `banking_tax` (snake_case); frontend reads `bankingTax` (camelCase) → `undefined.taxId` |
| 2 | Two screens load simultaneously in browser | **High** | `useGridUrlSync` writes `?supp_*` to the URL while `App.tsx` cold-boot effect strips the query string and re-derives `currentView` from `history.state` — a write/read race |
| 3 | Slow grid data fetching | **Medium** | Supplier grid fetches the full 100-row catalog client-side, then filters/paginates in memory; no server-side pagination, no `keepPreviousData`, no memoized row identity |

All three are **frontend-first** fixes. Only Defect 3 may optionally touch the backend query path.

---

## 2. Evidence & Data Flow (Graphify)

### 2.1 Supplier data pipeline

```
DB table suppliers (banking_tax jsonb)
  → middleware/src/modules/procurement/routes.ts:22  registerResourceRoutes('/suppliers', { columns: [... 'banking_tax' ...] })
  → middleware/src/core/query.ts:70  snakeSelect()  → rows keep snake_case wire contract
  → GET /suppliers  → { data: [{ banking_tax: {...}, payment_terms, ... }], meta }
  → frontend/src/services/procurement/supplierService.ts:43  getSuppliers()  (no camelCase mapping)
  → frontend/apps/web/src/modules/procurement/api/useProcurement.ts:96  useSuppliers()
  → ProcurementViews.tsx:138  useState(suppliers)
  → SupplierMasterListView.tsx:139  sup.bankingTax?.taxId   ← undefined
```

**Key finding:** [`middleware/src/core/query.ts`](middleware/src/core/query.ts:6) explicitly documents *"API field names stay snake_case (the wire contract)"*. The supplier route config at [`middleware/src/modules/procurement/routes.ts`](middleware/src/modules/procurement/routes.ts:22) has **no `mapRow`**, so raw snake_case rows reach the client. The frontend type [`SupplierMaster`](frontend/src/types/procurement.ts:167) declares `bankingTax` as **required**, so TypeScript never flags the mismatch.

### 2.2 Navigation / URL race (Defect 2)

Two independent writers touch the browser URL:

1. [`useGridUrlSync`](frontend/src/shared/hooks/useGridUrlSync.ts:77) — writes `?supp_page=…&supp_search=…` via `history.replaceState` on every grid state change.
2. [`App.tsx`](frontend/src/App.tsx:388) cold-boot effect — calls `history.replaceState({ view, params }, '', origin)`, **discarding the entire query string**, and [`resolveViewFromLocation`](frontend/src/App.tsx:327) re-derives the view from `?view=` / pathname.

Because `App.tsx` normalizes the URL to bare `origin` (no query), and the grid hook re-adds `?supp_*`, the two effects fight. On a deep-link or fast navigation, `currentView` can be set from a stale `history.state` while the grid hook simultaneously rewrites the URL — producing the "two screens load at once" symptom (the previous view renders briefly, then the new one, or both mount during the transition).

### 2.3 Grid fetch performance (Defect 3)

- [`supplierService.getSuppliers()`](frontend/src/services/procurement/supplierService.ts:43) requests `limit: 100` and returns the **entire** catalog.
- [`SupplierMasterListView`](frontend/apps/web/src/modules/procurement/components/SupplierMasterListView.tsx:91) filters + slices **in memory** (`filteredSuppliers`, `paginatedSuppliers`).
- [`useSuppliers()`](frontend/apps/web/src/modules/procurement/api/useProcurement.ts:96) has `staleTime: 60s` but **no `keepPreviousData`**, so every refetch blanks the grid.
- No `placeholderData`/`keepPreviousData` → visible flicker; full-catalog transfer → slow first paint as data grows.

---

## 3. Fix Plan

### Fix 1 — Supplier crash (`taxId` on undefined)  ·  Critical

**Smallest complete change (Ponytail):** normalize the row shape once at the service boundary, and defensively guard the two render sites.

**Primary fix — normalize at the source** in [`supplierService.getSuppliers()`](frontend/src/services/procurement/supplierService.ts:43):

- Add a small `normalizeSupplier(row)` that maps the snake_case wire fields the UI consumes to camelCase:
  - `banking_tax` → `bankingTax`
  - `payment_terms` → `paymentTerms`
  - `created_at` → `createdDate` (if consumed)
  - default `bankingTax` to `{}` and `contacts`/`addresses`/`itemsSupplied`/`priceLists`/`documents` to `[]` when absent.
- Apply it in the `rows.filter(...).map(normalizeSupplier)` step so **every** consumer (list, detail, scorecard) gets a consistent shape.

**Defensive guard (belt-and-braces)** at the two crash sites:
- [`SupplierMasterListView.tsx:139`](frontend/apps/web/src/modules/procurement/components/SupplierMasterListView.tsx:139) — already uses `sup.bankingTax?.taxId` (safe).
- [`SupplierDetailView.tsx:188`](frontend/src/components/procurement/SupplierDetailView.tsx:188) and [`:466`](frontend/src/components/procurement/SupplierDetailView.tsx:466) — use `supplier.bankingTax.taxId` (unsafe) → change to `supplier.bankingTax?.taxId`.
- Mirror the same guard in [`frontend/apps/web/src/modules/procurement/components/SupplierDetailView.tsx`](frontend/apps/web/src/modules/procurement/components/SupplierDetailView.tsx:188).

**Type correction:** make `bankingTax` optional (`bankingTax?: SupplierBankTax`) in [`SupplierMaster`](frontend/src/types/procurement.ts:205) so the compiler enforces the guard everywhere. This is the root-cause fix that prevents recurrence.

**Test:** add a unit assertion that `normalizeSupplier({ banking_tax: undefined })` yields `bankingTax: {}` and that the list renders without throwing.

---

### Fix 2 — Two screens loading simultaneously (navigation race)  ·  High

**Root cause:** `App.tsx` owns navigation via `history.state` + `popstate`, but `useGridUrlSync` independently mutates `window.location.search`. The cold-boot effect at [`App.tsx:388`](frontend/src/App.tsx:388) wipes the query string, racing the grid hook.

**Smallest complete change:** make the two writers agree on one URL contract.

- **Option A (preferred, smallest):** In [`useGridUrlSync`](frontend/src/shared/hooks/useGridUrlSync.ts:77), stop writing to `window.location.search` and instead keep grid state in React state only (or in `history.state` under a namespaced key). This removes the second URL writer entirely. Grid state is ephemeral UI state; it does not need to be in the address bar.
  - Trade-off: loses bookmarkable grid URLs. If that feature is required, use Option B.
- **Option B (if bookmarkable grid URLs are required):** Change the `App.tsx` cold-boot effect to **preserve** existing query params instead of replacing with bare `origin`, and have `resolveViewFromLocation` ignore `supp_*` keys. Ensure `handleNavigate` ([`App.tsx:769`](frontend/src/App.tsx:769)) merges rather than overwrites the query string.

**Recommended:** Option A — it is the smallest change, removes the race at its source, and matches the codebase's existing "navigation SSOT = `history.state`" design ([`App.tsx:345`](frontend/src/App.tsx:345)).

**Guard against double-mount:** the `ErrorBoundary key={currentView}` at [`App.tsx:1517`](frontend/src/App.tsx:1517) already remounts per view; confirm no two view branches can be truthy at once (the `switch`/`&&` chain is exclusive, so the race is purely the URL writer, not the render tree).

**Test:** Playwright spec — navigate to Supplier Directory, assert exactly one `<h1>Supplier Master Directory</h1>` is present and no stale view heading remains after 500ms.

---

### Fix 3 — Slow grid data fetching  ·  Medium

**Smallest complete change:** stop shipping the whole catalog and stop blanking the grid on refetch.

- **Server-side pagination (preferred):** switch [`useSuppliers()`](frontend/apps/web/src/modules/procurement/api/useProcurement.ts:96) to pass `page`/`limit`/`search`/`sortBy` to `/suppliers` (the backend [`listPage`](middleware/src/core/query.ts:224) already supports `page`, `limit`, `search`, `sortBy`, `includeTotal`, and runs SELECT + COUNT in parallel). Then [`SupplierMasterListView`](frontend/apps/web/src/modules/procurement/components/SupplierMasterListView.tsx:91) consumes `meta.total` instead of filtering in memory.
  - Requires wiring `useGridUrlSync` values into the query key (they already exist in the component).
- **Zero-flicker:** add `placeholderData: keepPreviousData` to `useSuppliers()` so page/search changes keep the previous rows visible.
- **Memoize row identity:** ensure `EntityTable` rows use a stable `getRowId` (supplier `id`) to avoid full re-render on each fetch.
- **Indexes:** confirm `idx_suppliers_name_trgm` / `idx_suppliers_code_trgm` exist (they do — [`20261031000006_grid_search_trgm_indexes.sql`](db/migrations/20261031000006_grid_search_trgm_indexes.sql:18)) so `searchCondition` ILIKE stays fast.

**Ponytail note:** if the catalog is small (< a few hundred rows) and server pagination is out of scope, the minimal fix is just `keepPreviousData` + memoized `getRowId`. Name this as the smaller option and let the user pick.

**Test:** assert `/suppliers?limit=10&page=2` returns 10 rows and correct `meta.total`; measure first-paint improvement.

---

## 4. Execution Order (incremental, verify each phase — Headroom)

1. **Fix 1** — normalize supplier shape + optional type + guards. Verify: screen renders, no `taxId` error.
2. **Fix 2** — remove the second URL writer in `useGridUrlSync`. Verify: single screen mounts, back/forward still works.
3. **Fix 3** — server pagination + `keepPreviousData` + stable row id. Verify: fast first paint, no flicker.
4. **Regression** — run `frontend/tests/characterization/master-data-governance.spec.ts` and the procurement Playwright spec.

---

## 5. Files Touched (blast radius — Graphify)

| File | Change |
|------|--------|
| [`frontend/src/services/procurement/supplierService.ts`](frontend/src/services/procurement/supplierService.ts:43) | Add `normalizeSupplier`, map rows |
| [`frontend/src/types/procurement.ts`](frontend/src/types/procurement.ts:205) | `bankingTax?` optional |
| [`frontend/src/components/procurement/SupplierDetailView.tsx`](frontend/src/components/procurement/SupplierDetailView.tsx:188) | Optional-chain `bankingTax` |
| [`frontend/apps/web/src/modules/procurement/components/SupplierDetailView.tsx`](frontend/apps/web/src/modules/procurement/components/SupplierDetailView.tsx:188) | Optional-chain `bankingTax` |
| [`frontend/src/shared/hooks/useGridUrlSync.ts`](frontend/src/shared/hooks/useGridUrlSync.ts:77) | Remove/namespace URL writer |
| [`frontend/apps/web/src/modules/procurement/api/useProcurement.ts`](frontend/apps/web/src/modules/procurement/api/useProcurement.ts:96) | Server pagination + `keepPreviousData` |
| [`frontend/apps/web/src/modules/procurement/components/SupplierMasterListView.tsx`](frontend/apps/web/src/modules/procurement/components/SupplierMasterListView.tsx:91) | Consume `meta.total`, stable row id |

**Not touched:** backend route config (unless server pagination requires a `mapRow` — it does not; `listPage` already paginates).

---

## 6. Risks & Notes (Ponytail)

- **Risk:** making `bankingTax` optional may surface other unguarded reads across the app — grep `bankingTax.` before finalizing.
- **Risk:** removing the URL writer in `useGridUrlSync` changes behavior for any screen relying on bookmarkable grid URLs — confirm with user (Option A vs B).
- **Skipped:** no new dependency, no abstraction layer, no backend schema change. `normalizeSupplier` is a plain function, not a class.
- **Not checked:** exact runtime payload of `/suppliers` (assumed snake_case per [`query.ts`](middleware/src/core/query.ts:6) contract); confirm with a live response before Fix 1 if possible.
