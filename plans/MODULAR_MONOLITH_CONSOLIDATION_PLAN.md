# Modular-Monolith Consolidation Plan (REVISED — verified against codebase)

**Goal (user directive):** Organize the codebase as a clean **modular monolith**, ensure **one task = one call** (no duplicate work), **remove duplicate files doing the same work**, keep the app **low-latency**, and audit every named concept for keep/remove.

> **Revision note (2026-10-31):** The original plan was written from a stale inventory and
> contained several claims that are **false against the current tree**. Every claim below was
> re-verified with `search_files` / `list_files`. Corrections are marked **[CORRECTED]**.

**Status of prior work (already done, verified):**
- Login 500 fixed (JWKS secret aligned).
- Slow `/me` fixed (`DISABLE_PG_BOSS=true`, pool fail-fast, `/me` 3-tx → 1-tx, fire-and-forget auth `after` hook).
- Relative API base URL (`getApiBaseUrl` no longer forces `http://localhost:3000`).
- Login form state-wipe fixed (eager `LoginScreen` import).
- Auth-gated realtime SSE (fixes Playwright teardown hang).

**Baseline:** `npx tsc --noEmit -p frontend/tsconfig.json` → **28 pre-existing errors** (recorded before any change).

---

## 1. Evidence Summary (re-verified)

### 1.1 Frontend trees
| Tree | Role | Verdict |
|---|---|---|
| `frontend/apps/web/src/modules/<domain>/` | **Canonical** modular-monolith modules (`api/`, `components/`, `screens/`, `routes.tsx`, `index.ts`) | **KEEP** |
| `frontend/src/modules/<domain>/index.ts` | Thin **re-export shims** → `apps/web/src/modules/<domain>` | **KEEP** (compat facade) |
| `frontend/src/features/<domain>/` (16 dirs) | Orphaned duplicate modules | **REMOVE** — verified **0 import sites** |
| `frontend/src/features/identity/` | **LIVE** legacy identity module | **[CORRECTED] KEEP for now** — 19 import sites; NOT dead |
| `frontend/src/features/index.ts` | Barrel re-exporting the 16 dead dirs | **REMOVE** — never imported |

**[CORRECTED] The original plan claimed `features/*` had 0 import sites and listed a
different directory set. Reality:**
- **Dead (0 sites):** `admin/`, `ai/`, `architecture/`, `crm/`, `dashboard/`, `engineering/`,
  `finance/`, `hr/`, `manufacturing/`, `masterdata/`, `mep/`, `procurement/`, `quality/`,
  `sales/`, `scm/`, `warehouse/` + `features/index.ts`.
- **Live (19 sites):** `features/identity/` only.

### 1.2 Identity modules
| File | Used by | Verdict |
|---|---|---|
| `frontend/apps/web/src/modules/identity/api/useIdentity.ts` (**172 lines**) | canonical | **KEEP** |
| `frontend/src/features/identity/useIdentity.ts` (**573 lines**) | 19 sites incl. `App.tsx`, `Topbar.tsx`, `HomeView.tsx`, `LoginScreen.tsx`, `ImportWizard.tsx`, `ApprovalPanel.tsx`, `useAdmin.ts`, and 8 files under `apps/web/src/modules/` | **[CORRECTED] LIVE — cannot delete yet** |
| `frontend/apps/web/src/modules/identity/api/identityApi.ts` | canonical | **KEEP** |
| `frontend/src/features/identity/{api,mapMe,plantScope,types,ability}.ts` | consumed by the 573-line `useIdentity.ts` | **KEEP until hooks are ported** |

**[CORRECTED] The canonical `useIdentity.ts` is NOT a superset.** The legacy 573-line file
exports hooks the canonical lacks, e.g. `useDryRunImport`, `useCommitImport`,
`useApprovalRequests`, `useDecideApprovalRequest`, `useSearchCatalog`,
`useRevokeOtherSessions`, `useChangePassword` variants, `usePlants`/`usePlantMutations`
(partially present), plus `mapMe`/`ability`/`plantScope` helpers. **Porting is a prerequisite**
before any deletion.

**[CORRECTED] The plan's Phase B step 5 target `@/src/modules/identity` shim does NOT exist.**
`frontend/src/modules/` contains only `index.ts` + per-domain `index.ts` files; there is **no
`frontend/src/modules/identity/` directory**. A shim must be created first, or imports must
point directly at `@/apps/web/src/modules/identity`.

### 1.3 Duplicate component
| File | Verdict |
|---|---|
| `frontend/apps/web/src/modules/manufacturing/components/shop-floor/ShopFloorProductionEntry.tsx` | **KEEP** (exported by canonical `manufacturing/index.ts:73`) |
| `frontend/src/components/shop-floor/ShopFloorProductionEntry.tsx` | **[CORRECTED] Not present in the tree** — nothing to remove |

### 1.4 HTTP call paths
| Path | Verdict |
|---|---|
| `shared/api/http.ts` (`request`, `http`, `createHttpClient`) | **KEEP as the single target path** |
| `lib/api-client.ts` → `services/api.ts` (`apiClient`) → `shared/api/http.ts` | **[CORRECTED] 66 live import sites** — migration is large, not a quick delete |
| raw `fetch` in `identityApi.ts` (`signIn`) | **KEEP only for `/api/auth/*` (better-auth), document why** |

### 1.5 Named-concept audit (keep / remove)
| Concept | Where | Verdict | Reason |
|---|---|---|---|
| `service` | `services/*.ts` | **KEEP (trim)** | `adminService` is a live REST bridge |
| `routes` | `apps/web/src/modules/*/routes.tsx` | **KEEP** | canonical module routing |
| `identity` | two trees | **CONSOLIDATE (deferred)** | port hooks first, then delete `features/identity` |
| `event bus` | `services/adminEventBus.ts` | **KEEP** | cross-module sync |
| `query` | `shared/queryClient.ts` + TanStack Query | **KEEP** | single source of truth |
| `zod` | schemas + `shared/api/http.ts` | **KEEP** | runtime validation |
| `crmapi` | `features/crm/api/crmApi.ts` | **REMOVE** | orphaned (0 sites) |
| `sync` | `services/sync.service.ts` | **KEEP** | single consumer |
| `mapped item` | `mapMe.ts` (x2) | **CONSOLIDATE (deferred)** | part of identity port |
| `broadcasting web` | `realtimeService.broadcastLocalMutation` | **KEEP** | ~12 module hooks depend on it |
| `getapibase` | `shared/config.ts:getApiBaseUrl` | **KEEP (relative default)** | already fixed |
| `eager` | `routes.tsx` eager `LoginScreen` | **KEEP** | fixes remount state-wipe |
| `engineeringapi` | `features/engineering/api/engineeringApi.ts` | **REMOVE** | orphaned (0 sites) |
| `queryclient` | `shared/queryClient.ts` | **KEEP** | single instance |
| `eventsource` | `realtimeService.ts` | **KEEP (auth-gated)** | already gated on `currentUser` |
| `analytics.api` | `services/analytics/analytics.api.ts` | **[CORRECTED] KEEP** | **10 live import sites** — NOT orphaned |

---

## 2. Target Architecture

```mermaid
graph TD
  A[main.tsx] --> B[QueryProvider]
  B --> C[AuthProvider]
  C --> D[App.tsx]
  D --> E[apps/web/src/modules/identity]
  D --> F[apps/web/src/modules/manufacturing]
  D --> G[apps/web/src/modules/masterdata]
  E --> H[shared/api/http.ts]
  F --> H
  G --> H
  H --> I[Vite proxy /api]
  I --> J[middleware API]
  E --> K[shared/queryClient.ts]
  F --> K
  G --> K
  F --> L[services/sync.service.ts]
  F --> M[services/realtime/realtimeService.ts]
  D --> N[services/adminEventBus.ts]
```

**Rule:** every module talks to the backend through **`shared/api/http.ts` only**. No
`lib/api-client.ts`, no `services/api.ts` envelope, no per-module raw `fetch` (except
better-auth `/api/auth/*`).

---

## 3. Execution Steps (revised, risk-ordered)

### Phase A — Remove verified-dead duplicates (zero-risk, 0 import sites)
1. Delete `frontend/src/features/{admin,ai,architecture,crm,dashboard,engineering,finance,hr,manufacturing,masterdata,mep,procurement,quality,sales,scm,warehouse}/`.
2. Delete `frontend/src/features/index.ts` (barrel, never imported).
3. **Do NOT delete `frontend/src/features/identity/`** (19 live sites).
4. **Do NOT delete `services/analytics/analytics.api.ts`** (10 live sites).
5. Run `npx tsc --noEmit` → must stay at the 28-error baseline (no new errors).

### Phase B — Consolidate identity (DEFERRED — larger effort)
6. Create the missing shim `frontend/src/modules/identity/index.ts` → re-export from
   `apps/web/src/modules/identity`.
7. Port the ~10 missing hooks from `features/identity/useIdentity.ts` (573 lines) into the
   canonical `apps/web/src/modules/identity/api/useIdentity.ts` (172 lines).
8. Repoint all 19 import sites to the canonical module.
9. Delete `frontend/src/features/identity/` entirely.
10. Verify `identityKeys.me` cache key is identical in both (it is: `['identity','me']`).

### Phase C — Collapse HTTP paths to one (DEFERRED — 66 call sites)
11. Migrate `adminService.ts` and the other 65 `lib/api-client.ts` consumers to
    `shared/api/http.ts` (`http.get/post/patch/delete`).
12. Delete `frontend/src/lib/api-client.ts`, `frontend/src/services/api.ts`, and
    `frontend/src/shared/api/client.ts` shim.
13. Keep raw `fetch` in `identityApi.signIn` for `/api/auth/sign-in/username` (better-auth),
    with a comment.

### Phase D — Latency: boot-gate latch
14. In `App.tsx`, latch the boot gate so it never flips back to the spinner after the first
    `/me` settle:
    `const isBootLoading = !meQuery.isFetched && (meQuery.isLoading || meQuery.isPending || meQuery.isFetching);`

### Phase E — Cleanup
15. Delete diagnostic specs: `e2e/_diag-boot.spec.ts`, `_diag2`, `_diag3`, `_diag4`, `_diag5`,
    `_verify-boot-flash.spec.ts`.
16. Remove dev-only `window.__queryClient` from `QueryProvider.tsx` (or keep behind
    `import.meta.env.DEV`).

### Phase F — Verify
17. `npx tsc --noEmit` (frontend + middleware) → no new errors vs baseline.
18. `podman restart sp-plastech-dev-web-1` (bind-mount watcher is broken).
19. Run `e2e/auth-rbac.spec.ts` → TC-AUTH-01 + TC-AUTH-02 both pass.
20. Measure `/me` + sign-in latency (target < 1s).

---

## 4. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| Deleting a "dead" file that is dynamically imported | Grep confirmed 0 static import sites; verify with `tsc` after each phase |
| `App.tsx` legacy `useIdentity` has extra hooks (573 lines) not in canonical | Diff the two files; port any missing hooks into `apps/web/.../useIdentity.ts` before deleting |
| Vite serves stale modules | Restart web container after every edit |
| `adminService` 1683 lines may use `apiClient` envelope shape | Migrate carefully; the envelope `{data, success, meta}` is only consumed internally |
| Plan drift | This document is now the verified source of truth; re-grep before each destructive step |

---

## 5. Definition of Done
- One HTTP path (`shared/api/http.ts`).
- One identity module (`apps/web/src/modules/identity`).
- No orphaned `features/*` (except the deferred `identity/` until Phase B lands).
- Boot gate latched; login transition < 2s.
- `tsc` clean (no new errors vs the 28-error baseline); Playwright auth suite green.
