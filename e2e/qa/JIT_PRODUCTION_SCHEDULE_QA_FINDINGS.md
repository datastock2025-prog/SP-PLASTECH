# QA Findings — Production Schedule & Feasibility Engine (JIT Board)

**Screen:** `jitBoard` — "Production Schedule & Feasibility Engine"
**Spec:** [`e2e/qa/jit-production-schedule-e2e-qa.spec.ts`](./jit-production-schedule-e2e-qa.spec.ts)
**Config:** [`playwright.qa.config.ts`](../../playwright.qa.config.ts) (drives the already-running dev app: frontend `:3000`, middleware `:4000`)
**Mode:** Live data, admin session (`Plas!Tech#Boot91`), real PostgreSQL via the middleware API.

---

## 1. Executive Summary

| # | Task | Result |
|---|------|--------|
| 1 | Screen loads, both tabs render, composer present | ✅ PASS |
| 2 | Input validation — ADD gated until Item + Machine + runtime valid | ✅ PASS |
| 3 | Calculation correctness — `PCS = (Hours × 3600 / CycleTime) × Cavities × Efficiency` | ✅ PASS |
| 4 | Create a LIVE production schedule and verify it persists to PostgreSQL | ❌ **FAIL — CRITICAL DEFECT** |
| 5 | Release to Shop Floor — button works and released WOs persisted | ❌ **FAIL — blocked by the same defect** |
| 6 | Store Feasibility tab + Verify Stock Feasibility + Actions menu | ✅ PASS |

**Headline:** The core "create a Production Schedule" flow is **broken**. The **ADD TO PRODUCTION SCHEDULE** button is correctly enabled with fully-valid inputs, and its entire handler chain executes, but the new job is **never committed to planner state** — so the schedule grid never renders it, and the downstream **Confirm** and **Release to Shop Floor** flows cannot be exercised end-to-end.

---

## 2. CRITICAL DEFECT — "ADD TO PRODUCTION SCHEDULE" silently discards the new job

### 2.1 Symptom
With a fully-valid composer (machine + item + cavities + cycle time + hours all populated, ADD button enabled), clicking **ADD TO PRODUCTION SCHEDULE**:
- does **not** add a row to the schedule grid,
- does **not** write to `sessionStorage['sp_jit_production_jobs']`,
- shows **no toast**,
- logs **no console error**.

The composer then resets to its empty state, giving the operator the impression the action "worked" while nothing was scheduled.

### 2.2 Evidence (live run, Task 4)
Pre-click composer state — every input valid, button enabled:
```
pre-click composer state: {"machine":"MCH-E2E-IMM-MW9657HC",
  "item":"E2E-FG-MW93RRVQ — E2E BOM Parent Housing MW93RRVQ",
  "numbers":["4","10","8","10944"],"addDisabled":false}
ADD button disabled attr = null
ADD button count = 1
```
The full handler chain **does** execute (proven with temporary `[JIT-DEBUG]` source instrumentation, since reverted):
```
[JIT-DEBUG] handleSubmitAdd fired, canSubmit= true item= E2E-FG-MW93RRVQ machine= MCH-E2E-IMM-MW9657HC pcs= 10944
[JIT-DEBUG] handleAddJobFromComposer fired for job-1794223741796 2026-11-10
[JIT-DEBUG] onAddJob called with job-1794223741796 2026-11-10
```
Yet the persistence effect **never** writes a length-1 array (instrumented `sessionStorage.setItem`):
```
t+0ms   sessionStorage len=0 writes=[0,0]
t+100ms sessionStorage len=0 writes=[0,0]
t+400ms sessionStorage len=0 writes=[0,0]
t+800ms sessionStorage len=0 writes=[0,0]
console errors after ADD: []
toast after ADD: []
```
A direct DOM `click()` fallback produced the same result (`After DOM click, sessionStorage length=0`), ruling out a hit-testing/overlay problem.

### 2.3 Root cause
The `setJobs` state update in [`handleAddJobFromComposer()`](../../frontend/src/modules/manufacturing/components/JitSchedulingPlanner.tsx:218) is **discarded because the `JitSchedulingPlanner` component remounts immediately after the update**. The remount re-initialises `jobs` from the (still-empty) `sessionStorage`, so the freshly-added job is lost before the persistence effect can run.

The remount is triggered by the `showToast` call that follows `setJobs`:
- [`handleAddJobFromComposer()`](../../frontend/src/modules/manufacturing/components/JitSchedulingPlanner.tsx:218) calls `setJobs(...)` then `showToast(...)`.
- `showToast` originates from [`UIContext.tsx`](../../frontend/src/shared/context/UIContext.tsx:40) (`setToastMsg(msg); setTimeout(() => setToastMsg(null), 3500)`), which re-renders the `UIProvider` subtree.
- The planner is mounted through a `React.lazy` boundary ([`ManufacturingViews.tsx:37`](../../frontend/src/modules/manufacturing/screens/ManufacturingViews.tsx:37)) inside a `Suspense` + `ErrorBoundary key={currentView}` ([`ViewRouter.tsx:202`](../../frontend/src/routes/ViewRouter.tsx:202)). The provider re-render cascade causes the lazy subtree to re-suspend/remount, discarding the pending `setJobs` update.

**Net effect:** the state update and the toast are racing; the toast wins and the state is thrown away.

### 2.4 Impact
- **Blocks the primary user journey**: an operator cannot create a Production Schedule at all.
- **Blocks Confirm Schedule** and **Release to Shop Floor** (both operate on `jobs`), so no work orders can be generated from the JIT board.
- **Silent failure**: no error, no toast, no console output — the worst possible failure mode for a shop-floor operator.

### 2.5 Recommended fix (smallest change that fully solves it)
Decouple the state commit from the toast so the remount cannot discard it. Options, in order of preference:

1. **Persist first, then toast.** In [`handleAddJobFromComposer()`](../../frontend/src/modules/manufacturing/components/JitSchedulingPlanner.tsx:218), write the new job to `sessionStorage` synchronously *before* calling `showToast`, and make the `jobs` initialiser read that storage. This makes the add idempotent across a remount.
2. **Stabilise the mount.** Remove the remount trigger — e.g. hoist `showToast` out of the provider re-render path (memoise the toast context value so `setToastMsg` does not re-render consumers), or move the `ErrorBoundary key={currentView}` so it does not wrap the lazy planner.
3. **Lift `jobs` state** above the remount boundary (into `ManufacturingViews` or a store) so a remount of the planner cannot reset it.

Option 1 is the smallest, lowest-risk change and directly addresses the observed data loss.

---

## 3. SECONDARY DEFECT — Release to Shop Floor does not persist work orders

Independently of the ADD defect, the release path is not wired to persistence:

- [`ViewRouter.tsx`](../../frontend/src/routes/ViewRouter.tsx:296) passes `onCreateWO={() => {}}` (a **no-op**) into `ManufacturingViews`.
- Consequently the release handlers in [`JitSchedulingPlanner.tsx`](../../frontend/src/modules/manufacturing/components/JitSchedulingPlanner.tsx:405) (`handleReleaseDateJobs`, `handleReleaseScheduleToShopfloor`) have no persistence sink — released work orders are never written to the database.

**Impact:** even once the ADD defect is fixed, "Release to Shop Floor" will appear to succeed (UI navigation/toast) while producing **zero** persisted work orders. This must be fixed for the release flow to be trustworthy.

**Recommended fix:** wire `onCreateWO` to the real work-order mutation ([`useSaveWorkOrder()`](../../frontend/src/modules/manufacturing/api/useManufacturing.ts:75)) and have the release handlers call it per generated WO, then invalidate the `work-orders` query.

---

## 4. Verified-correct behaviour (passing tasks)

### Task 1 — Screen & structure ✅
- Title "Production Schedule & Feasibility Engine" renders.
- Tab 1 "Injection Machine Daily Schedule" and Tab 2 "Store Availability & Shortage Analysis" both present.
- Common Machine Job Configurator (composer) present; documented formula caption present; aggregate KPI strip rendered.

### Task 2 — Input validation ✅
- ADD buttons **disabled** with an empty composer (validation gate holds).
- Machine selected but item missing → ADD **still disabled**.
- Item selected → auto-fills Cavities=4, CycleTime=12.1s, Hours=16 (BOM/mold/machine auto-match works).
- ADD **enabled** only once Item + Machine + runtime are all valid.

### Task 3 — Calculation correctness ✅
- `Hours=8, Cav=4, CT=10s → 10944 PCS` — UI matches the formula exactly.
- `Total Qty=5000 → 3.65h` — exact.
- Hours clamp: entering `99` clamps to `24h` (max 24) — correct.

### Task 6 — Store Feasibility & Actions ✅
- "Verify Stock Feasibility" button clickable.
- Store Feasibility tab renders ("Connected Multi-Store Inventory & Material Feasibility Hub").
- KPI cards ("100% Sufficient Materials", "Critical Material Shortages") render.
- "Add Custom Store" control present.
- "Actions & Export" menu exposes Excel / CSV / Print Traveler Sheet.

---

## 5. API call analysis — redundancy & performance

Browser-observed ledger for a single `jitBoard` visit (Task 6, cleanest sample):

| Call | Count | Notes |
|------|-------|-------|
| `GET /api/v1/machines` | 1 | needed (composer machine list) |
| `GET /api/v1/bill-of-materials` | 1 | needed (BOM auto-match) |
| `GET /api/v1/bff/manufacturing/shopfloor-workspace` | 1 | needed (work orders) |
| `GET /api/v1/bff/masterdata/items-workspace` | 1 | needed (item autocomplete) |
| `GET /api/v1/approval-requests` | **2** | ⚠ duplicated |
| `GET /api/v1/dashboard/kpis` | **2** | ⚠ duplicated |
| `GET /api/v1/bootstrap` | 1×401 + 1×200 | expected (pre-auth probe then authed) |
| `GET /api/v1/me` | 1×401 | expected (pre-auth probe) |

### Findings
1. **`GET /api/v1/approval-requests` fires twice per view mount.** Likely two independent consumers (e.g. a badge/count widget and a list) each issuing their own query with different keys, or a missing `staleTime` causing a refetch on mount. **Fix:** share one TanStack Query key, or raise `staleTime` so the second mount reuses the cache.
2. **`GET /api/v1/dashboard/kpis` fires twice per view mount.** Same pattern — a global KPI strip and a screen-level consumer. **Fix:** single shared query key + `staleTime`.
3. **Repeated module-chunk fetches** (`@fs/.../useIdentity.ts`, `ability.ts`, `mapMe.ts`, etc. — 2× each) are Vite dev-server module loads, **not** production API calls; they disappear in a production build and are not a real concern.
4. **No redundant calls inside the JIT board itself** — `machines`, `bill-of-materials`, `shopfloor-workspace`, and `items-workspace` each fire exactly once, which is correct.

**Net:** the JIT board's own data fetching is lean. The only genuine redundancy is the **doubled `approval-requests` and `dashboard/kpis`** calls, which are app-shell-level and should be de-duplicated via shared query keys / `staleTime`.

---

## 6. Reproduction

```bash
# Full suite — all six tasks run sequentially (workers: 1, fullyParallel: false).
# The spec is NOT `mode: 'serial'`, so a failure in one task no longer aborts the
# rest; every task reports its own result.
npx playwright test --config=playwright.qa.config.ts e2e/qa/jit-production-schedule-e2e-qa.spec.ts --reporter=list

# Task 5 in isolation (surfaces the same defect via its defect-aware gate)
npx playwright test --config=playwright.qa.config.ts e2e/qa/jit-production-schedule-e2e-qa.spec.ts --grep "Task 5" --reporter=list

# Task 6 in isolation (passes — independent of the ADD flow)
npx playwright test --config=playwright.qa.config.ts e2e/qa/jit-production-schedule-e2e-qa.spec.ts --grep "Task 6" --reporter=list
```

---

## 7. Prioritised action list

| Priority | Item | File |
|----------|------|------|
| **P0** | Fix ADD discarding the new job (persist-before-toast or stabilise mount) | [`JitSchedulingPlanner.tsx:218`](../../frontend/src/modules/manufacturing/components/JitSchedulingPlanner.tsx:218) |
| **P0** | Wire `onCreateWO` to the real work-order mutation so release persists | [`ViewRouter.tsx:296`](../../frontend/src/routes/ViewRouter.tsx:296) |
| **P1** | De-duplicate `approval-requests` and `dashboard/kpis` (shared query key / `staleTime`) | app-shell query hooks |
| **P2** | Add a regression test asserting a job lands in `sessionStorage` after ADD | [`jit-production-schedule-e2e-qa.spec.ts`](./jit-production-schedule-e2e-qa.spec.ts) (Task 4 gate already does this) |
