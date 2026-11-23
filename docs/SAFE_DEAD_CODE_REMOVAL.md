# Safe Dead-Code & Unused-Data Removal

> **Purpose.** A repeatable, low-risk procedure for deleting dead code, unused
> data modules, and orphaned exports from the SP-PLASTECH ERP monorepo — without
> breaking a screen, a route, a test, or a build.
>
> **Companion to** [`plans/MASTER_MIGRATION_PLAN.md`](../plans/MASTER_MIGRATION_PLAN.md)
> §1F Rule #14 (Enterprise Data-Sourcing Rule). Rule #14 says *what* to remove
> (hardcoded business data masquerading as a fallback). This document says *how*
> to remove it safely.

---

## 1. The Iron Rule

**Never delete a symbol until you have proven it has zero live consumers.**

A "consumer" is any of:

| Kind | How it references the symbol |
|------|------------------------------|
| Static import | `import { X } from '...'` |
| Dynamic import | `import('...').then(m => m.X)` |
| Re-export | `export { X } from '...'` / `export * from '...'` |
| String-keyed registry | `VIEW_TO_CHUNK`, `moduleChunks.ts`, route tables |
| Test fixture | `*.test.ts`, `*.spec.ts`, `e2e/**` |
| Config / script | `scripts/**`, `generators/**`, `*.config.ts` |
| Runtime lookup | `require('...')`, `import.meta.glob` |

If you cannot enumerate every consumer, you are not ready to delete.

---

## 2. The 6-Step Removal Procedure

### Step 1 — Locate the candidate

Find the dead code / unused data. Typical candidates:

- A `mock*` / `INITIAL_*` / `DUMMY_*` / `SAMPLE_*` data module.
- A component no longer referenced by any `switch`/route.
- An exported helper with no callers.
- A type only used by a deleted module.

```bash
# Find mock-data modules
grep -rn "export const mock\|export const INITIAL_\|export const DUMMY_\|export const SAMPLE_" frontend/src
```

### Step 2 — Enumerate every consumer (the proof)

Search the **entire** repo, not just the module folder. Include tests, scripts,
and config.

```bash
# Replace <symbol> with the exact export name
grep -rn "<symbol>" frontend/src middleware/src e2e scripts generators
```

Record the result. **Zero hits = safe to delete.** Any hit = wire it first
(see §3) or keep it.

> **Tip.** Search the *module path* too, not only the symbol — a barrel file may
> re-export it:
> ```bash
> grep -rn "financeEnterpriseData" frontend/src middleware/src e2e scripts
> ```

### Step 3 — Replace the consumer with the real source (Rule #14)

If a consumer exists, do **not** delete yet. First replace the mock with the
real API/DB source:

1. Wire the consumer to the real endpoint via a TanStack Query hook.
2. Derive display values from the real row (`row.field || row.camelField || ''`).
3. If the endpoint is missing, **build it** (Drizzle table → dbmate migration
   with RLS + `erp_app` grants → zod schemas → `registerResourceRoutes`).
4. Empty/neutral defaults are the **last** resort, never a hardcoded literal.

### Step 4 — Delete the dead code

Only after Step 2 returns zero hits:

```bash
# Single file
del "frontend\src\data\financeEnterpriseData.ts"

# Or via git (preferred — keeps history)
git rm frontend/src/data/financeEnterpriseData.ts
```

Delete the **whole** module, not just the exports. A half-deleted module is
worse than a live one.

### Step 5 — Verify the build (the gate)

Run the typecheck for **both** workspaces. A dead-code deletion that leaves a
dangling import fails here.

```bash
cd frontend && npx tsc --noEmit
cd middleware && npx tsc --noEmit
```

Then run the module's tests:

```bash
cd frontend && npx vitest run
npx playwright test --config=playwright.qa.config.ts
```

**Gate:** both typechecks exit `0`, and no test that previously passed now fails.

### Step 6 — Record the removal

Append an entry to the module's result record in the migration plan
(`§7x` evidence block) and to [`docs/HISTORY.md`](HISTORY.md):

```
- Removed: frontend/src/data/financeEnterpriseData.ts (1078 lines, 10 exports)
- Reason:  Rule #14 — hardcoded business data masquerading as a fallback
- Replaced by: useArInvoices() / useApInvoices() (real /ar-invoices, /ap-invoices)
- Verified: frontend tsc exit 0; middleware tsc exit 0; nav-perf green
```

---

## 3. When a Consumer Exists — Wire, Don't Delete

The most common mistake is deleting a mock that a screen still imports, then
"fixing" the screen by passing an empty array. That is **not** the enterprise
approach — it silently blanks the screen.

**Anti-pattern (do not do this):**

```tsx
// ❌ Screen now renders nothing; the data source is gone.
const [assets, setAssets] = useState<FixedAsset[]>(initialAssets ?? []);
```

**Enterprise pattern (do this):**

```tsx
// ✅ Real API is the single source of truth.
const { data: apiInvoices = [] } = useArInvoices();
const [invoices, setInvoices] = useState<EnterpriseCustomerInvoice[]>([]);
React.useEffect(() => {
  if (apiInvoices.length > 0) setInvoices(apiInvoices as EnterpriseCustomerInvoice[]);
}, [apiInvoices]);
```

If the endpoint does not exist, **build the vertical slice** before deleting the
mock. See §4.

---

## 4. Building a Missing Vertical Slice (so you can delete the mock)

When a screen is 100% mock-driven and no endpoint exists, build the slice:

1. **Drizzle table** — add to `middleware/src/schema/business.ts` with the
   standard columns (`id`, `tenantId`, `plantId`, `version`, `createdBy`,
   `updatedBy`, `createdAt`, `updatedAt`, `deletedAt`).
2. **dbmate migration** — `db/migrations/<timestamp>_<name>.sql` with:
   - `CREATE TABLE IF NOT EXISTS ...`
   - indexes on `(tenant_id, <natural_key>) WHERE deleted_at IS NULL`
   - `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`
   - `CREATE POLICY <table>_tenant_isolation ... USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)`
   - `GRANT SELECT, INSERT, UPDATE, DELETE ON <table> TO erp_app;`
   - a `-- migrate:down` section that drops the table.
3. **Zod schemas** — `middleware/src/schema/zod.ts`: `rawInsert*Schema`,
   `insert*Schema` (with a `normalize*Input` camelCase→snake_case preprocessor),
   `update*Schema`, and the `*CreateSchema` / `*UpdateSchema` aliases.
4. **Resource route** — `registerResourceRoutes(r, '/<path>', config)` in the
   module's `routes.ts`, with `subject`, `table`, `columns`, `searchColumns`,
   `filterColumns`, `sortAllowlist`, `createSchema`, `updateSchema`.
5. **Frontend hook** — a TanStack Query hook in the module's `api/` folder that
   reads the endpoint and maps rows into the view's shape.
6. **Wire the view** — replace the mock initializer with the hook + a
   `useEffect` hydration.
7. **Delete the mock** — now Step 2 returns zero hits.

---

## 5. Safety Checklist (copy into the PR)

- [ ] Candidate located and named.
- [ ] `grep -rn "<symbol>" frontend/src middleware/src e2e scripts generators` → **0 hits**.
- [ ] `grep -rn "<module-path>" frontend/src middleware/src e2e scripts` → **0 hits**.
- [ ] Every former consumer wired to the real API/DB (Rule #14).
- [ ] Missing endpoints built (table + migration + zod + route + hook).
- [ ] File deleted (whole module, not partial).
- [ ] `cd frontend && npx tsc --noEmit` → exit 0.
- [ ] `cd middleware && npx tsc --noEmit` → exit 0.
- [ ] `npx vitest run` → green.
- [ ] `npx playwright test --config=playwright.qa.config.ts` → green.
- [ ] Removal recorded in the migration plan §7x + `docs/HISTORY.md`.

---

## 6. What Is *Not* Dead Code

Do **not** delete these — they are legitimate metadata, not business data:

| Artifact | Why it stays |
|----------|--------------|
| Report catalogs (`ENTERPRISE_FINANCE_REPORTS_CATALOG`) | Static metadata describing available reports |
| Enum / union type definitions | Compile-time contracts |
| Zod schemas | Runtime validation contracts |
| Seed scripts (`POST /finance/reports/seed`) | Permission-gated demo seeders, not fallbacks |
| `INITIAL_*` constants that are **empty arrays** | Type/back-compat anchors with no business data |
| Migration `-- migrate:down` sections | Rollback safety |

The Rule #14 gate is about **business-data literals**, not metadata:

```bash
# Must return zero business-data literals in a module's frontend folder
grep -rn "mock\|INITIAL_\|DUMMY_\|SAMPLE_" frontend/src/modules/<module>
```

---

## 7. Worked Example — Module 5 (Finance)

| Step | Action | Result |
|------|--------|--------|
| 1 | Located `frontend/src/data/financeEnterpriseData.ts` (1078 lines, 10 exports) | Candidate found |
| 2 | `grep -rn "financeEnterpriseData" frontend/src middleware/src e2e scripts` | 2 consumers: `AccountsPayableDashView`, `AccountsReceivableDashView` |
| 3a | AP view already had `useApInvoices()`; removed mock fallback, derived exceptions from real rows | Wired |
| 3b | AR view was 100% mock; **built the slice**: `ar_invoices` table already existed → added zod schemas + `registerResourceRoutes('/ar-invoices')` + `useArInvoices()` / `useCustomerCollectionProfiles()` | Wired |
| 4 | `del frontend\src\data\financeEnterpriseData.ts` | Deleted |
| 5 | `cd frontend && npx tsc --noEmit` | exit 0 |
| 6 | Recorded in migration plan §7f + `docs/HISTORY.md` | Recorded |

**Outcome:** the finance module now sources 100% of its AR/AP data from the real
`/ar-invoices` and `/ap-invoices` endpoints. Zero mock business data remains.
