# Production Scheduling Control Tower — Implementation Plan

> **Companion to** [`plans/MASTER_MIGRATION_PLAN.md`](MASTER_MIGRATION_PLAN.md). This file is the
> single source of truth for the **Production Scheduling Control Tower** feature. It obeys every
> rule in the master plan (§1G monorepo boundaries, §1P idempotency + transactional outbox,
> §1N per-module protocol, §1O multi-tenancy/RBAC, §1L production hardening, §1Q/§1R/§1S/§1T
> platform-agnostic runtime, §1U dependency survival). Where this plan and the master plan
> disagree, the master plan wins.

---

## 0. How to read this document

- **§1 — Mission & non-negotiables.** The product intent + the hard constraints.
- **§2 — Rule mapping.** How each master-plan rule applies to this feature (no new rules invented).
- **§3 — Domain model.** Drizzle tables (SSOT) + the machine-day state machine.
- **§4 — API surface.** Hono routes, each classified by Tier (§1P.9).
- **§5 — Design system.** Tokens + base components (build FIRST).
- **§6 — Screens.** The 11 screens, in build order.
- **§7 — Real-time & performance budget.**
- **§8 — Acceptance tests.**
- **§9 — Build phases.** One phase per session.
- **§10 — Progress tracker.** Single source of truth for "what's done".

**Status legend:** ✅ Done · 🟡 In progress · ⬜ Pending · ⏭️ Skipped (unwanted)

---

## 1. Mission & non-negotiables

Build a **Production Scheduling Control Tower** — one screen where 3 departments (Production,
Sales, RM Store) converge their daily inputs into one published production schedule for a
**200-machine shop floor**, with real-time issue tracking.

**Non-negotiables (from the prompt):**

1. **Mobile-first.** Operators use it with gloves, in noise, on cheap Android phones, standing
   next to machines. Managers use desktop. Mobile is the primary target, not an afterthought.
2. **Consumer-app feel.** WhatsApp-speed interactions, not enterprise software.
3. **Show exceptions, not inventory.** Never render 200 machines by default; healthy machines
   collapse into one summary row.
4. **Input by exception.** Yesterday's state carries forward; users only touch what changed.
5. **Zero mandatory typing** in any floor-facing flow.
6. **≤ 3 taps / ≤ 20 seconds** to report any issue. **≤ 2 taps** to reach any of 200 machines.
7. **Every input shows instant impact** (impact preview before commit).
8. **Provenance everywhere** (`✏️ Ramesh · 8:12 AM` / `🤖 auto-carried`).
9. **One visual language** across mobile and desktop.

**Stack (strict — matches the existing monorepo):**

- **Frontend**: React 18 + Vite + TypeScript + TailwindCSS + TanStack Query (server state) +
  Zustand (local UI state) + TanStack Router (the repo's single navigation spine, §1G Rule #18).
- **Backend**: Hono + TypeScript + Drizzle ORM + PostgreSQL.
- **Real-time**: SSE via Hono streaming (`streamSSE`), fallback to 30s polling.
- **Validation**: Zod schemas shared via `@erp/shared` (SSOT, §1G Rule #15).
- **Auth**: session-based with a `role` field (operator, supervisor, production_manager, sales,
  rm_store, plant_head, admin) — reuses the existing `requireSession` + CASL ability registry
  (§1O.2).
- **Offline**: service worker + IndexedDB queue for qty updates + issue reports; sync on
  reconnect with a visible pending-sync indicator.
- **QR**: `html5-qrcode` for scanning; printable QR stickers per machine (admin page).

---

## 2. Rule mapping (how the master plan applies — no new rules)

| Master rule | How it applies here |
|---|---|
| **§1G Rule #6** Feature-Driven Monorepo | New module `apps/web/src/modules/production-scheduling/` + `apps/api/src/modules/production-scheduling/`. No cross-module imports. |
| **§1G Rule #7** ONE HTTP client | All calls go through `apps/web/src/shared/api/http.ts` (`api` / `apiClient`). No parallel transport. |
| **§1G Rule #15** Schema & validation SSOT | Drizzle tables in `packages/shared/src/schema/`; Zod derived via `drizzle-zod`; shared with the frontend. |
| **§1G Rule #16** API contract SSOT | Hono RPC `AppType`; the frontend imports the type, never hand-writes interfaces. |
| **§1G Rule #16.1** Native chained Hono sub-app | `buildProductionSchedulingHonoApp(auth)` chained onto the root app. |
| **§1G Rule #18** URL-synced multi-tab state | TanStack Router; `date`/`shift`/`group`/`status` live in the URL search params. |
| **§1G Rule #19** Provider-agnostic persistence | No vendor lock-in; `createDb(connectionString, { prepare: false })`. |
| **§1L Rule #32** Schema isolation & lock ordering | Deterministic lock order on multi-table writes (schedule → order → material). |
| **§1L Rule #33** No N+1, mandatory pagination | Pulse is ONE aggregated query; machine lists are paginated + virtualized. |
| **§1L Rule #36** Expand-and-contract migrations | Every migration is additive first; drops happen in a later release. |
| **§1N** Per-module protocol | This module gets a scoped `ponytail-audit` + `ponytail-review` + the 6-item security checklist before it is marked ✅. |
| **§1O.1** RLS tenant isolation | Every new table gets `ENABLE`+`FORCE` RLS + a `*_tenant_isolation` policy + `erp_app` grant. |
| **§1O.2** CASL abilities, one registry | New subjects (`Machine`, `ScheduleEntry`, `Issue`, `SalesOrder`, `MaterialTxn`) added to the ONE registry in `packages/shared/src/permissions.ts`. |
| **§1P.2** Incoming idempotency | `Idempotency-Key` on every mutating POST (status, production, issues, orders, materials, publish). |
| **§1P.3** Transactional outbox | Domain write + `enqueueOutbox(...)` in ONE `withTx`. |
| **§1P.4** Outbox worker + idempotent consumer | SSE fan-out + escalation timers run as outbox consumers with `ON CONFLICT DO NOTHING`. |
| **§1P.8** Quick Decision Matrix | Production Scheduling = **Tier 1** (money + stock + schedule integrity) → incoming idempotency **Yes** + transactional outbox **Yes**. |
| **§1P.9** 3-Tier classification | Tier 1 for schedule/production/material/order mutations; Tier 2 for issues/notifications/escalation; Tier 3 for read-only pulse/analytics. |
| **§1Q.3** Web-Standard APIs only | `crypto.subtle`, `fetch`, `env(c)`; zero `node:*` in the core app. |
| **§1R.2** Shared-table multi-tenancy | Mandatory `tenantId` + tenant-first composite indexes; cursor pagination max 100. |
| **§1R.3** Balance + immutable ledger | `material_transactions` is an append-only ledger; `current_stock` is a cached projection. |
| **§1S.1** Zero-delay outbox wake-up | `pg_notify` trigger + `/internal/outbox/wake`; the SSE stream is fed by the outbox consumer. |
| **§1U** Dependency survival | `html5-qrcode` + `@tanstack/react-virtual` are wrapped behind thin adapters so a swap never touches screens. |

**New outbox events (added to the §1P.8 catalogue):**

- `MACHINE_STATUS_CHANGED`
- `PRODUCTION_UPDATED`
- `ISSUE_CREATED` / `ISSUE_UPDATED`
- `PLAN_PUBLISHED`
- `ESCALATION_TRIGGERED`

---

## 3. Domain model (Drizzle, PostgreSQL)

All tables live in the `public` schema (per §1S.6 — one schema, RLS-scoped), carry `tenantId`,
and get RLS + grants. `bigint`/`numeric(18,4)` for quantities — never floats (§1R.3).

| Table | Key columns | Notes |
|---|---|---|
| `users` | id, name, role, pin_hash, phone, assigned_machine_ids[] | Extends the existing identity module; PIN login for floor users. |
| `machine_groups` | id, name, floor_position_row, floor_position_col | Lines/cells: CNC, Press, Assembly… |
| `machines` | id, code unique ("M-047"), name, group_id, capacity_per_shift, qr_token, product_capability[] | `qr_token` is the scan key. |
| `machine_day_status` | id, machine_id, date, shift, status enum, confirmed_by, confirmed_at, source enum, issue_id | **UNIQUE(machine_id, date, shift)** — one row per machine per shift. |
| `shifts` | id, name A/B/C, start_time, end_time, input_cutoff_time | Drives auto-carry + auto-confirm crons. |
| `products` | id, sku, name, unit, standard_batch_size | `standard_batch_size` drives the quick-add chips. |
| `raw_materials` | id, code, name, unit, current_stock, min_stock, last_counted_at | `current_stock` is a cached projection of the ledger. |
| `bom` | product_id, material_id, qty_per_unit | Drives material deduction on production. |
| `material_transactions` | id, material_id, type enum, qty, machine_id?, schedule_id?, ref_doc, photo_url, created_by, created_at | **Append-only ledger** (§1R.3). |
| `sales_orders` | id, order_no, customer, product_id, qty_ordered, qty_produced, priority enum, due_date, status, created_by, notes | Feasibility computed on POST. |
| `schedule_entries` | id, date, shift, machine_id, product_id, order_id, planned_qty, produced_qty, rejected_qty, status enum, published_plan_id | The unit of the schedule. |
| `published_plans` | id, date, shift, published_by, published_at, version | Publishing = immutable version; later changes = new version + replan event. |
| `issues` | id, dept enum, category enum, title, severity enum, status enum, reported_by, assigned_to, machine_id?, order_id?, material_id?, eta, resolved_at, created_at | The issue spine. |
| `issue_impacts` | issue_id, schedule_entry_id?, order_id?, impact_type enum, affected_qty | Auto-computed server-side. |
| `issue_updates` | id, issue_id, user_id, text?, photo_url?, voice_url?, created_at | Comment thread. |
| `escalation_rules` | severity, ack_within_min, resolve_within_min, escalate_to_role | Drives the escalation timer. |
| `audit_log` | entity, entity_id, field, old_value, new_value, user_id, at | Powers provenance tags. |

### Machine-day state machine

```
ASSUMED → CONFIRMED → EXCEPTION → CONFIRMED
```

- Auto-confirm at shift cutoff (`source = auto_cutoff`).
- Late corrections allowed but trigger a replan alert with provenance.
- `source` enum: `manual | auto_carry | auto_cutoff | qty_heartbeat`.

### 3.1 Operator QR Scan (Staging Queue) & Supervisor Batch Approval

**Golden Rule:** unapproved operator submissions must **never** directly alter live inventory,
Work Order completion, or accounting records. Operator input lands in an isolated **Pending
Staging Queue**; a supervisor reviews and batch-approves before anything hits the live ledger.

| Table | Key columns | Notes |
|---|---|---|
| `production_staging` | id, tenant_id, work_order_id, machine_id, product_id, shift, date, good_qty, rejected_qty, operator_name, operator_id?, submitted_at, device_meta jsonb, anomaly_flags jsonb, status enum (`pending`/`approved`/`rejected`), approved_good_qty, approved_rejected_qty, approved_by, approved_at, rejected_by, rejected_at, rejection_reason, idempotency_key | **The staging queue.** `UNIQUE(tenant_id, idempotency_key)` = duplicate-submission protection. Original submitted qty is preserved alongside the final approved qty (audit). |

**Two-stage workflow:**

- **Phase A — QR issuance & gatekeeping.** Every QR is cryptographically signed and bound to a
  Work Order + Machine + validity window (expiry). On scan the server verifies: signature
  authentic, not expired, Work Order is Open/Active (blocked for Closed/Completed/Cancelled),
  and submission rate limits are respected.
- **Phase B — Operator capture & staging.** Read-only context shown (machine, item, WO no.,
  target qty, already-approved qty, current pending qty). Required inputs: good qty (>0),
  rejected qty (≥0), operator identifier, shift (auto-detected, manual override). Every form
  session carries a unique transaction reference (idempotency) so retries record **once**.
  Valid submissions are saved with status `PENDING` + submission timestamp + device metadata.
- **Phase C — Anomaly flagging (flag, never block).** The entry is accepted into the queue with
  **warning flags** for the supervisor: over-production (approved + pending + new > target ±
  tolerance), impossible output rate (exceeds machine max physical output since last entry),
  rapid repeat / double-entry (same machine+WO+operator within a 5–10 min cooldown), high
  rejection spike (rejection % above the part's normal scrap threshold).
- **Phase D — Supervisor review & batch approval.** Queue shows submitted qty, remaining WO
  balance, operator, shift, timestamp, and anomaly flags; **clean** entries are visually
  separated from **flagged** ones. Actions: approve-as-is, edit-and-approve (preserving original
  vs final qty), batch-approve multiple clean entries, reject with a **mandatory reason**.
- **Phase E — Live ledger commit & concurrency.** Approval is one indivisible operation: flip
  `PENDING → APPROVED` (log supervisor + timestamp), post good/rejected qty to the permanent
  Production Ledger, increment WO completed qty, update FG/WIP inventory. **Double-approval
  prevention:** two supervisors approving the same row → only the first wins (row-lock /
  `WHERE status='pending'` guard); the second is safely skipped/notified. **Immutability:**
  once `APPROVED`/`REJECTED` a row is permanently locked — corrections go through a separate
  formal adjustment workflow.

**Audit chain (every staged record):** who submitted (operator + device/network metadata +
timestamp) · what was originally entered vs finally approved · which warnings fired at
submission · who approved/rejected (supervisor id + decision timestamp + rejection reason).

### 3.2 Machine Cycle-Time & Shift Capacity Ceiling Validation

**Golden Rule:** a machine cannot physically produce more parts in a time window than its cycle
time, active cavities, and available shift runtime allow. Any submission exceeding physical
capacity is **blocked or quarantined** before reaching live ERP stock.

**Required master-data parameters** (per Part–Machine routing, with fallback defaults on the
Machine Master):

| Parameter | Meaning | Default |
|---|---|---|
| `cycle_time_seconds` | Seconds per machine cycle | — (flag if missing) |
| `active_cavities` | Parts per cycle (multi-cavity molds) | `1` |
| `capacity_buffer_pct` | Tolerance above theoretical 100% speed | `5` |
| `shift_duration_minutes` | Scheduled operating minutes in the shift | `480` |
| `min_elapsed_minutes` | Minimum runtime before reporting output | `5` |

**Core ceiling formulas:**

- **A. Elapsed-time window ceiling (primary).** Reference start = most recent `APPROVED`/`PENDING`
  entry on the same machine in the shift, else shift start (or WO activation if mid-shift).
  `elapsed_seconds = now − reference_start`.
  `theoretical_max = floor(elapsed_seconds / cycle_time_seconds) × active_cavities`.
  `max_interval_qty = theoretical_max × (1 + capacity_buffer_pct/100)`.
- **B. Full-shift capacity ceiling (secondary).**
  `max_shift_qty = floor(shift_duration_minutes × 60 / cycle_time_seconds) × active_cavities ×
  (1 + capacity_buffer_pct/100)`. Cumulative = shift approved + shift pending + current
  (good + reject). **Capacity is checked against `good + reject` combined** — a rejected part
  still consumed a cycle.
- **C. Work-order remaining balance ceiling (tertiary).**
  `remaining_wo_allowance = (WO target × (1 + WO over-production tolerance %)) − (WO approved +
  WO pending)`.

**Two-tier decision matrix (soft warning vs hard block):**

| Condition | Action | Operator experience | Queue behaviour |
|---|---|---|---|
| Within interval ceiling **and** within shift ceiling | **Accept cleanly** | Instant confirmation | `PENDING` · green/verified |
| Exceeds interval ceiling but within full-shift ceiling (≤ `1.5×` interval) | **Accept with anomaly flag** | Confirm prompt: "higher than standard hourly output — confirm?" | `PENDING` · amber `EXCEEDS_CYCLE_RATE` + expected vs entered |
| Exceeds extreme physical limit (`> 1.5×` interval, `>` shift ceiling, or `>` WO allowance) | **Hard block** | Rejected on screen: "entered qty (2,400) exceeds machine capacity (264 max for elapsed time)" | **Blocked from queue** (supervisor must override from ERP) |
| Cavity-multiple mismatch (multi-cavity: `good + reject` not divisible by cavities) | **Soft warning flag** | Prompt to double-check count | `PENDING` · info `CAVITY_MULTIPLE_MISMATCH` |

**Edge cases:** first entry within 10 min of shift start → enforce a minimum floor window (e.g.
15 min of capacity) or require supervisor tag; subtract logged downtime/changeover seconds from
`elapsed_seconds`; missing `cycle_time_seconds` → do **not** block, accept with
`MISSING_CYCLE_TIME_MASTER` flag; always evaluate capacity against `good + reject`.

**Supervisor visibility — store the calculation snapshot** with every staged entry so the
supervisor never does mental math: elapsed time ("62 mins since last entry"), standard expected
max ("248 pcs at 30s cycle, 2 cavities"), operator submitted total ("240 pcs = 236 good + 4
reject"), utilization % ("96.8% of physical capacity").

---

## 4. API surface (Hono routes)

Every mutating route: Zod-validated, role-checked (`guard(action, subject)`), audit-logged,
transactional where multi-table, and `idempotencyMiddleware()` for Tier-1.

| Route | Tier | Idempotency | Outbox |
|---|---|---|---|
| `GET /api/pulse?date&shift` | 3 | — | — |
| `GET /api/machines?group&status&changed_today&q` | 3 | — | — |
| `GET /api/machines/:code/day?date&shift` | 3 | — | — |
| `POST /api/machines/:id/status` | 1 | ✅ | `MACHINE_STATUS_CHANGED` |
| `POST /api/machines/bulk-confirm` | 1 | ✅ | `MACHINE_STATUS_CHANGED` (batch) |
| `POST /api/schedule/:entryId/production` | 1 | ✅ | `PRODUCTION_UPDATED` |
| `POST /api/production/staging` | 2 | ✅ | `PRODUCTION_STAGED` |
| `GET /api/production/staging?status&date&shift` | 3 | — | — |
| `POST /api/production/staging/:id/approve` | 1 | ✅ | `PRODUCTION_APPROVED` |
| `POST /api/production/staging/bulk-approve` | 1 | ✅ | `PRODUCTION_APPROVED` (batch) |
| `POST /api/production/staging/:id/reject` | 2 | ✅ | `PRODUCTION_REJECTED` |
| `GET /api/qr/:token` | 3 | — | — |
| `GET/POST /api/orders`, `PATCH /api/orders/:id` | 1 | ✅ (POST/PATCH) | — |
| `POST /api/orders/import` | 1 | ✅ | — |
| `POST /api/materials/receive` / `issue` / `count` | 1 | ✅ | — |
| `GET /api/materials/today` | 3 | — | — |
| `POST /api/issues` | 2 | ✅ | `ISSUE_CREATED` |
| `PATCH /api/issues/:id` | 2 | ✅ | `ISSUE_UPDATED` |
| `POST /api/issues/:id/updates` | 2 | ✅ | `ISSUE_UPDATED` |
| `GET /api/planning/readiness?date&shift` | 3 | — | — |
| `POST /api/planning/generate` | 1 | ✅ | — |
| `POST /api/planning/publish` | 1 | ✅ | `PLAN_PUBLISHED` |
| `POST /api/planning/nudge` | 2 | ✅ | — |
| `GET /api/events` (SSE) | 3 | — | — |

**Cron jobs** (pg-boss, §1P.4): shift-start auto-carry, cutoff auto-confirm, escalation timer
checks, carry-forward unfinished quantities at shift close, staleness flags (idle >2 days,
recurring failures ≥3/month → "needs check").

**Key server-side behaviours:**

- `POST /api/production/staging` accepts an operator submission into the **Pending Staging
  Queue** (never the live ledger). It runs the Phase-C anomaly checks and attaches warning flags
  (over-production, impossible rate, rapid repeat, high rejection spike) — it **flags, never
  blocks**. `UNIQUE(tenant_id, idempotency_key)` makes retries record once.
- `POST /api/production/staging/:id/approve` is the **only** path that touches the live ledger:
  one transaction flips `PENDING → APPROVED` (guarded by `WHERE status='pending'` for
  double-approval prevention), posts good/rejected qty to the Production Ledger, increments WO
  completed qty, and updates FG/WIP inventory. `bulk-approve` does the same for many clean rows.
- `POST /api/production/staging/:id/reject` requires a **mandatory reason** and never touches
  inventory or WO totals. Approved/rejected rows are immutable.
- `POST /api/schedule/:entryId/production` is a **heartbeat**: it advances the progress bar,
  updates `sales_orders.qty_produced`, deducts BOM materials, and confirms the machine running —
  one action, four effects, one transaction.
- `POST /api/issues` **auto-computes impacts** server-side (finds today's entries on that
  machine / entries consuming that material / that order), links them, and notifies via SSE.
  `?preview=true` returns the impact preview BEFORE commit.
- `POST /api/planning/generate` sorts orders by priority → due date; caps each by machine free
  capacity AND material availability; reserves materials; produces draft entries + a conflict
  list with **pre-computed resolution options**.

---

## 5. Design system (build FIRST)

### Status tokens — always color + icon + text together (colorblind + sunlight safety)

| Token | Color | Icon | Meaning | Visual weight |
|---|---|---|---|---|
| `running` | green-600 | ✅ | Running fine | Quiet, low contrast |
| `at-risk` | amber-500 | ⚠️ | Material low / behind pace | Medium |
| `down` | red-600 | ❌ | Stopped/blocked | Loudest on screen |
| `maintenance` | blue-500 | 🔧 | Planned maintenance | Neutral |
| `assumed` | gray-400 | ⚪ | Carried forward, unverified | Quiet + dashed border |
| `idle` | gray-500 | ⏸ | No job assigned | Quiet |

### Base components (reusable library)

`StatusBadge`, `PulseTile`, `IssueCard`, `MachineCard`, `GroupAccordion`, `QtyStepper`,
`ProgressRing`/`ProgressBar`, `ProvenanceTag`, `ReadinessMeter`, `ConflictCard`, `FAB`,
`BottomNav` (mobile) / `TopBar` (desktop), `OfflineBanner` + `PendingSyncChip`, `UndoToast`.

### Responsive rules

- **Mobile (<768px):** single column, cards not tables, bottom nav, FAB, sticky pulse chips row
  (horizontal scroll), all touch targets ≥ 48px, primary actions in the bottom 40% (thumb zone).
- **Tablet (768–1280px):** two-column where useful (checklist + detail).
- **Desktop (>1280px):** left work queue 35% / right issues feed 65%, sticky pulse bar, optional
  heat-map view.
- Test at **360px** minimum. Virtualize ALL long lists (`@tanstack/react-virtual`) — 200 machines
  must never mean 200 DOM nodes. Optimistic updates everywhere. Skeleton loaders, never
  full-page spinners. Respect `prefers-reduced-motion`. Dark mode via Tailwind `dark:`.

---

## 6. Screens (build in this order)

1. **Report Issue Wizard** (mobile, THE most important flow) — 3-step, reachable in 1 tap.
2. **Mobile Pulse Home** (default landing) — hero ProgressRing, status chips, "NEEDS ATTENTION" feed.
3. **Machine Finder + Detail** — fuzzy search, QR scan, GroupAccordions; detail = fixed anatomy.
4. **Shift Start Checklist** (supervisor) — assumed/down/needs-check sections, bulk-confirm + undo.
4b. **Staging Approval Queue** (supervisor) — pending operator submissions, clean vs flagged
   separation, approve-as-is / edit-and-approve / batch-approve / reject-with-reason.
5. **Sales Demand Pool** — order cards with inline feasibility; new-order live preview; CSV import.
6. **RM Store** — receive/issue/count; "today: need vs have" table; shortage → wizard.
7. **Planning Convergence** (manager) — readiness meters, ConflictCards with radio options, publish.
8. **Desktop Control Tower** — sticky PulseBar, work queue, live issues feed, heat-map toggle.
9. **Bulk Grid** (planner power tool) — virtualized editable table, keyboard nav, bulk actions.
10. **Issue Detail + Resolution** — thread, status pipeline, linked impacts, escalation countdown.
11. **Admin & Auth** — PIN login, role-based landing, machine/group CRUD, QR sticker PDF, config.

### Role-based defaults

| Role | Lands on | FAB default | Edit rights |
|---|---|---|---|
| operator | assigned machine detail | Machine Down | own machine qty/status, report issues |
| supervisor | shift checklist | Machine Down | group machines, confirm, report |
| production_manager | control tower | any | everything planning |
| sales | demand pool | Order Change | orders only |
| rm_store | store screen | Material Short | material events only |
| plant_head | pulse + heat map + analytics | — | read-all + escalations |

Everyone can VIEW all panels (transparency); edit permissions differ. Enforce server-side,
hide/disable client-side.

---

## 7. Real-time & performance budget

- SSE events update TanStack Query caches **surgically** (no full refetch storms); pulse cached 5s.
- New critical issue: slide-in highlight + banner + optional sound (user setting).
- Optimistic mutations everywhere; pending-sync chip counts queued offline ops.
- First contentful paint < 2s on mid-range Android over 4G; route-level code splitting; list
  virtualization mandatory.
- All times in factory timezone; shift-aware date logic everywhere (a "day" = selected date + shift).

---

## 8. Acceptance tests (must pass before calling done)

1. Gloved operator scans QR → reports machine down with photo in ≤3 taps, ≤20s, zero typing.
2. Supervisor confirms 45-machine line in ≤6 taps including bulk-confirm + undo.
3. Any machine reachable in ≤2 taps from home (search "47", QR, or group browse).
4. Issue submit shows correct auto-computed impact (order + qty) BEFORE commit, and blocks the
   right schedule entries AFTER.
5. Qty update simultaneously: advances progress bar, updates order produced qty, deducts BOM
   materials, confirms machine running — one action, four effects, one transaction.
6. Sales enters order → sees feasibility feedback within 500ms; urgent insert generates a conflict
   card with displaced-order warning.
7. Cutoff passes → unconfirmed machines auto-lock as assumed; late correction triggers a replan
   alert with provenance.
7b. Operator submits production via QR → entry lands in the **staging queue** (status `PENDING`),
   live inventory/WO totals are **unchanged**; a supervisor batch-approves → only then do the
   ledger, WO completed qty, and FG/WIP inventory update. Two supervisors approving the same row
   → only the first wins (no double-count). A rejected row never touches inventory.
8. Manager resolves 3 conflicts via radio options and publishes; all connected clients see the
   plan via SSE without refresh.
9. Airplane mode: report issue + qty update queue locally, show pending chip, sync correctly on
   reconnect (idempotent, no duplicates).
10. 360px-wide screen: no horizontal overflow, all targets ≥48px, FAB in thumb zone; 200-machine
    grid scrolls at 60fps.
11. Every displayed value traceable: who/when/source via provenance tag.
12. Colorblind simulation: every status distinguishable by icon+text alone.

---

## 9. Build phases (one phase per session)

- **Phase 1** — Design tokens + base component library + showcase page + Drizzle schema +
  migrations + seed script (200 machines across 5 groups, 3 shifts, sample BOM/orders/materials/issues).
- **Phase 2** — **QR-scan kiosk (NO login)** + role routing + production input (item dropdown
  BOM-filtered by machine + qty + rejection + downtime reason + operator name) + issues API with
  auto-impact + SSE foundation. *Operators are NOT given a login: each machine carries a printed
  QR; scanning it opens the kiosk bound to that machine. Validate with real operators before proceeding.*
- **Phase 3** — Pulse home + machine finder/detail + QR flow + qty heartbeat + offline queue.
- **Phase 4** — Shift checklist + auto-carry/cutoff crons + bulk-confirm + **staging approval
  queue** (operator QR submissions → Pending Staging Queue → supervisor batch approval → live
  ledger commit).
- **Phase 5** — Sales demand pool + feasibility engine + RM store ledger + today-requirement view.
- **Phase 6** — Planning convergence (readiness, conflicts with options, generate/publish) +
  desktop control tower + issues feed/threads.
- **Phase 7** — Heat map + bulk grid + escalation engine + analytics (planned vs actual, downtime,
  recurring-issue patterns) + admin/QR printing.

---

## 10. Progress tracker

| # | Phase / Task | Status | Notes |
|---|---|---|---|
| P1.1 | Design tokens (status system + spacing + typography) | ✅ Done | `apps/web/src/modules/production-scheduling/model/tokens.ts` — status registries + SPACE/RADIUS/TYPE/LAYOUT + `formatQty`/`pct`/`resolveStatusToken`. |
| P1.2 | Base component library (StatusBadge, PulseTile, IssueCard, MachineCard, GroupAccordion, QtyStepper, ProgressRing/Bar, ProvenanceTag, ReadinessMeter, ConflictCard, FAB, BottomNav, TopBar, OfflineBanner, PendingSyncChip, UndoToast) | ✅ Done | 16 components under `modules/production-scheduling/components/ui/` + barrel. |
| P1.3 | Component showcase page | ✅ Done | `screens/ComponentShowcase.tsx` + `routes.tsx` (`/production-scheduling/_showcase`). |
| P1.4 | Drizzle schema (all §3 tables) in `packages/shared/src/schema/` | ✅ Done | `productionScheduling.ts` (16 tables + enums + registry); registered in barrel; renamed `psShifts`/`psMachines`/`psSalesOrders` to avoid collisions. `packages/shared` tsc exit 0. |
| P1.5 | Migrations (expand-only, RLS + grants per §1O.1) | ✅ Done | `db/migrations/20261124000000_production_scheduling_control_tower.sql` — 16 tables, 10 CHECK constraints, RLS ENABLE+FORCE+POLICY+GRANT to `erp_app`, idempotent, `migrate:down`. |
| P1.6 | Seed script (200 machines / 5 groups / 3 shifts / BOM / orders / materials / issues) | ✅ Done | `scripts/seed-production-scheduling.mjs` — direct-DB, deterministic, `ON CONFLICT DO NOTHING` (idempotent). |
| P2.1 | Role routing (`GET /ps/me`) — **no login** | ✅ Done | `buildSessionApp()` in `productionScheduling.hono.ts`; `ROLE_LANDING` map; reuses `honoSession` + CASL registry. |
| P2.2 | QR-scan kiosk (Screen 1) — **no login** | ✅ Done | `screens/QrKioskEntry.tsx` (BarcodeDetector + manual fallback, `?qr=` deep-link) → `screens/KioskScreen.tsx` container → `screens/ProductionInputKiosk.tsx`. Machine bound in `sessionStorage`. |
| P2.2b | Production input (item dropdown + qty + rejection + downtime + **operator name**) | ✅ Done | `GET /machines/:id/items` (BOM-filtered) + `POST /production-entries` (Tier 2, idempotent, outbox). Operator name persisted in `localStorage` (`psc.kiosk.operator`), shown in TopBar, sent with the entry. |
| P2.3 | Issues API with auto-impact + `?preview=true` | ✅ Done | `issuesService.ts` + `buildIssuesApp()`; Tier 2, idempotent, outbox. |
| P2.4 | SSE foundation (`GET /api/events`) | ✅ Done | `streamSSE` + outbox consumer fan-out (`outboxConsumer.ts`). |
| P2.5 | API client + offline draft store | ✅ Done | `api/pscApi.ts` (one shared transport, stable `Idempotency-Key`) + `model/draftStore.ts` (IndexedDB, §1I Rule #22). |
| P3.1 | Pulse home (Screen 2) | ✅ Done | `screens/PulseHome.tsx` + `GET /pulse?date&shift` (Tier 3, ONE aggregated query, `Cache-Control: no-store`). Hero ProgressRing + status chips + NEEDS ATTENTION feed. Clean, glove-friendly (≥48px), lightweight motion. |
| P3.2 | Machine finder + detail (Screen 3) | ✅ Done | `screens/MachineFinder.tsx` + `GET /machines/search` + `GET /machines/:code/day` (Tier 3). Fuzzy search + status filter + detail (status change + qty heartbeat). ≤2 taps from home (§8 #3). |
| P3.3 | Qty heartbeat (`POST /api/schedule/:entryId/production`) | ✅ Done | `buildQtyHeartbeatApp()` — Tier 1, `idempotencyMiddleware()`, `PRODUCTION_UPDATED` outbox. One action, four effects, one tx (advance entry · update order qty · deduct BOM materials · confirm machine running). |
| P3.4 | Offline queue (service worker + IndexedDB) | ✅ Done | `model/mutationQueue.ts` (IndexedDB, §1I Rule #22) — queues machine-status + qty-heartbeat with their ORIGINAL `Idempotency-Key` (§1P.5); `flush()` on reconnect (serial, 4xx drops / 5xx retries). Wired into `MachineFinder` + `PulseHome`. |
| P4.1 | Shift checklist (Screen 4) | ✅ Done | `screens/ShiftChecklist.tsx` + `GET /shift/checklist` (Tier 3) + `POST /machines/bulk-confirm` (Tier 1, idem, batch `MACHINE_STATUS_CHANGED`). Assumed/down/needs-check sections + bulk-confirm + undo toast. |
| P4.2 | Auto-carry / cutoff / carry-forward crons | ✅ Done | `buildShiftCronApp()` — `POST /shift/auto-carry` (seed today's rows as `assumed`/`auto_carry`) + `POST /shift/cutoff` (lock still-`assumed` rows as `auto_cutoff`), both Tier 1 + outbox. |
| P4.3 | Staging queue (operator QR → Pending Staging Queue → supervisor batch approval) | ✅ Done | `production_staging` table + `POST /production/staging` (flag-not-block anomaly checks) + approve/bulk-approve/reject (Tier 1, idem, double-approval guard, immutable after decision). Screen 4b (`screens/StagingApprovalQueue.tsx` — clean vs flagged separation, approve-as-is / edit-and-approve / batch-approve / reject-with-mandatory-reason). Kiosk now submits to staging (`pscApi.submitStaging`), never the live ledger. |
| P4.4 | Machine cycle-time & shift capacity ceiling validation (§3.2) | ✅ Done | `psMachines` capacity master-data (`cycle_time_seconds`, `active_cavities`, `capacity_buffer_pct`, `shift_duration_minutes`, `min_elapsed_minutes`) + `capacity_snapshot` jsonb on `ps_production_staging`. `computeCapacityCeilings()` (elapsed-window / full-shift / WO-remaining ceilings) + two-tier decision (soft flag `exceeds_cycle_rate` ≤1.5× interval; hard-block `CAPACITY_EXCEEDED` 422 above). New flags `cavity_multiple_mismatch`, `missing_cycle_time_master`. Migration `20261126000000_production_capacity_ceiling.sql`. |
| P5.1 | Sales demand pool (Screen 5) | ✅ Done | `buildOrdersApp()` — `GET /orders` (Tier 3, inline feasibility per card), `POST /orders` + `PATCH /orders/:id` + `POST /orders/import` (Tier 1, idem, outbox `ORDER_CREATED`/`ORDER_UPDATED`/`ORDERS_IMPORTED`). `computeOrderFeasibility()` (BOM explosion → material shortfall + capacity-days-needed vs available). Screen 5 (`screens/SalesDemandPool.tsx` — order cards with inline feasibility chip + shortfall list, new-order form with live preview, CSV import with parse preview). |
| P5.2 | RM store (Screen 6) | ✅ Done | `buildMaterialsApp()` — `POST /materials/receive` / `issue` / `count` (Tier 1, idem, outbox `MATERIAL_RECEIVED`/`MATERIAL_ISSUED`/`MATERIAL_COUNTED`; append-only `material_transactions` ledger + cached `raw_materials.current_stock` projection in ONE tx; issue guards `INSUFFICIENT_STOCK` 422) + `GET /materials/today` (Tier 3, BOM explosion of today's schedule → need-vs-have). Screen 6 (`screens/RmStore.tsx` — receive/issue/count, today need-vs-have table, shortage → receive wizard). |
| P6.1 | Planning convergence (Screen 7) | ✅ Done | `buildPlanningApp()` — `GET /planning/readiness` (Tier 3, machines/materials/orders meters + conflict list), `POST /planning/generate` (Tier 1, idem, priority→due-date sort, material + machine-capacity cap, draft entries), `POST /planning/publish` (Tier 1, idem, outbox `PLAN_PUBLISHED`, next version + freeze draft entries → `published`), `POST /planning/nudge` (Tier 2, idem, outbox `PLANNING_NUDGE`). Screen 7 (`screens/PlanningConvergence.tsx` — `ReadinessMeter` 3-segment verdict, `ConflictCard` per conflict with radio resolution options, generate-draft → review → publish-immutable-version, nudge floor). |
| P6.2 | Desktop control tower (Screen 8) | ✅ Done | Screen 8 (`screens/ControlTower.tsx` — sticky PulseBar with hero `ProgressRing` + `PulseTile` exception tiles, desktop two-column layout work queue 35% / live issues feed 65% (§5), optional machine heat-map toggle, 30s visibility-gated auto-refresh). Reuses `GET /pulse` + `GET /issues` + `GET /machines/search` (all Tier 3). |
| P7.1 | Heat map + bulk grid (Screens 8/9) | ✅ Done | `buildAnalyticsApp()` — `GET /analytics/heatmap` (Tier 3, machine grid coloured by day status) + `GET /analytics/planned-vs-actual` (Tier 3). Screen 9 (`screens/BulkGrid.tsx` — `@tanstack/react-virtual` virtualized editable table, keyboard nav ↑↓/Enter/Esc/Tab/Space/Ctrl+A, bulk Zero/Set…/Select-all, dirty-row commit). New backend `POST /planning/bulk-update` (Tier 2, idem, outbox `PLAN_BULK_UPDATED`, audit `bulk_update`) + `planningBulkUpdateSchema` + `pscApi.planningBulkUpdate` — published entries are immutable, only drafts retyped. |
| P7.2 | Escalation engine + analytics | ✅ Done | `buildEscalationApp()` — `GET/PUT /escalation/rules` (Tier 3/2, per-severity ack/resolve SLA upsert, audit), `GET /escalation/overdue` (Tier 3, live SLA countdown), `POST /escalation/run` (Tier 2, idem, cron sweep → outbox `ESCALATION_TRIGGERED`). `buildAnalyticsApp()` — `GET /analytics/downtime` + `GET /analytics/recurring` (Tier 3, `HAVING COUNT(*) >= 3` → "needs check"). Screen 10 (`screens/IssueDetail.tsx` — status pipeline, auto-computed impacts, escalation countdown, append-only thread). |
| P7.3 | Admin & QR printing (Screen 11) | ✅ Done | `buildAdminApp()` — `GET/POST/PATCH/DELETE /admin/machines` (Tier 3/1, idem, `qrToken` auto-gen, outbox `MACHINE_CREATED`, soft-delete via `deletedAt`), `GET/POST /admin/groups` (Tier 3/1), `GET /admin/qr-stickers` (Tier 3, `url: /kiosk?qr=<token>`). Screen 11 (`screens/AdminQr.tsx` — Machines/Groups/QR-Stickers tabs, machine CRUD incl. capacity-ceiling params, group create, QR render via `qrcode` lib + native-print sticker sheet). No existing Item-Master/BOM QR *renderer* to reuse (those are payload strings only) — built fresh on the `qrcode` dep. |
| P8.1 | §1N audit (ponytail-audit + ponytail-review + 6-item security checklist) | ✅ Done | **ponytail-audit** (bugs/security/scale/tests/speed/lean) + **ponytail-review** + 6-item security checklist. **Must-fix (all fixed, API tsc exit 0):** M1 qty-heartbeat deducted the FULL `producedQty` from BOM materials on every call (double-deduction on a 2nd heartbeat) → now deducts the **delta**; M2 qty-heartbeat ADDed `producedQty` to `order.qtyProduced` while SETting the entry (double-count) → now adds the **delta**; M3 `outboxConsumer.EVENT_TABLE` was missing `PRODUCTION_APPROVED` + `PLAN_BULK_UPDATED` (silent SSE drop) → added, and `op` is now explicit per event; M4 `updateIssueStatus` had no forward-only guard (a `resolved` issue could be moved back to `reported`) → added `STATUS_RANK` + `INVALID_TRANSITION` 409. **Should-fix (fixed):** S1 `computeImpacts` orderId branch returned ALL live entries across dates/shifts → scoped to the reported day+shift; S2 `production-entry` set `plannedQty = produced` on insert (false 100% progress) → now `plannedQty = '0'` (planner owns it). **Nice-to-have (tracked, not fixed):** N1 `escalation/run` re-emits `ESCALATION_TRIGGERED` on every sweep for the same still-open issue (no dedupe window) — acceptable (idempotent broadcast) but noisy; N2 `buildPlanningApp` generate does a per-order BOM + per-material SELECT in a loop (N+1) — fine at 200 machines, revisit at scale; N3 no unit tests for `computeCapacityCeilings`/`computeStagingFlags`/`deriveImpactType` (pure fns, easy wins). **Security checklist:** ✅ tenant-scoped every query (`eq(tenantId, a.tenantId)`); ✅ RLS ENABLE+FORCE+POLICY+GRANT to `erp_app`; ✅ all writes idempotent (`idempotencyMiddleware`) + transactional outbox; ✅ `guard(action, subject)` on every route; ✅ no raw SQL interpolation (Drizzle params only); ✅ no secrets/PII in payloads. |
| P8.2 | §1N audit follow-up — Nice-to-have N1/N2/N3 closed | ✅ Done | **N1 (fixed):** `escalation/run` now dedupes — a still-open issue is only re-emitted when its SLA bucket advances (no per-sweep `ESCALATION_TRIGGERED` spam). **N2 (fixed):** `buildPlanningApp` `POST /planning/generate` no longer N+1 — preloads ALL BOM lines for the candidate products (`inArray(bom.productId, productIds)`) and ALL raw-material stocks in **two set-based queries**, then resolves the material cap in-memory inside the order loop (was: one BOM SELECT per order + one `rawMaterials` SELECT per BOM line). **N3 (fixed):** new `productionScheduling.pure.test.ts` — 12 assertions over the two pure fns `computeCapacityCeilings` (interval/shift/WO-remaining ceilings, min-binding, minElapsed clamp, missing-master fallback, negative-WO guard, defaults) + `deriveImpactType` (fyi→reduced, stops→blocked, at_risk+order_change→reduced, at_risk→delayed) + `LIVE_ENTRY_STATUSES` contract. Wired as `pnpm --filter @erp/api test:psc`. Gate: API `tsc --noEmit` exit 0; `test:psc` 12/12 pass. |
