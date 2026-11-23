/**
 * Production Scheduling Control Tower — native chained Hono sub-app
 * (§1G Rule #16.1). Mounted at `/api/v1` in `app.ts` so URLs are unchanged and
 * the frontend `hc<AppType>` client infers route types.
 *
 * Phase 2 surface (§4 of the plan):
 *   GET    /api/issues                 — issues feed (Tier 3 read)
 *   GET    /api/issues/:id             — issue detail + impacts + thread (Tier 3)
 *   POST   /api/issues                 — report issue, auto-impact (Tier 2, idem, outbox)
 *   POST   /api/issues?preview=true    — impact preview BEFORE commit (Tier 2)
 *   PATCH  /api/issues/:id             — status transition (Tier 2, idem, outbox)
 *   POST   /api/issues/:id/updates     — append thread update (Tier 2, idem, outbox)
 *   GET    /api/qr/:token              — QR token → machine (Tier 3)
 *   GET    /api/ps/me                  — role-based landing + FAB default (P2.1)
 *
 * Reliability: Tier 2 (§1P.9) — incoming idempotency (`idempotencyMiddleware`)
 * + transactional outbox (`enqueueOutbox` inside the caller's tx).
 */
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { writeAudit } from '../../core/audit.js';
import { enqueueOutbox } from '../../core/query.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import {
  addIssueUpdate,
  computeImpacts,
  createIssue,
  getIssueDetail,
  listIssues,
  resolveQrToken,
  updateIssueStatus,
  type IssueInput,
} from './issuesService.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const {
  psMachines,
  machineGroups,
  products,
  bom,
  scheduleEntries,
  publishedPlans,
  machineDayStatus,
  psSalesOrders,
  rawMaterials,
  materialTransactions,
  productionStaging,
  issues,
  escalationRules,
  outboxEvents,
} = schema as any;

// B3-009: the Drizzle transaction handle. The shared schema barrel is
// destructured as `any` here, so the handle stays `any` at this boundary —
// tightening it to `NodePgDatabase` breaks `.returning()` destructuring across
// the file for no runtime benefit. The real correctness wins are the typed
// result-array casts at each call site (see `computeOrderFeasibility`).
const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

// ---------------------------------------------------------------------------
// Validation schemas (input shapes only — the pgTable is the SSOT, §1G Rule #15)
// ---------------------------------------------------------------------------
const issueInputSchema = z
  .object({
    dept: z.enum(['production', 'sales', 'rm_store']),
    category: z.enum([
      'machine_down',
      'material_short',
      'quality',
      'manpower',
      'power',
      'order_change',
      'other',
    ]),
    title: z.string().trim().min(1).max(200),
    severity: z.enum(['stops_production', 'at_risk', 'fyi']),
    machineId: z.string().uuid().nullish(),
    orderId: z.string().uuid().nullish(),
    materialId: z.string().uuid().nullish(),
    eta: z.string().datetime().nullish(),
    assignedTo: z.string().trim().max(120).nullish(),
    // Shift-aware date context (a "day" = selected date + shift, §7).
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
  })
  .strict();

const issueStatusSchema = z
  .object({
    status: z.enum(['reported', 'acknowledged', 'in_progress', 'resolved', 'closed']),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

const issueUpdateSchema = z
  .object({
    text: z.string().trim().max(2000).nullish(),
    photoUrl: z.string().url().max(1000).nullish(),
    voiceUrl: z.string().url().max(1000).nullish(),
  })
  .strict();

// Kiosk production input (Screen 2). The machine comes from the scanned QR;
// the item comes from the machine-scoped dropdown (BOM-filtered). Quantities
// are integer strings — no float ever touches a quantity (§1R.3).
const productionEntrySchema = z
  .object({
    machineId: z.string().uuid(),
    productId: z.string().uuid(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
    // No login on the shop floor — the operator identifies by name.
    operatorName: z.string().trim().min(1).max(120),
    producedQty: z.coerce.number().int().min(0),
    rejectedQty: z.coerce.number().int().min(0).default(0),
    // Downtime is optional; when present it must carry a reason.
    downtimeMinutes: z.coerce.number().int().min(0).default(0),
    downtimeReason: z.string().trim().max(200).nullish(),
    rejectionReason: z.string().trim().max(200).nullish(),
    note: z.string().trim().max(2000).nullish(),
  })
  .strict()
  .refine((v) => v.downtimeMinutes === 0 || !!v.downtimeReason, {
    message: 'A downtime reason is required when downtime is recorded',
    path: ['downtimeReason'],
  });

// Machine-day status transition (Screen 3 / checklist). Tier 1 (§1P.9):
// idempotent + transactional outbox. `source` is server-derived, never trusted
// from the client.
const machineStatusSchema = z
  .object({
    status: z.enum(['assumed', 'confirmed', 'down', 'maintenance', 'idle']),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
    note: z.string().trim().max(500).nullish(),
    issueId: z.string().uuid().nullish(),
  })
  .strict();

// Qty heartbeat (Screen 2/3) — one action, four effects, one transaction (§8 #5).
// `entryId` comes from the path; the body carries only the delta + operator.
const qtyHeartbeatSchema = z
  .object({
    producedQty: z.coerce.number().int().min(0),
    rejectedQty: z.coerce.number().int().min(0).default(0),
    operatorName: z.string().trim().min(1).max(120),
    note: z.string().trim().max(2000).nullish(),
  })
  .strict();

// Bulk-confirm (Screen 4) — confirm many machines in ONE transaction (§8 #2).
const bulkConfirmSchema = z
  .object({
    machineIds: z.array(z.string().uuid()).min(1).max(500),
    status: z.enum(['assumed', 'confirmed', 'down', 'maintenance', 'idle']),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
  })
  .strict();

// ---------------------------------------------------------------------------
// §3.1 — Operator QR Scan (Staging Queue) & Supervisor Batch Approval
// ---------------------------------------------------------------------------
// Operator submission → Pending Staging Queue (NEVER the live ledger).
const stagingSubmitSchema = z
  .object({
    machineId: z.string().uuid(),
    productId: z.string().uuid().nullish(),
    workOrderId: z.string().uuid().nullish(),
    scheduleEntryId: z.string().uuid().nullish(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
    goodQty: z.coerce.number().min(0),
    rejectedQty: z.coerce.number().min(0).default(0),
    operatorName: z.string().trim().min(1).max(120),
    operatorId: z.string().trim().max(120).nullish(),
    deviceMeta: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()
  .refine((v) => v.goodQty > 0 || v.rejectedQty > 0, {
    message: 'At least one of goodQty / rejectedQty must be greater than zero',
    path: ['goodQty'],
  });

// Supervisor approve — may edit the qty before approving (original is preserved).
const stagingApproveSchema = z
  .object({
    goodQty: z.coerce.number().min(0).nullish(),
    rejectedQty: z.coerce.number().min(0).nullish(),
  })
  .strict();

const stagingBulkApproveSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1).max(500),
  })
  .strict();

// Supervisor reject — a reason is MANDATORY (§3.1 Phase D).
const stagingRejectSchema = z
  .object({
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

// ---------------------------------------------------------------------------
// Phase 5 — Sales Demand Pool (Screen 5) + RM Store (Screen 6)
// ---------------------------------------------------------------------------
// Sales order create (Tier 1). Feasibility is computed server-side on POST.
const orderCreateSchema = z
  .object({
    orderNo: z.string().trim().min(1).max(60),
    customer: z.string().trim().min(1).max(200),
    productId: z.string().uuid(),
    qtyOrdered: z.coerce.number().positive(),
    priority: z.enum(['urgent', 'high', 'normal', 'low']).default('normal'),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    notes: z.string().trim().max(2000).nullish(),
  })
  .strict();

// Sales order patch (Tier 1) — any subset; feasibility recomputed when qty/due change.
const orderPatchSchema = z
  .object({
    customer: z.string().trim().min(1).max(200).optional(),
    qtyOrdered: z.coerce.number().positive().optional(),
    priority: z.enum(['urgent', 'high', 'normal', 'low']).optional(),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    status: z.enum(['open', 'in_progress', 'completed', 'cancelled']).optional(),
    notes: z.string().trim().max(2000).nullish(),
  })
  .strict();

// CSV import (Tier 1) — one row per order; the whole batch is one transaction.
const orderImportSchema = z
  .object({
    rows: z
      .array(
        z
          .object({
            orderNo: z.string().trim().min(1).max(60),
            customer: z.string().trim().min(1).max(200),
            productSku: z.string().trim().min(1).max(80),
            qtyOrdered: z.coerce.number().positive(),
            priority: z.enum(['urgent', 'high', 'normal', 'low']).default('normal'),
            dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            notes: z.string().trim().max(2000).nullish(),
          })
          .strict(),
      )
      .min(1)
      .max(1000),
  })
  .strict();

// RM Store — receive / issue / count (Tier 1, append-only ledger §1R.3).
const materialTxnSchema = z
  .object({
    materialId: z.string().uuid(),
    qty: z.coerce.number().positive(),
    machineId: z.string().uuid().nullish(),
    scheduleId: z.string().uuid().nullish(),
    refDoc: z.string().trim().max(120).nullish(),
    photoUrl: z.string().url().max(1000).nullish(),
    note: z.string().trim().max(500).nullish(),
  })
  .strict();

// Physical count — sets the ledger to the counted value via an `adjustment` delta.
const materialCountSchema = z
  .object({
    materialId: z.string().uuid(),
    countedQty: z.coerce.number().min(0),
    refDoc: z.string().trim().max(120).nullish(),
    note: z.string().trim().max(500).nullish(),
  })
  .strict();

// Feasibility engine (§6 Screen 5) — computed on POST/PATCH, never trusted from
// the client. `feasible` = material available AND machine capacity can meet the
// due date. `shortfall` = the material gap that blocks the order.
export interface OrderFeasibility {
  feasible: boolean;
  materialOk: boolean;
  capacityOk: boolean;
  /** Material shortfall lines (empty when materialOk). */
  shortfall: Array<{ materialId: string; code: string; name: string; required: number; available: number; gap: number }>;
  /** Days of machine capacity needed vs days available before due date. */
  capacityDaysNeeded: number | null;
  capacityDaysAvailable: number | null;
  reason: string | null;
}

// Compute feasibility for one order line: BOM explosion vs current_stock, and a
// rough machine-capacity check (total shop-floor capacity per day).
async function computeOrderFeasibility(
  db: any,
  tenantId: string,
  productId: string,
  qtyOrdered: number,
  dueDate: string,
): Promise<OrderFeasibility> {
  // 1. BOM explosion → required material quantities.
  const bomRows = (await db
    .select({
      materialId: bom.materialId,
      qtyPerUnit: bom.qtyPerUnit,
      code: rawMaterials.code,
      name: rawMaterials.name,
      currentStock: rawMaterials.currentStock,
    })
    .from(bom)
    .innerJoin(rawMaterials, eq(bom.materialId, rawMaterials.id))
    .where(and(eq(bom.tenantId, tenantId), eq(bom.productId, productId)))) as Array<{
    materialId: string;
    qtyPerUnit: string;
    code: string;
    name: string;
    currentStock: string;
  }>;

  // B3-011/B3-018: exact integer arithmetic on quantities (scale to micro-units
  // ×10000) — no float drift on the required/available/gap figures.
  const SCALE = 10000;
  const toMicro = (v: unknown): number => Math.round(Number(v) * SCALE);
  const shortfall: OrderFeasibility['shortfall'] = [];
  for (const r of bomRows) {
    const requiredMicro = toMicro(r.qtyPerUnit) * qtyOrdered;
    const availableMicro = toMicro(r.currentStock);
    if (requiredMicro > availableMicro) {
      shortfall.push({
        materialId: r.materialId,
        code: r.code,
        name: r.name,
        required: requiredMicro / SCALE,
        available: availableMicro / SCALE,
        gap: (requiredMicro - availableMicro) / SCALE,
      });
    }
  }
  const materialOk = shortfall.length === 0;

  // 2. Capacity check — sum of active machines' per-shift capacity vs the days
  //    available before the due date. A rough shop-floor throughput estimate.
  const machines = (await db
    .select({ capacityPerShift: psMachines.capacityPerShift })
    .from(psMachines)
    .where(and(eq(psMachines.tenantId, tenantId), isNull(psMachines.deletedAt)))) as Array<{
    capacityPerShift: string | null;
  }>;

  const perShift = machines.reduce((s, m) => s + Number(m.capacityPerShift ?? 0), 0);
  const perDay = perShift * 3; // 3 shifts/day
  const capacityDaysNeeded = perDay > 0 ? Math.ceil(qtyOrdered / perDay) : null;

  const today = new Date();
  const due = new Date(`${dueDate}T00:00:00Z`);
  const msPerDay = 86_400_000;
  const capacityDaysAvailable = Math.max(0, Math.ceil((due.getTime() - today.getTime()) / msPerDay));
  const capacityOk = capacityDaysNeeded == null ? true : capacityDaysNeeded <= capacityDaysAvailable;

  const feasible = materialOk && capacityOk;
  let reason: string | null = null;
  if (!materialOk) reason = `Material shortfall on ${shortfall.length} item(s)`;
  else if (!capacityOk) reason = `Needs ${capacityDaysNeeded} day(s) of capacity but only ${capacityDaysAvailable} available`;

  return {
    feasible,
    materialOk,
    capacityOk,
    shortfall,
    capacityDaysNeeded,
    capacityDaysAvailable,
    reason,
  };
}

// Phase-C anomaly thresholds (flag, never block).
const STAGING_OVER_TOLERANCE_PCT = 10; // over-production tolerance
const STAGING_RAPID_REPEAT_MIN = 5; // same machine+WO+operator cooldown (minutes)
const STAGING_HIGH_REJECTION_PCT = 20; // rejection % above which we flag

// §3.2 — two-tier capacity decision matrix.
//   soft-warn tier : qty > 1.0x interval ceiling but <= 1.5x  → accept + flag
//   hard-block tier: qty > 1.5x interval ceiling, OR > shift ceiling,
//                    OR > WO remaining allowance            → reject at the edge
const CAPACITY_SOFT_WARN_MULTIPLIER = 1.5;

export interface CapacityCeilings {
  /** A. Elapsed-time window ceiling (primary). */
  intervalCeiling: number | null;
  /** B. Full-shift ceiling (secondary). */
  shiftCeiling: number | null;
  /** C. Work-order remaining balance (tertiary). */
  woRemaining: number | null;
  /** The binding ceiling = min of the three (null when none is computable). */
  effectiveCeiling: number | null;
  /** True when the machine has no cycle-time master data (cannot compute A/B). */
  missingMaster: boolean;
  /** Elapsed minutes used for the interval ceiling (for the audit snapshot). */
  elapsedMinutes: number;
  /** Raw inputs captured for the supervisor calculation snapshot. */
  inputs: Record<string, unknown>;
}

/**
 * §3.2 — Compute the physical capacity ceilings for a submission.
 * Pure calculation; the caller decides soft-warn vs hard-block.
 */
export function computeCapacityCeilings(
  machine: any,
  elapsedMinutesIn: number | null,
  woRemaining: number | null,
): CapacityCeilings {
  const cycleTime = Number(machine?.cycleTimeSeconds ?? 0);
  const cavities = Number(machine?.activeCavities ?? 0);
  const bufferPct = Number(machine?.capacityBufferPct ?? 15);
  const shiftMinutes = Number(machine?.shiftDurationMinutes ?? 480);
  const minElapsed = Number(machine?.minElapsedMinutes ?? 15);

  const missingMaster = !(cycleTime > 0 && cavities > 0);

  // Parts per minute at 100% OEE = cavities / (cycleTime / 60).
  const partsPerMinute = missingMaster ? 0 : (cavities * 60) / cycleTime;

  // A. Elapsed-time window: minutes since the last entry for this machine+date+shift.
  //    Falls back to minElapsed so the first entry after shift start is bounded.
  const elapsedMinutes = Math.max(Number(elapsedMinutesIn ?? minElapsed), minElapsed);
  const intervalCeiling = missingMaster
    ? null
    : Math.floor(partsPerMinute * elapsedMinutes * (1 + bufferPct / 100));

  // B. Full-shift ceiling: the whole shift at 100% OEE (+ buffer).
  const shiftCeiling = missingMaster
    ? null
    : Math.floor(partsPerMinute * shiftMinutes * (1 + bufferPct / 100));

  // C. WO remaining balance (tertiary) — passed in by the caller.
  const wo = woRemaining != null && woRemaining >= 0 ? woRemaining : null;

  const candidates = [intervalCeiling, shiftCeiling, wo].filter(
    (v): v is number => v != null,
  );
  const effectiveCeiling = candidates.length > 0 ? Math.min(...candidates) : null;

  return {
    intervalCeiling,
    shiftCeiling,
    woRemaining: wo,
    effectiveCeiling,
    missingMaster,
    elapsedMinutes,
    inputs: {
      cycleTimeSeconds: cycleTime || null,
      activeCavities: cavities || null,
      capacityBufferPct: bufferPct,
      shiftDurationMinutes: shiftMinutes,
      minElapsedMinutes: minElapsed,
      partsPerMinute: Number(partsPerMinute.toFixed(4)),
      elapsedMinutes,
    },
  };
}

/**
 * Phase-C anomaly checks (§3.1) + §3.2 capacity ceilings. Returns the list of
 * warning flags for a submission. NEVER throws — the entry is always accepted
 * into the queue (the hard-block tier is enforced separately at the edge).
 */
async function computeStagingFlags(
  db: any,
  a: Actor,
  body: z.infer<typeof stagingSubmitSchema>,
): Promise<{ flags: string[]; capacity: CapacityCeilings | null }> {
  const flags: string[] = [];
  const good = Number(body.goodQty);
  const rejected = Number(body.rejectedQty);

  // 1. Over-production: approved + pending + new > target (+ tolerance).
  if (body.scheduleEntryId) {
    const [entry] = await db
      .select()
      .from(scheduleEntries)
      .where(
        and(
          eq(scheduleEntries.tenantId, a.tenantId),
          eq(scheduleEntries.id, body.scheduleEntryId),
        ),
      )
      .limit(1);
    if (entry) {
      const planned = Number(entry.plannedQty ?? 0);
      const produced = Number(entry.producedQty ?? 0);
      const [pendingAgg] = await db
        .select({ total: sql`COALESCE(SUM(${productionStaging.goodQty}), 0)` })
        .from(productionStaging)
        .where(
          and(
            eq(productionStaging.tenantId, a.tenantId),
            eq(productionStaging.scheduleEntryId, body.scheduleEntryId),
            eq(productionStaging.status, 'pending'),
          ),
        );
      const pending = Number(pendingAgg?.total ?? 0);
      const projected = produced + pending + good;
      if (planned > 0 && projected > planned * (1 + STAGING_OVER_TOLERANCE_PCT / 100)) {
        flags.push('over_production');
      }
    }
  }

  // 2. Impossible output rate: exceeds machine capacity_per_shift since last entry.
  const [machine] = await db
    .select()
    .from(psMachines)
    .where(and(eq(psMachines.tenantId, a.tenantId), eq(psMachines.id, body.machineId)))
    .limit(1);
  if (machine) {
    const capacity = Number(machine.capacityPerShift ?? 0);
    if (capacity > 0 && good > capacity) flags.push('impossible_rate');
  }

  // 3. Rapid repeat / double-entry: same machine+WO+operator within cooldown.
  const since = new Date(Date.now() - STAGING_RAPID_REPEAT_MIN * 60_000);
  const [recent] = await db
    .select({ id: productionStaging.id })
    .from(productionStaging)
    .where(
      and(
        eq(productionStaging.tenantId, a.tenantId),
        eq(productionStaging.machineId, body.machineId),
        eq(productionStaging.operatorName, body.operatorName),
        eq(productionStaging.date, body.date),
        eq(productionStaging.shift, body.shift),
        sql`${productionStaging.submittedAt} >= ${since}`,
      ),
    )
    .limit(1);
  if (recent) flags.push('rapid_repeat');

  // 4. High rejection spike: rejection % above the normal scrap threshold.
  const total = good + rejected;
  if (total > 0 && (rejected / total) * 100 > STAGING_HIGH_REJECTION_PCT) {
    flags.push('high_rejection');
  }

  // 5. §3.2 — Physical capacity ceilings (elapsed window / full shift / WO balance).
  //    Elapsed minutes = time since the last entry for this machine+date+shift.
  const [lastEntry] = await db
    .select({ submittedAt: productionStaging.submittedAt })
    .from(productionStaging)
    .where(
      and(
        eq(productionStaging.tenantId, a.tenantId),
        eq(productionStaging.machineId, body.machineId),
        eq(productionStaging.date, body.date),
        eq(productionStaging.shift, body.shift),
      ),
    )
    .orderBy(sql`${productionStaging.submittedAt} DESC`)
    .limit(1);
  const elapsedMinutes = lastEntry?.submittedAt
    ? Math.max(0, (Date.now() - new Date(lastEntry.submittedAt).getTime()) / 60_000)
    : null;

  // WO remaining balance (tertiary ceiling) — only when a WO is linked.
  let woRemaining: number | null = null;
  if (body.workOrderId) {
    const [wo] = await db
      .select()
      .from(psSalesOrders)
      .where(and(eq(psSalesOrders.tenantId, a.tenantId), eq(psSalesOrders.id, body.workOrderId)))
      .limit(1);
    if (wo) {
      const ordered = Number(wo.orderedQty ?? wo.qty ?? 0);
      const done = Number(wo.producedQty ?? 0);
      if (ordered > 0) woRemaining = Math.max(0, ordered - done);
    }
  }

  const capacity = machine
    ? computeCapacityCeilings(machine, elapsedMinutes, woRemaining)
    : null;

  if (capacity) {
    if (capacity.missingMaster) {
      flags.push('missing_cycle_time_master');
    } else if (capacity.effectiveCeiling != null) {
      const combined = good + rejected; // capacity is checked against good + reject
      if (combined > capacity.effectiveCeiling) {
        // Soft-warn tier: within 1.5x the interval ceiling → flag, still accept.
        const softLimit = capacity.intervalCeiling != null
          ? capacity.intervalCeiling * CAPACITY_SOFT_WARN_MULTIPLIER
          : capacity.effectiveCeiling;
        if (combined <= softLimit) {
          flags.push('exceeds_cycle_rate');
        }
        // Hard-block tier is enforced by the caller (submitStaging) — it never
        // reaches the queue, so no flag is needed here.
      }
    }
    // Cavity-multiple mismatch: good qty is not a whole multiple of active cavities.
    if (
      !capacity.missingMaster &&
      Number(machine?.activeCavities ?? 0) > 1 &&
      good > 0 &&
      good % Number(machine.activeCavities) !== 0
    ) {
      flags.push('cavity_multiple_mismatch');
    }
  }

  return { flags, capacity };
}

// ---------------------------------------------------------------------------
// Role → landing route + FAB default (P2.1, plan §6 "Role-based defaults")
// ---------------------------------------------------------------------------
const ROLE_LANDING: Record<string, { landing: string; fab: string | null }> = {
  operator: { landing: '/production-scheduling/machines', fab: 'machine_down' },
  supervisor: { landing: '/production-scheduling/checklist', fab: 'machine_down' },
  production_manager: { landing: '/production-scheduling/tower', fab: null },
  sales: { landing: '/production-scheduling/demand', fab: 'order_change' },
  rm_store: { landing: '/production-scheduling/store', fab: 'material_short' },
  plant_head: { landing: '/production-scheduling/pulse', fab: null },
};

function resolveRoleLanding(roles: string[]): { landing: string; fab: string | null } {
  for (const r of roles) {
    if (ROLE_LANDING[r]) return ROLE_LANDING[r];
  }
  // Everyone can VIEW all panels; default to the pulse home.
  return { landing: '/production-scheduling/pulse', fab: null };
}

// ---------------------------------------------------------------------------
// Issues app
// ---------------------------------------------------------------------------
function buildIssuesApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/issues', guard('read', 'Issue'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const rows = await tx(a, (db) =>
        listIssues(db, a.tenantId, {
          status: q.status,
          severity: q.severity,
          dept: q.dept,
          limit: q.limit ? Number(q.limit) : undefined,
        }),
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    })
    .get('/issues/:id', guard('read', 'Issue'), async (c) => {
      const a = c.get('actor') as Actor;
      const detail = await tx(a, (db) => getIssueDetail(db, a.tenantId, c.req.param('id')));
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: detail });
    })
    // Tier 2 — idempotent + outbox. `?preview=true` returns the impact preview
    // WITHOUT committing (acceptance test #4).
    .post(
      '/issues',
      guard('create', 'Issue'),
      idempotencyMiddleware(),
      zValidator('json', issueInputSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof issueInputSchema>;
        const preview = c.req.query('preview') === 'true';

        const input: IssueInput = {
          dept: body.dept,
          category: body.category,
          title: body.title,
          severity: body.severity,
          machineId: body.machineId ?? null,
          orderId: body.orderId ?? null,
          materialId: body.materialId ?? null,
          eta: body.eta ?? null,
          assignedTo: body.assignedTo ?? null,
        };

        if (preview) {
          const impacts = await tx(a, (db) => computeImpacts(db, a.tenantId, input, body.date, body.shift), true);
          return c.json({ data: { preview: true, impacts } });
        }

        const result = await tx(a, async (db) => {
          const out = await createIssue(db, a, input, body.date, body.shift);
          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_issues',
            entityId: out.issue.id,
            action: 'create',
            performedBy: a.userId,
            newValues: { category: out.issue.category, severity: out.issue.severity },
          });
          return out;
        });
        return c.json({ data: result }, 201);
      },
    )
    .patch(
      '/issues/:id',
      guard('update', 'Issue'),
      idempotencyMiddleware(),
      zValidator('json', issueStatusSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof issueStatusSchema>;
        const updated = await tx(a, (db) =>
          updateIssueStatus(db, a, c.req.param('id'), body.status, body.note),
        );
        return c.json({ data: updated });
      },
    )
    .post(
      '/issues/:id/updates',
      guard('update', 'Issue'),
      idempotencyMiddleware(),
      zValidator('json', issueUpdateSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof issueUpdateSchema>;
        const row = await tx(a, (db) => addIssueUpdate(db, a, c.req.param('id'), body));
        return c.json({ data: row }, 201);
      },
    );
}

// ---------------------------------------------------------------------------
// QR + machine lookup app (Screen 3 landing)
// ---------------------------------------------------------------------------
function buildQrApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/qr/:token', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const machine = await tx(a, (db) => resolveQrToken(db, a.tenantId, c.req.param('token')), true);
      if (!machine) throw new AppError(404, 'NOT_FOUND', 'Unknown QR token');
      return c.json({ data: machine });
    })
    .get('/machines', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const rows = await tx(
        a,
        (db) => {
          const conds: any[] = [eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)];
          if (q.group) conds.push(eq(psMachines.groupId, q.group));
          return db
            .select()
            .from(psMachines)
            .where(and(...conds))
            .limit(Math.min(Number(q.limit ?? 200), 500));
        },
        true,
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    })
    .get('/machine-groups', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const rows = await tx(
        a,
        (db) => db.select().from(machineGroups).where(eq(machineGroups.tenantId, a.tenantId)),
        true,
      );
      return c.json({ data: rows });
    })
    // Machine-scoped item dropdown (kiosk). Returns ONLY the products this
    // machine can produce — resolved from `productCapability` (explicit SKUs)
    // and, as a fallback, from products that have a BOM (so a freshly seeded
    // machine still offers a sensible list). This is the "item dropdown from
    // BOM based machine" requirement: the operator never sees an item the
    // machine cannot make.
    .get('/machines/:id/items', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const machineId = c.req.param('id');
      const rows = await tx(
        a,
        async (db) => {
          const [machine] = await db
            .select()
            .from(psMachines)
            .where(
              and(
                eq(psMachines.tenantId, a.tenantId),
                eq(psMachines.id, machineId),
                isNull(psMachines.deletedAt),
              ),
            )
            .limit(1);
          if (!machine) throw new AppError(404, 'NOT_FOUND', 'Unknown machine');

          const capability: string[] = Array.isArray(machine.productCapability)
            ? machine.productCapability
            : [];

          // Products the machine is explicitly capable of (by SKU).
          const allProducts = await db
            .select()
            .from(products)
            .where(eq(products.tenantId, a.tenantId));

          const capable = capability.length
            ? allProducts.filter((p: any) => capability.includes(p.sku))
            : [];

          // Fallback: any product that has at least one BOM line (i.e. is
          // actually manufacturable) — keeps the kiosk usable when capability
          // is not yet configured.
          if (capable.length === 0) {
            const bomRows = await db
              .select({ productId: bom.productId })
              .from(bom)
              .where(eq(bom.tenantId, a.tenantId));
            const withBom = new Set(bomRows.map((r: any) => r.productId));
            return allProducts.filter((p: any) => withBom.has(p.id));
          }
          return capable;
        },
        true,
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    });
}

// ---------------------------------------------------------------------------
// Kiosk production input app (Screen 2) — Tier 2 (idempotent + outbox)
// ---------------------------------------------------------------------------
function buildProductionEntryApp() {
  return new Hono<{ Variables: { actor: Actor } }>().post(
    '/production-entries',
    guard('create', 'ScheduleEntry'),
    idempotencyMiddleware(),
    zValidator('json', productionEntrySchema as any),
    async (c) => {
      const a = c.get('actor') as Actor;
      const body = c.req.valid('json' as never) as z.infer<typeof productionEntrySchema>;

      const result = await tx(a, async (db) => {
        // Upsert the machine-day entry for (machine, date, shift). The kiosk
        // reports against the live entry; if none exists we create a running
        // one so the operator's input is never lost.
        const [existing] = await db
          .select()
          .from(scheduleEntries)
          .where(
            and(
              eq(scheduleEntries.tenantId, a.tenantId),
              eq(scheduleEntries.machineId, body.machineId),
              eq(scheduleEntries.date, body.date),
              eq(scheduleEntries.shift, body.shift),
            ),
          )
          .limit(1);

        const produced = String(body.producedQty);
        const rejected = String(body.rejectedQty);

        let entry: any;
        if (existing) {
          const [updated] = await db
            .update(scheduleEntries)
            .set({
              producedQty: produced,
              rejectedQty: rejected,
              status: 'running',
              updatedAt: new Date(),
            })
            .where(eq(scheduleEntries.id, existing.id))
            .returning();
          entry = updated;
        } else {
          // Audit finding P8.1-S2: this previously set `plannedQty = produced`,
          // which made every unplanned kiosk entry read as 100% complete on the
          // progress bar. An entry created without a plan is genuinely unplanned
          // (planned 0) — the planner owns `plannedQty` via /planning/generate.
          const [inserted] = await db
            .insert(scheduleEntries)
            .values({
              tenantId: a.tenantId,
              machineId: body.machineId,
              productId: body.productId,
              date: body.date,
              shift: body.shift,
              plannedQty: '0',
              producedQty: produced,
              rejectedQty: rejected,
              status: 'running',
              source: 'manual',
            })
            .returning();
          entry = inserted;
        }

        // Transactional outbox (§1P.3) — the SSE fan-out + analytics consume
        // this in the SAME transaction as the write.
        await enqueueOutbox(db, a, {
          eventType: 'PRODUCTION_UPDATED',
          aggregateId: entry.id,
          payload: {
            entryId: entry.id,
            machineId: body.machineId,
            productId: body.productId,
            date: body.date,
            shift: body.shift,
            operatorName: body.operatorName,
            producedQty: body.producedQty,
            rejectedQty: body.rejectedQty,
            downtimeMinutes: body.downtimeMinutes,
            downtimeReason: body.downtimeReason ?? null,
            rejectionReason: body.rejectionReason ?? null,
          },
        });

        await writeAudit(db, {
          tenantId: a.tenantId,
          entityType: 'ps_schedule_entries',
          entityId: entry.id,
          action: existing ? 'update' : 'create',
          performedBy: a.userId,
          newValues: {
            operatorName: body.operatorName,
            producedQty: body.producedQty,
            rejectedQty: body.rejectedQty,
            downtimeMinutes: body.downtimeMinutes,
          },
        });

        return entry;
      });

      return c.json({ data: result }, 201);
    },
  );
}

// ---------------------------------------------------------------------------
// Pulse home app (Screen 2) — Tier 3 read, ONE aggregated query (§1L Rule #33)
// ---------------------------------------------------------------------------
function buildPulseApp() {
  return new Hono<{ Variables: { actor: Actor } }>().get(
    '/pulse',
    guard('read', 'Machine'),
    async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);
      const shift = q.shift ?? 'A';

      const data = await tx(
        a,
        async (db) => {
          // ONE query: every machine + its day-status + its entry for the shift.
          const machines = await db
            .select()
            .from(psMachines)
            .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)));

          const statuses = await db
            .select()
            .from(machineDayStatus)
            .where(
              and(
                eq(machineDayStatus.tenantId, a.tenantId),
                eq(machineDayStatus.date, date),
                eq(machineDayStatus.shift, shift),
              ),
            );

          const entries = await db
            .select()
            .from(scheduleEntries)
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.date, date),
                eq(scheduleEntries.shift, shift),
              ),
            );

          const statusByMachine = new Map<string, any>();
          for (const s of statuses) statusByMachine.set(s.machineId, s);
          const entryByMachine = new Map<string, any>();
          for (const e of entries) entryByMachine.set(e.machineId, e);

          const counts: Record<string, number> = {
            running: 0,
            confirmed: 0,
            assumed: 0,
            down: 0,
            maintenance: 0,
            idle: 0,
          };
          let plannedTotal = 0;
          let producedTotal = 0;
          const needsAttention: any[] = [];

          for (const m of machines) {
            const st = statusByMachine.get(m.id);
            const en = entryByMachine.get(m.id);
            const status = st?.status ?? 'assumed';
            counts[status] = (counts[status] ?? 0) + 1;

            const planned = Number(en?.plannedQty ?? 0);
            const produced = Number(en?.producedQty ?? 0);
            plannedTotal += planned;
            producedTotal += produced;

            // "NEEDS ATTENTION": down, or behind pace (< 50% with a plan).
            const behind = planned > 0 && produced / planned < 0.5;
            if (status === 'down' || status === 'maintenance' || behind) {
              needsAttention.push({
                machineId: m.id,
                code: m.code,
                name: m.name,
                status,
                plannedQty: planned,
                producedQty: produced,
                reason: status === 'down' ? 'Machine down' : behind ? 'Behind pace' : 'Maintenance',
              });
            }
          }

          return {
            date,
            shift,
            counts,
            hero: {
              plannedTotal,
              producedTotal,
              pct: plannedTotal > 0 ? Math.round((producedTotal / plannedTotal) * 100) : 0,
            },
            needsAttention: needsAttention.slice(0, 50),
            machineCount: machines.length,
          };
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data });
    },
  );
}

// ---------------------------------------------------------------------------
// Machine finder + detail app (Screen 3) — Tier 3 reads
// ---------------------------------------------------------------------------
function buildMachineFinderApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // Finder: fuzzy-ish search + group/status filters, paginated (§1L Rule #33).
    .get('/machines/search', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);
      const shift = q.shift ?? 'A';
      const limit = Math.min(Number(q.limit ?? 50), 200);
      const offset = Math.max(Number(q.offset ?? 0), 0);
      const term = (q.q ?? '').trim().toLowerCase();

      const rows = await tx(
        a,
        async (db) => {
          const conds: any[] = [eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)];
          if (q.group) conds.push(eq(psMachines.groupId, q.group));

          const machines = await db
            .select()
            .from(psMachines)
            .where(and(...conds));

          const statuses = await db
            .select()
            .from(machineDayStatus)
            .where(
              and(
                eq(machineDayStatus.tenantId, a.tenantId),
                eq(machineDayStatus.date, date),
                eq(machineDayStatus.shift, shift),
              ),
            );
          const statusByMachine = new Map<string, any>();
          for (const s of statuses) statusByMachine.set(s.machineId, s);

          let filtered = machines.map((m: any) => ({
            ...m,
            dayStatus: statusByMachine.get(m.id)?.status ?? 'assumed',
          }));

          if (term) {
            filtered = filtered.filter(
              (m: any) =>
                m.code.toLowerCase().includes(term) || m.name.toLowerCase().includes(term),
            );
          }
          if (q.status) {
            filtered = filtered.filter((m: any) => m.dayStatus === q.status);
          }

          return { total: filtered.length, rows: filtered.slice(offset, offset + limit) };
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    })
    // Detail: fixed anatomy — machine + day status + today's entry + BOM items.
    .get('/machines/:code/day', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const code = c.req.param('code');
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);
      const shift = q.shift ?? 'A';

      const data = await tx(
        a,
        async (db) => {
          const [machine] = await db
            .select()
            .from(psMachines)
            .where(
              and(
                eq(psMachines.tenantId, a.tenantId),
                eq(psMachines.code, code),
                isNull(psMachines.deletedAt),
              ),
            )
            .limit(1);
          if (!machine) throw new AppError(404, 'NOT_FOUND', 'Unknown machine');

          const [dayStatus] = await db
            .select()
            .from(machineDayStatus)
            .where(
              and(
                eq(machineDayStatus.tenantId, a.tenantId),
                eq(machineDayStatus.machineId, machine.id),
                eq(machineDayStatus.date, date),
                eq(machineDayStatus.shift, shift),
              ),
            )
            .limit(1);

          const [entry] = await db
            .select()
            .from(scheduleEntries)
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.machineId, machine.id),
                eq(scheduleEntries.date, date),
                eq(scheduleEntries.shift, shift),
              ),
            )
            .limit(1);

          return {
            machine,
            dayStatus: dayStatus ?? { status: 'assumed', source: 'auto_carry' },
            entry: entry ?? null,
          };
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data });
    });
}

// ---------------------------------------------------------------------------
// Machine status app (Screen 3 / checklist) — Tier 1 (idem + outbox)
// ---------------------------------------------------------------------------
function buildMachineStatusApp() {
  return new Hono<{ Variables: { actor: Actor } }>().post(
    '/machines/:id/status',
    guard('update', 'Machine'),
    idempotencyMiddleware(),
    zValidator('json', machineStatusSchema as any),
    async (c) => {
      const a = c.get('actor') as Actor;
      const machineId = c.req.param('id');
      const body = c.req.valid('json' as never) as z.infer<typeof machineStatusSchema>;

      const result = await tx(a, async (db) => {
        const [machine] = await db
          .select()
          .from(psMachines)
          .where(
            and(
              eq(psMachines.tenantId, a.tenantId),
              eq(psMachines.id, machineId),
              isNull(psMachines.deletedAt),
            ),
          )
          .limit(1);
        if (!machine) throw new AppError(404, 'NOT_FOUND', 'Unknown machine');

        const [existing] = await db
          .select()
          .from(machineDayStatus)
          .where(
            and(
              eq(machineDayStatus.tenantId, a.tenantId),
              eq(machineDayStatus.machineId, machineId),
              eq(machineDayStatus.date, body.date),
              eq(machineDayStatus.shift, body.shift),
            ),
          )
          .limit(1);

        const now = new Date();
        let row: any;
        if (existing) {
          const [updated] = await db
            .update(machineDayStatus)
            .set({
              status: body.status,
              confirmedBy: a.userId,
              confirmedAt: now,
              source: 'manual',
              issueId: body.issueId ?? existing.issueId ?? null,
              updatedAt: now,
            })
            .where(eq(machineDayStatus.id, existing.id))
            .returning();
          row = updated;
        } else {
          const [inserted] = await db
            .insert(machineDayStatus)
            .values({
              tenantId: a.tenantId,
              machineId,
              date: body.date,
              shift: body.shift,
              status: body.status,
              confirmedBy: a.userId,
              confirmedAt: now,
              source: 'manual',
              issueId: body.issueId ?? null,
            })
            .returning();
          row = inserted;
        }

        // Transactional outbox (§1P.3) — same tx as the write.
        await enqueueOutbox(db, a, {
          eventType: 'MACHINE_STATUS_CHANGED',
          aggregateId: row.id,
          payload: {
            machineId,
            code: machine.code,
            date: body.date,
            shift: body.shift,
            status: body.status,
            previousStatus: existing?.status ?? null,
            note: body.note ?? null,
          },
        });

        await writeAudit(db, {
          tenantId: a.tenantId,
          entityType: 'ps_machine_day_status',
          entityId: row.id,
          action: existing ? 'update' : 'create',
          performedBy: a.userId,
          oldValues: existing ? { status: existing.status } : undefined,
          newValues: { status: body.status, note: body.note ?? null },
        });

        return row;
      });

      return c.json({ data: result }, 201);
    },
  );
}

// ---------------------------------------------------------------------------
// Qty heartbeat app (Screen 2/3) — Tier 1 (idem + outbox)
// ONE action, FOUR effects, ONE transaction (§8 acceptance test #5):
//   1. advance the schedule entry (progress bar)
//   2. update ps_sales_orders.qty_produced
//   3. deduct BOM materials (append-only ledger + cached current_stock)
//   4. confirm the machine running
// ---------------------------------------------------------------------------
function buildQtyHeartbeatApp() {
  return new Hono<{ Variables: { actor: Actor } }>().post(
    '/schedule/:entryId/production',
    guard('update', 'ScheduleEntry'),
    idempotencyMiddleware(),
    zValidator('json', qtyHeartbeatSchema as any),
    async (c) => {
      const a = c.get('actor') as Actor;
      const entryId = c.req.param('entryId');
      const body = c.req.valid('json' as never) as z.infer<typeof qtyHeartbeatSchema>;

      const result = await tx(a, async (db) => {
        const [entry] = await db
          .select()
          .from(scheduleEntries)
          .where(
            and(eq(scheduleEntries.tenantId, a.tenantId), eq(scheduleEntries.id, entryId)),
          )
          .limit(1);
        if (!entry) throw new AppError(404, 'NOT_FOUND', 'Unknown schedule entry');

        const produced = String(body.producedQty);
        const rejected = String(body.rejectedQty);

        // The heartbeat is a *cumulative* reading for the entry (the operator
        // re-states the running total), so the entry is SET while the order and
        // the material ledger must move by the DELTA only. Without this, a second
        // heartbeat for the same entry double-counts the order and double-deducts
        // BOM materials (audit finding P8.1-M1/M2).
        const prevProduced = Number(entry.producedQty ?? 0);
        const deltaProduced = body.producedQty - prevProduced;

        // Effect 1 — advance the entry (progress bar).
        const [updatedEntry] = await db
          .update(scheduleEntries)
          .set({
            producedQty: produced,
            rejectedQty: rejected,
            status: 'running',
            updatedAt: new Date(),
          })
          .where(eq(scheduleEntries.id, entryId))
          .returning();

        // Effect 2 — update the sales order's produced qty (if linked) by the delta.
        if (entry.orderId && deltaProduced !== 0) {
          const [order] = await db
            .select()
            .from(psSalesOrders)
            .where(
              and(eq(psSalesOrders.tenantId, a.tenantId), eq(psSalesOrders.id, entry.orderId)),
            )
            .limit(1);
          if (order) {
            const nextProduced = String(Number(order.qtyProduced ?? 0) + deltaProduced);
            await db
              .update(psSalesOrders)
              .set({ qtyProduced: nextProduced, updatedAt: new Date() })
              .where(eq(psSalesOrders.id, order.id));
          }
        }

        // Effect 3 — deduct BOM materials (append-only ledger + cached stock) by the delta.
        const bomLines = await db
          .select()
          .from(bom)
          .where(and(eq(bom.tenantId, a.tenantId), eq(bom.productId, entry.productId)));

        for (const line of bomLines) {
          const consumed = Number(line.qtyPerUnit) * deltaProduced;
          if (consumed <= 0) continue;

          await db.insert(materialTransactions).values({
            tenantId: a.tenantId,
            materialId: line.materialId,
            type: 'consumption',
            qty: String(-consumed),
            machineId: entry.machineId,
            scheduleId: entryId,
            refDoc: `HEARTBEAT:${entryId}`,
            createdBy: a.userId,
          });

          const [mat] = await db
            .select()
            .from(rawMaterials)
            .where(
              and(eq(rawMaterials.tenantId, a.tenantId), eq(rawMaterials.id, line.materialId)),
            )
            .limit(1);
          if (mat) {
            const nextStock = String(Number(mat.currentStock ?? 0) - consumed);
            await db
              .update(rawMaterials)
              .set({ currentStock: nextStock, updatedAt: new Date() })
              .where(eq(rawMaterials.id, mat.id));
          }
        }

        // Effect 4 — confirm the machine running.
        const [existingStatus] = await db
          .select()
          .from(machineDayStatus)
          .where(
            and(
              eq(machineDayStatus.tenantId, a.tenantId),
              eq(machineDayStatus.machineId, entry.machineId),
              eq(machineDayStatus.date, entry.date),
              eq(machineDayStatus.shift, entry.shift),
            ),
          )
          .limit(1);
        const now = new Date();
        if (existingStatus) {
          await db
            .update(machineDayStatus)
            .set({
              status: 'confirmed',
              confirmedBy: a.userId,
              confirmedAt: now,
              source: 'qty_heartbeat',
              updatedAt: now,
            })
            .where(eq(machineDayStatus.id, existingStatus.id));
        } else {
          await db.insert(machineDayStatus).values({
            tenantId: a.tenantId,
            machineId: entry.machineId,
            date: entry.date,
            shift: entry.shift,
            status: 'confirmed',
            confirmedBy: a.userId,
            confirmedAt: now,
            source: 'qty_heartbeat',
          });
        }

        // Transactional outbox (§1P.3) — same tx as all four effects.
        await enqueueOutbox(db, a, {
          eventType: 'PRODUCTION_UPDATED',
          aggregateId: entryId,
          payload: {
            entryId,
            machineId: entry.machineId,
            productId: entry.productId,
            orderId: entry.orderId ?? null,
            date: entry.date,
            shift: entry.shift,
            operatorName: body.operatorName,
            producedQty: body.producedQty,
            rejectedQty: body.rejectedQty,
            materialsConsumed: bomLines.length,
          },
        });

        await writeAudit(db, {
          tenantId: a.tenantId,
          entityType: 'ps_schedule_entries',
          entityId: entryId,
          action: 'update',
          performedBy: a.userId,
          oldValues: { producedQty: entry.producedQty, rejectedQty: entry.rejectedQty },
          newValues: {
            producedQty: body.producedQty,
            rejectedQty: body.rejectedQty,
            operatorName: body.operatorName,
          },
        });

        return updatedEntry;
      });

      return c.json({ data: result }, 201);
    },
  );
}

// ---------------------------------------------------------------------------
// Shift checklist app (Screen 4) — Tier 3 read + Tier 1 bulk-confirm
//   GET  /shift/checklist?date&shift  — assumed / down / needs-check sections
//   POST /machines/bulk-confirm       — confirm many machines in ONE tx
// ---------------------------------------------------------------------------
function buildShiftChecklistApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .get('/shift/checklist', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const date = String(c.req.query('date') ?? '');
      const shift = String(c.req.query('shift') ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !shift) {
        throw new AppError(400, 'BAD_REQUEST', 'date (YYYY-MM-DD) and shift are required');
      }

      const data = await tx(a, async (db) => {
        const machines = await db
          .select()
          .from(psMachines)
          .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)));

        const statuses = await db
          .select()
          .from(machineDayStatus)
          .where(
            and(
              eq(machineDayStatus.tenantId, a.tenantId),
              eq(machineDayStatus.date, date),
              eq(machineDayStatus.shift, shift),
            ),
          );

        const entries = await db
          .select()
          .from(scheduleEntries)
          .where(
            and(
              eq(scheduleEntries.tenantId, a.tenantId),
              eq(scheduleEntries.date, date),
              eq(scheduleEntries.shift, shift),
            ),
          );

        const statusByMachine = new Map<string, any>();
        for (const s of statuses) statusByMachine.set(s.machineId, s);
        const entryByMachine = new Map<string, any>();
        for (const e of entries) entryByMachine.set(e.machineId, e);

        const rows = machines.map((m: any) => {
          const s = statusByMachine.get(m.id);
          const e = entryByMachine.get(m.id);
          return {
            machineId: m.id,
            code: m.code,
            name: m.name,
            groupId: m.groupId,
            status: s?.status ?? 'assumed',
            source: s?.source ?? 'auto_carry',
            plannedQty: Number(e?.plannedQty ?? 0),
            producedQty: Number(e?.producedQty ?? 0),
            hasEntry: Boolean(e),
          };
        });

        // Sections the supervisor works through, in priority order.
        const assumed = rows.filter((r: any) => r.status === 'assumed');
        const down = rows.filter((r: any) => r.status === 'down');
        const maintenance = rows.filter((r: any) => r.status === 'maintenance');
        // "needs check" = has an entry but nothing produced yet this shift.
        const needsCheck = rows.filter(
          (r: any) => r.hasEntry && r.producedQty === 0 && r.status !== 'down',
        );

        return {
          date,
          shift,
          total: rows.length,
          counts: {
            assumed: assumed.length,
            down: down.length,
            maintenance: maintenance.length,
            needsCheck: needsCheck.length,
          },
          sections: { assumed, down, maintenance, needsCheck },
        };
      });

      c.header('Cache-Control', 'no-store');
      return c.json({ data });
    })
    .post(
      '/machines/bulk-confirm',
      guard('update', 'Machine'),
      idempotencyMiddleware(),
      zValidator('json', bulkConfirmSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof bulkConfirmSchema>;

        const result = await tx(a, async (db) => {
          const now = new Date();
          const confirmed: any[] = [];
          for (const machineId of body.machineIds) {
            const [machine] = await db
              .select()
              .from(psMachines)
              .where(
                and(
                  eq(psMachines.tenantId, a.tenantId),
                  eq(psMachines.id, machineId),
                  isNull(psMachines.deletedAt),
                ),
              )
              .limit(1);
            if (!machine) continue;

            const [existing] = await db
              .select()
              .from(machineDayStatus)
              .where(
                and(
                  eq(machineDayStatus.tenantId, a.tenantId),
                  eq(machineDayStatus.machineId, machineId),
                  eq(machineDayStatus.date, body.date),
                  eq(machineDayStatus.shift, body.shift),
                ),
              )
              .limit(1);

            let row: any;
            if (existing) {
              const [updated] = await db
                .update(machineDayStatus)
                .set({
                  status: body.status,
                  confirmedBy: a.userId,
                  confirmedAt: now,
                  source: 'manual',
                  updatedAt: now,
                })
                .where(eq(machineDayStatus.id, existing.id))
                .returning();
              row = updated;
            } else {
              const [inserted] = await db
                .insert(machineDayStatus)
                .values({
                  tenantId: a.tenantId,
                  machineId,
                  date: body.date,
                  shift: body.shift,
                  status: body.status,
                  confirmedBy: a.userId,
                  confirmedAt: now,
                  source: 'manual',
                })
                .returning();
              row = inserted;
            }

            await enqueueOutbox(db, a, {
              eventType: 'MACHINE_STATUS_CHANGED',
              aggregateId: row.id,
              payload: {
                machineId,
                code: machine.code,
                date: body.date,
                shift: body.shift,
                status: body.status,
                previousStatus: existing?.status ?? null,
                batch: true,
              },
            });

            confirmed.push({ machineId, code: machine.code, status: body.status });
          }

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_machine_day_status',
            entityId: body.date,
            action: 'bulk_confirm',
            performedBy: a.userId,
            newValues: { count: confirmed.length, status: body.status, shift: body.shift },
          });

          return confirmed;
        });

        return c.json({ data: { confirmed: result.length, rows: result } }, 201);
      },
    );
}

// ---------------------------------------------------------------------------
// Shift cron app (Phase 4c) — auto-carry + cutoff auto-confirm
//   POST /shift/auto-carry   — seed today's machine-day rows as 'assumed'
//   POST /shift/cutoff       — lock unconfirmed machines as 'assumed' (auto_cutoff)
// Both are idempotent by (machine, date, shift) and safe to re-run.
// ---------------------------------------------------------------------------
function buildShiftCronApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    .post('/shift/auto-carry', guard('update', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const date = String(c.req.query('date') ?? '');
      const shift = String(c.req.query('shift') ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !shift) {
        throw new AppError(400, 'BAD_REQUEST', 'date (YYYY-MM-DD) and shift are required');
      }

      const carried = await tx(a, async (db) => {
        const machines = await db
          .select()
          .from(psMachines)
          .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)));

        const existing = await db
          .select()
          .from(machineDayStatus)
          .where(
            and(
              eq(machineDayStatus.tenantId, a.tenantId),
              eq(machineDayStatus.date, date),
              eq(machineDayStatus.shift, shift),
            ),
          );
        const have = new Set(existing.map((r: any) => r.machineId));

        const toInsert = machines
          .filter((m: any) => !have.has(m.id))
          .map((m: any) => ({
            tenantId: a.tenantId,
            machineId: m.id,
            date,
            shift,
            status: 'assumed',
            source: 'auto_carry',
          }));

        if (toInsert.length > 0) {
          await db.insert(machineDayStatus).values(toInsert);
        }
        return toInsert.length;
      });

      return c.json({ data: { carried, date, shift } }, 201);
    })
    .post('/shift/cutoff', guard('update', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const date = String(c.req.query('date') ?? '');
      const shift = String(c.req.query('shift') ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !shift) {
        throw new AppError(400, 'BAD_REQUEST', 'date (YYYY-MM-DD) and shift are required');
      }

      const locked = await tx(a, async (db) => {
        const now = new Date();
        // Any machine still 'assumed' at cutoff is locked as assumed (auto_cutoff).
        const rows = await db
          .update(machineDayStatus)
          .set({ source: 'auto_cutoff', updatedAt: now })
          .where(
            and(
              eq(machineDayStatus.tenantId, a.tenantId),
              eq(machineDayStatus.date, date),
              eq(machineDayStatus.shift, shift),
              eq(machineDayStatus.status, 'assumed'),
            ),
          )
          .returning();

        for (const row of rows) {
          await enqueueOutbox(db, a, {
            eventType: 'MACHINE_STATUS_CHANGED',
            aggregateId: row.id,
            payload: {
              machineId: row.machineId,
              date,
              shift,
              status: 'assumed',
              source: 'auto_cutoff',
            },
          });
        }
        return rows.length;
      });

      return c.json({ data: { locked, date, shift } }, 201);
    });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// §3.1 — Operator QR Scan (Staging Queue) & Supervisor Batch Approval
// ---------------------------------------------------------------------------
// The Golden Rule: an unapproved operator submission NEVER touches the live
// ledger. Operator input lands in `ps_production_staging` with status `pending`;
// a supervisor reviews and batch-approves before anything is committed.
//
// Reliability: Tier 2 for submit/reject (idempotent + outbox); Tier 1 for
// approve/bulk-approve (idempotent + outbox + all-or-nothing ledger commit).
function buildStagingApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- Phase B: operator capture → Pending Staging Queue (Tier 2) ----------
    .post(
      '/production/staging',
      guard('create', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', stagingSubmitSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof stagingSubmitSchema>;
        const idemKey = c.req.header('Idempotency-Key') ?? `stg-${crypto.randomUUID()}`;

        const result = await tx(a, async (db) => {
          // §3.2 — compute anomaly flags + capacity ceilings (flag, never block
          // at this layer; the hard-block tier is enforced just below).
          const { flags, capacity } = await computeStagingFlags(db, a, body);

          // §3.2 hard-block tier: > 1.5x interval ceiling, OR > shift ceiling,
          // OR > WO remaining allowance → reject at the edge (never queued).
          if (capacity && !capacity.missingMaster && capacity.effectiveCeiling != null) {
            const combined = Number(body.goodQty) + Number(body.rejectedQty);
            const softLimit =
              capacity.intervalCeiling != null
                ? capacity.intervalCeiling * CAPACITY_SOFT_WARN_MULTIPLIER
                : capacity.effectiveCeiling;
            if (combined > softLimit) {
              throw new AppError(
                422,
                'CAPACITY_EXCEEDED',
                `Quantity ${combined} exceeds the physical capacity ceiling (${capacity.effectiveCeiling}) for this machine.`,
              );
            }
          }

          const [row] = await db
            .insert(productionStaging)
            .values({
              tenantId: a.tenantId,
              workOrderId: body.workOrderId ?? null,
              machineId: body.machineId,
              productId: body.productId ?? null,
              scheduleEntryId: body.scheduleEntryId ?? null,
              date: body.date,
              shift: body.shift,
              goodQty: String(body.goodQty),
              rejectedQty: String(body.rejectedQty),
              operatorName: body.operatorName,
              operatorId: body.operatorId ?? null,
              deviceMeta: body.deviceMeta ?? null,
              anomalyFlags: flags,
              capacitySnapshot: capacity
                ? {
                    ...capacity.inputs,
                    intervalCeiling: capacity.intervalCeiling,
                    shiftCeiling: capacity.shiftCeiling,
                    woRemaining: capacity.woRemaining,
                    effectiveCeiling: capacity.effectiveCeiling,
                    missingMaster: capacity.missingMaster,
                  }
                : null,
              status: 'pending',
              idempotencyKey: idemKey,
            })
            .returning();

          // Transactional outbox (§1P.3) — SSE fan-out to the supervisor queue.
          await enqueueOutbox(db, a, {
            eventType: 'PRODUCTION_STAGED',
            aggregateId: row.id,
            payload: {
              stagingId: row.id,
              machineId: body.machineId,
              date: body.date,
              shift: body.shift,
              operatorName: body.operatorName,
              goodQty: body.goodQty,
              rejectedQty: body.rejectedQty,
              anomalyFlags: flags,
            },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_production_staging',
            entityId: row.id,
            action: 'create',
            performedBy: a.userId,
            newValues: {
              operatorName: body.operatorName,
              goodQty: body.goodQty,
              rejectedQty: body.rejectedQty,
              anomalyFlags: flags,
            },
          });

          return row;
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- Phase D: supervisor review queue (Tier 3 read) ----------------------
    .get('/production/staging', guard('read', 'ScheduleEntry'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const status = q.status ?? 'pending';
      const date = q.date;
      const shift = q.shift;

      const rows = await tx(
        a,
        (db) => {
          const conds: any[] = [
            eq(productionStaging.tenantId, a.tenantId),
            eq(productionStaging.status, status),
          ];
          if (date) conds.push(eq(productionStaging.date, date));
          if (shift) conds.push(eq(productionStaging.shift, shift));
          return db
            .select()
            .from(productionStaging)
            .where(and(...conds))
            .orderBy(sql`${productionStaging.submittedAt} DESC`)
            .limit(500);
        },
        true,
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    })
    // ---- Phase D: approve ONE row → live ledger commit (Tier 1) --------------
    .post(
      '/production/staging/:id/approve',
      guard('update', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', stagingApproveSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const id = c.req.param('id');
        const body = c.req.valid('json' as never) as z.infer<typeof stagingApproveSchema>;

        const result = await tx(a, async (db) => {
          // Double-approval prevention: only a `pending` row can be approved.
          const [row] = await db
            .select()
            .from(productionStaging)
            .where(
              and(
                eq(productionStaging.tenantId, a.tenantId),
                eq(productionStaging.id, id),
                eq(productionStaging.status, 'pending'),
              ),
            )
            .limit(1);
          if (!row) throw new AppError(409, 'ALREADY_DECIDED', 'This submission is not pending.');

          const goodQty = body.goodQty ?? Number(row.goodQty);
          const rejectedQty = body.rejectedQty ?? Number(row.rejectedQty);

          // Commit to the live ledger: upsert the machine-day schedule entry.
          const [existing] = await db
            .select()
            .from(scheduleEntries)
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.machineId, row.machineId),
                eq(scheduleEntries.date, row.date),
                eq(scheduleEntries.shift, row.shift),
              ),
            )
            .limit(1);

          let entry: any;
          if (existing) {
            const [updated] = await db
              .update(scheduleEntries)
              .set({
                producedQty: String(Number(existing.producedQty ?? 0) + goodQty),
                rejectedQty: String(Number(existing.rejectedQty ?? 0) + rejectedQty),
                status: 'running',
                updatedAt: new Date(),
              })
              .where(eq(scheduleEntries.id, existing.id))
              .returning();
            entry = updated;
          } else {
            const [inserted] = await db
              .insert(scheduleEntries)
              .values({
                tenantId: a.tenantId,
                machineId: row.machineId,
                productId: row.productId,
                date: row.date,
                shift: row.shift,
                plannedQty: String(goodQty),
                producedQty: String(goodQty),
                rejectedQty: String(rejectedQty),
                status: 'running',
                source: 'manual',
              })
              .returning();
            entry = inserted;
          }

          // Mark the staging row approved (immutable after decision).
          const [approved] = await db
            .update(productionStaging)
            .set({
              status: 'approved',
              approvedGoodQty: String(goodQty),
              approvedRejectedQty: String(rejectedQty),
              approvedBy: a.userId,
              approvedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(productionStaging.id, id))
            .returning();

          await enqueueOutbox(db, a, {
            eventType: 'PRODUCTION_APPROVED',
            aggregateId: id,
            payload: {
              stagingId: id,
              entryId: entry.id,
              machineId: row.machineId,
              date: row.date,
              shift: row.shift,
              goodQty,
              rejectedQty,
            },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_production_staging',
            entityId: id,
            action: 'approve',
            performedBy: a.userId,
            oldValues: { status: 'pending', goodQty: row.goodQty, rejectedQty: row.rejectedQty },
            newValues: { status: 'approved', goodQty, rejectedQty },
          });

          return approved;
        });

        return c.json({ data: result });
      },
    )
    // ---- Phase D: batch-approve clean rows (Tier 1, all-or-nothing) ----------
    .post(
      '/production/staging/bulk-approve',
      guard('update', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', stagingBulkApproveSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof stagingBulkApproveSchema>;

        const result = await tx(a, async (db) => {
          const rows = await db
            .select()
            .from(productionStaging)
            .where(
              and(
                eq(productionStaging.tenantId, a.tenantId),
                eq(productionStaging.status, 'pending'),
                sql`${productionStaging.id} = ANY(${body.ids})`,
              ),
            );

          const approvedIds: string[] = [];
          for (const row of rows) {
            const goodQty = Number(row.goodQty);
            const rejectedQty = Number(row.rejectedQty);

            const [existing] = await db
              .select()
              .from(scheduleEntries)
              .where(
                and(
                  eq(scheduleEntries.tenantId, a.tenantId),
                  eq(scheduleEntries.machineId, row.machineId),
                  eq(scheduleEntries.date, row.date),
                  eq(scheduleEntries.shift, row.shift),
                ),
              )
              .limit(1);

            if (existing) {
              await db
                .update(scheduleEntries)
                .set({
                  producedQty: String(Number(existing.producedQty ?? 0) + goodQty),
                  rejectedQty: String(Number(existing.rejectedQty ?? 0) + rejectedQty),
                  status: 'running',
                  updatedAt: new Date(),
                })
                .where(eq(scheduleEntries.id, existing.id));
            } else {
              await db.insert(scheduleEntries).values({
                tenantId: a.tenantId,
                machineId: row.machineId,
                productId: row.productId,
                date: row.date,
                shift: row.shift,
                plannedQty: String(goodQty),
                producedQty: String(goodQty),
                rejectedQty: String(rejectedQty),
                status: 'running',
                source: 'manual',
              });
            }

            await db
              .update(productionStaging)
              .set({
                status: 'approved',
                approvedGoodQty: String(goodQty),
                approvedRejectedQty: String(rejectedQty),
                approvedBy: a.userId,
                approvedAt: new Date(),
                updatedAt: new Date(),
              })
              .where(eq(productionStaging.id, row.id));

            await enqueueOutbox(db, a, {
              eventType: 'PRODUCTION_APPROVED',
              aggregateId: row.id,
              payload: {
                stagingId: row.id,
                machineId: row.machineId,
                date: row.date,
                shift: row.shift,
                goodQty,
                rejectedQty,
                batch: true,
              },
            });

            approvedIds.push(row.id);
          }

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_production_staging',
            entityId: approvedIds[0] ?? 'batch',
            action: 'bulk_approve',
            performedBy: a.userId,
            newValues: { approvedIds, count: approvedIds.length },
          });

          return { approvedIds, count: approvedIds.length };
        });

        return c.json({ data: result });
      },
    )
    // ---- Phase D: reject with MANDATORY reason (Tier 2) ----------------------
    .post(
      '/production/staging/:id/reject',
      guard('update', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', stagingRejectSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const id = c.req.param('id');
        const body = c.req.valid('json' as never) as z.infer<typeof stagingRejectSchema>;

        const result = await tx(a, async (db) => {
          const [row] = await db
            .select()
            .from(productionStaging)
            .where(
              and(
                eq(productionStaging.tenantId, a.tenantId),
                eq(productionStaging.id, id),
                eq(productionStaging.status, 'pending'),
              ),
            )
            .limit(1);
          if (!row) throw new AppError(409, 'ALREADY_DECIDED', 'This submission is not pending.');

          const [rejected] = await db
            .update(productionStaging)
            .set({
              status: 'rejected',
              rejectedBy: a.userId,
              rejectedAt: new Date(),
              rejectionReason: body.reason,
              updatedAt: new Date(),
            })
            .where(eq(productionStaging.id, id))
            .returning();

          await enqueueOutbox(db, a, {
            eventType: 'PRODUCTION_REJECTED',
            aggregateId: id,
            payload: { stagingId: id, reason: body.reason },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_production_staging',
            entityId: id,
            action: 'reject',
            performedBy: a.userId,
            oldValues: { status: 'pending' },
            newValues: { status: 'rejected', reason: body.reason },
          });

          return rejected;
        });

        return c.json({ data: result });
      },
    );
}

// ---------------------------------------------------------------------------
// Phase 5 — Sales Demand Pool (Screen 5). Tier 1 (§1P.9): incoming idempotency
// on every mutation; feasibility computed server-side on POST/PATCH.
// ---------------------------------------------------------------------------
function buildOrdersApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- list orders with inline feasibility (Tier 3 read) -------------------
    .get('/orders', guard('read', 'SalesOrder'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const status = q.status;
      const priority = q.priority;

      const data = await tx(
        a,
        async (db) => {
          const conds: any[] = [
            eq(psSalesOrders.tenantId, a.tenantId),
            isNull(psSalesOrders.deletedAt),
          ];
          if (status) conds.push(eq(psSalesOrders.status, status));
          if (priority) conds.push(eq(psSalesOrders.priority, priority));
          const rows = await db
            .select({
              id: psSalesOrders.id,
              orderNo: psSalesOrders.orderNo,
              customer: psSalesOrders.customer,
              productId: psSalesOrders.productId,
              productSku: products.sku,
              productName: products.name,
              qtyOrdered: psSalesOrders.qtyOrdered,
              qtyProduced: psSalesOrders.qtyProduced,
              priority: psSalesOrders.priority,
              dueDate: psSalesOrders.dueDate,
              status: psSalesOrders.status,
              notes: psSalesOrders.notes,
              createdAt: psSalesOrders.createdAt,
            })
            .from(psSalesOrders)
            .leftJoin(products, eq(psSalesOrders.productId, products.id))
            .where(and(...conds))
            .orderBy(sql`${psSalesOrders.dueDate} ASC`)
            .limit(500);

          // Inline feasibility per order (BOM vs stock + capacity vs due date).
          return Promise.all(
            (rows as any[]).map(async (r) => {
              const remaining = Number(r.qtyOrdered) - Number(r.qtyProduced);
              const feasibility = await computeOrderFeasibility(
                db,
                a.tenantId,
                r.productId,
                remaining > 0 ? remaining : 0,
                r.dueDate,
              );
              return { ...r, feasibility };
            }),
          );
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data });
    })
    // ---- create order (Tier 1) — feasibility computed on POST ----------------
    .post(
      '/orders',
      guard('create', 'SalesOrder'),
      idempotencyMiddleware(),
      zValidator('json', orderCreateSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof orderCreateSchema>;

        const result = await tx(a, async (db) => {
          const feasibility = await computeOrderFeasibility(
            db,
            a.tenantId,
            body.productId,
            body.qtyOrdered,
            body.dueDate,
          );

          const [row] = await db
            .insert(psSalesOrders)
            .values({
              tenantId: a.tenantId,
              orderNo: body.orderNo,
              customer: body.customer,
              productId: body.productId,
              qtyOrdered: String(body.qtyOrdered),
              priority: body.priority,
              dueDate: body.dueDate,
              status: 'open',
              createdBy: a.userId,
              notes: body.notes ?? null,
            })
            .returning();

          await enqueueOutbox(db, a, {
            eventType: 'ORDER_CREATED',
            aggregateId: row.id,
            payload: {
              orderId: row.id,
              orderNo: body.orderNo,
              productId: body.productId,
              qtyOrdered: body.qtyOrdered,
              dueDate: body.dueDate,
              feasible: feasibility.feasible,
            },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_sales_orders',
            entityId: row.id,
            action: 'create',
            performedBy: a.userId,
            newValues: { orderNo: body.orderNo, qtyOrdered: body.qtyOrdered, dueDate: body.dueDate },
          });

          return { ...row, feasibility };
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- patch order (Tier 1) — feasibility recomputed when qty/due change ----
    .patch(
      '/orders/:id',
      guard('update', 'SalesOrder'),
      idempotencyMiddleware(),
      zValidator('json', orderPatchSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const id = c.req.param('id');
        const body = c.req.valid('json' as never) as z.infer<typeof orderPatchSchema>;

        const result = await tx(a, async (db) => {
          const [existing] = await db
            .select()
            .from(psSalesOrders)
            .where(
              and(
                eq(psSalesOrders.tenantId, a.tenantId),
                eq(psSalesOrders.id, id),
                isNull(psSalesOrders.deletedAt),
              ),
            )
            .limit(1);
          if (!existing) throw new AppError(404, 'NOT_FOUND', 'Order not found');

          const patch: Record<string, unknown> = { updatedAt: new Date() };
          if (body.customer !== undefined) patch.customer = body.customer;
          if (body.qtyOrdered !== undefined) patch.qtyOrdered = String(body.qtyOrdered);
          if (body.priority !== undefined) patch.priority = body.priority;
          if (body.dueDate !== undefined) patch.dueDate = body.dueDate;
          if (body.status !== undefined) patch.status = body.status;
          if (body.notes !== undefined) patch.notes = body.notes ?? null;

          const [row] = await db
            .update(psSalesOrders)
            .set(patch)
            .where(and(eq(psSalesOrders.tenantId, a.tenantId), eq(psSalesOrders.id, id)))
            .returning();

          const remaining = Number(row.qtyOrdered) - Number(row.qtyProduced);
          const feasibility = await computeOrderFeasibility(
            db,
            a.tenantId,
            row.productId,
            remaining > 0 ? remaining : 0,
            row.dueDate,
          );

          await enqueueOutbox(db, a, {
            eventType: 'ORDER_UPDATED',
            aggregateId: row.id,
            payload: { orderId: row.id, changes: Object.keys(patch), feasible: feasibility.feasible },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_sales_orders',
            entityId: row.id,
            action: 'update',
            performedBy: a.userId,
            oldValues: { qtyOrdered: existing.qtyOrdered, dueDate: existing.dueDate, status: existing.status },
            newValues: patch,
          });

          return { ...row, feasibility };
        });

        return c.json({ data: result });
      },
    )
    // ---- CSV import (Tier 1) — whole batch in ONE transaction ----------------
    .post(
      '/orders/import',
      guard('create', 'SalesOrder'),
      idempotencyMiddleware(),
      zValidator('json', orderImportSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof orderImportSchema>;

        const result = await tx(a, async (db) => {
          // Resolve product SKUs → ids in one query.
          const skus = Array.from(new Set(body.rows.map((r) => r.productSku)));
          const prods = await db
            .select({ id: products.id, sku: products.sku })
            .from(products)
            .where(and(eq(products.tenantId, a.tenantId), sql`${products.sku} = ANY(${skus})`));
          const skuMap = new Map<string, string>((prods as any[]).map((p) => [p.sku, p.id]));

          const created: any[] = [];
          const errors: Array<{ row: number; orderNo: string; error: string }> = [];

          for (let i = 0; i < body.rows.length; i++) {
            const r = body.rows[i];
            const productId = skuMap.get(r.productSku);
            if (!productId) {
              errors.push({ row: i + 1, orderNo: r.orderNo, error: `Unknown SKU ${r.productSku}` });
              continue;
            }
            const [row] = await db
              .insert(psSalesOrders)
              .values({
                tenantId: a.tenantId,
                orderNo: r.orderNo,
                customer: r.customer,
                productId,
                qtyOrdered: String(r.qtyOrdered),
                priority: r.priority,
                dueDate: r.dueDate,
                status: 'open',
                createdBy: a.userId,
                notes: r.notes ?? null,
              })
              .onConflictDoNothing()
              .returning();
            if (row) created.push(row);
            else errors.push({ row: i + 1, orderNo: r.orderNo, error: 'Duplicate order number' });
          }

          await enqueueOutbox(db, a, {
            eventType: 'ORDERS_IMPORTED',
            aggregateId: a.tenantId,
            payload: { created: created.length, failed: errors.length },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_sales_orders',
            entityId: a.tenantId,
            action: 'import',
            performedBy: a.userId,
            newValues: { created: created.length, failed: errors.length },
          });

          return { created: created.length, failed: errors.length, errors };
        });

        return c.json({ data: result }, 201);
      },
    );
}

// ---------------------------------------------------------------------------
// Phase 5 — RM Store (Screen 6). Tier 1 (§1P.9): append-only ledger (§1R.3) +
// cached `current_stock` projection, all in ONE transaction per movement.
// ---------------------------------------------------------------------------
function buildMaterialsApp() {
  // Apply one ledger movement: insert the immutable txn row + update the cached
  // projection. `qty` is signed (+receive, −issue, ±adjustment).
  const applyMovement = async (
    db: any,
    a: Actor,
    materialId: string,
    type: string,
    qty: number,
    extra: Record<string, unknown>,
  ) => {
    const [mat] = await db
      .select()
      .from(rawMaterials)
      .where(and(eq(rawMaterials.tenantId, a.tenantId), eq(rawMaterials.id, materialId)))
      .limit(1);
    if (!mat) throw new AppError(404, 'NOT_FOUND', 'Material not found');

    const [txn] = await db
      .insert(materialTransactions)
      .values({
        tenantId: a.tenantId,
        materialId,
        type,
        qty: String(qty),
        machineId: (extra.machineId as string) ?? null,
        scheduleId: (extra.scheduleId as string) ?? null,
        refDoc: (extra.refDoc as string) ?? null,
        photoUrl: (extra.photoUrl as string) ?? null,
        createdBy: a.userId,
      })
      .returning();

    // B3-011: exact integer arithmetic on quantities. Stock is stored with 4
    // decimal places, so scale both operands to integer micro-units (×10000),
    // add as integers, then format back — never `Number(a) + b` float math
    // (Rule #12 / §1R.3).
    const SCALE = 10000;
    const toMicro = (v: unknown): number => Math.round(Number(v) * SCALE);
    const newStockMicro = toMicro(mat.currentStock) + toMicro(qty);
    const [updated] = await db
      .update(rawMaterials)
      .set({
        currentStock: (newStockMicro / SCALE).toFixed(4),
        updatedAt: new Date(),
        ...(type === 'count' ? { lastCountedAt: new Date() } : {}),
      })
      .where(and(eq(rawMaterials.tenantId, a.tenantId), eq(rawMaterials.id, materialId)))
      .returning();

    return { txn, material: updated };
  };

  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- receive (Tier 1) ----------------------------------------------------
    .post(
      '/materials/receive',
      guard('create', 'MaterialTxn'),
      idempotencyMiddleware(),
      zValidator('json', materialTxnSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof materialTxnSchema>;
        const result = await tx(a, async (db) => {
          const r = await applyMovement(db, a, body.materialId, 'receipt', body.qty, body);
          await enqueueOutbox(db, a, {
            eventType: 'MATERIAL_RECEIVED',
            aggregateId: r.txn.id,
            payload: { materialId: body.materialId, qty: body.qty, newStock: r.material.currentStock },
          });
          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_material_transactions',
            entityId: r.txn.id,
            action: 'receive',
            performedBy: a.userId,
            newValues: { materialId: body.materialId, qty: body.qty },
          });
          return r;
        });
        return c.json({ data: result }, 201);
      },
    )
    // ---- issue (Tier 1) — cannot issue more than on hand ---------------------
    .post(
      '/materials/issue',
      guard('create', 'MaterialTxn'),
      idempotencyMiddleware(),
      zValidator('json', materialTxnSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof materialTxnSchema>;
        const result = await tx(a, async (db) => {
          const [mat] = await db
            .select()
            .from(rawMaterials)
            .where(and(eq(rawMaterials.tenantId, a.tenantId), eq(rawMaterials.id, body.materialId)))
            .limit(1);
          if (!mat) throw new AppError(404, 'NOT_FOUND', 'Material not found');
          if (Number(mat.currentStock) < body.qty) {
            throw new AppError(
              422,
              'INSUFFICIENT_STOCK',
              `Cannot issue ${body.qty} — only ${mat.currentStock} on hand.`,
            );
          }
          const r = await applyMovement(db, a, body.materialId, 'issue', -body.qty, body);
          await enqueueOutbox(db, a, {
            eventType: 'MATERIAL_ISSUED',
            aggregateId: r.txn.id,
            payload: { materialId: body.materialId, qty: body.qty, newStock: r.material.currentStock },
          });
          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_material_transactions',
            entityId: r.txn.id,
            action: 'issue',
            performedBy: a.userId,
            newValues: { materialId: body.materialId, qty: body.qty },
          });
          return r;
        });
        return c.json({ data: result }, 201);
      },
    )
    // ---- physical count (Tier 1) — sets stock to the counted value -----------
    .post(
      '/materials/count',
      guard('create', 'MaterialTxn'),
      idempotencyMiddleware(),
      zValidator('json', materialCountSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof materialCountSchema>;
        const result = await tx(a, async (db) => {
          const [mat] = await db
            .select()
            .from(rawMaterials)
            .where(and(eq(rawMaterials.tenantId, a.tenantId), eq(rawMaterials.id, body.materialId)))
            .limit(1);
          if (!mat) throw new AppError(404, 'NOT_FOUND', 'Material not found');
          const delta = body.countedQty - Number(mat.currentStock);
          const r = await applyMovement(db, a, body.materialId, 'count', delta, body);
          await enqueueOutbox(db, a, {
            eventType: 'MATERIAL_COUNTED',
            aggregateId: r.txn.id,
            payload: { materialId: body.materialId, countedQty: body.countedQty, delta },
          });
          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_material_transactions',
            entityId: r.txn.id,
            action: 'count',
            performedBy: a.userId,
            oldValues: { currentStock: mat.currentStock },
            newValues: { countedQty: body.countedQty, delta },
          });
          return r;
        });
        return c.json({ data: result }, 201);
      },
    )
    // ---- today: need vs have (Tier 3 read) -----------------------------------
    .get('/materials/today', guard('read', 'MaterialTxn'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);

      const data = await tx(
        a,
        async (db) => {
          // "Need" = BOM explosion of today's schedule entries (planned qty).
          const needRows = await db
            .select({
              materialId: bom.materialId,
              code: rawMaterials.code,
              name: rawMaterials.name,
              unit: rawMaterials.unit,
              currentStock: rawMaterials.currentStock,
              minStock: rawMaterials.minStock,
              needed: sql<string>`COALESCE(SUM(${bom.qtyPerUnit} * ${scheduleEntries.plannedQty}), 0)`,
            })
            .from(scheduleEntries)
            .innerJoin(bom, eq(scheduleEntries.productId, bom.productId))
            .innerJoin(rawMaterials, eq(bom.materialId, rawMaterials.id))
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.date, date),
                eq(bom.tenantId, a.tenantId),
              ),
            )
            .groupBy(
              bom.materialId,
              rawMaterials.code,
              rawMaterials.name,
              rawMaterials.unit,
              rawMaterials.currentStock,
              rawMaterials.minStock,
            );

          // B3-011: exact integer arithmetic on quantities (scale to micro-units
          // ×10000, subtract as integers) — no float drift on the gap.
          const SCALE = 10000;
          const toMicro = (v: unknown): number => Math.round(Number(v) * SCALE);
          return (needRows as Array<{
            materialId: string;
            code: string;
            name: string;
            unit: string | null;
            currentStock: string;
            minStock: string | null;
            needed: string;
          }>).map((r) => {
            const neededMicro = toMicro(r.needed);
            const haveMicro = toMicro(r.currentStock);
            return {
              materialId: r.materialId,
              code: r.code,
              name: r.name,
              unit: r.unit,
              needed: neededMicro / SCALE,
              have: haveMicro / SCALE,
              gap: (neededMicro - haveMicro) / SCALE,
              belowMin: haveMicro < toMicro(r.minStock),
              short: neededMicro > haveMicro,
            };
          });
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data });
    });
}

// ---------------------------------------------------------------------------
// Planning convergence app (P6.1) — Screen 7
//
// The manager's "can we run this shift?" console. Three jobs:
//   GET  /planning/readiness — readiness meters (machines / materials / orders)
//                              + a conflict list with pre-computed resolution
//                              options (Tier 3, read).
//   POST /planning/generate  — sort orders by priority → due date, cap each by
//                              machine free capacity AND material availability,
//                              reserve materials, produce draft entries + a
//                              conflict list (Tier 1, idem).
//   POST /planning/publish   — freeze the draft into an immutable published
//                              plan version (Tier 1, idem, outbox PLAN_PUBLISHED).
//   POST /planning/nudge     — ping the shop floor about a conflict (Tier 2, idem).
// ---------------------------------------------------------------------------
const planningGenerateSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
    /** When true, only compute the draft + conflicts — do not persist entries. */
    dryRun: z.boolean().default(false),
  })
  .strict();

const planningPublishSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
  })
  .strict();

const planningNudgeSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
    machineId: z.string().uuid().nullish(),
    message: z.string().trim().min(1).max(500),
  })
  .strict();

// Bulk Grid (Screen 9) — the planner retypes planned quantities across many
// machines and commits them in ONE transaction. Tier 2 (idempotent + outbox):
// a replayed request must not double-apply, and downstream consumers learn the
// plan changed. Each row upserts the machine's schedule entry for the shift.
const planningBulkUpdateSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4),
    rows: z
      .array(
        z
          .object({
            machineId: z.string().uuid(),
            plannedQty: z.number().nonnegative(),
          })
          .strict(),
      )
      .min(1)
      .max(500),
  })
  .strict();

export interface PlanningConflict {
  kind: 'material' | 'capacity' | 'machine_down';
  severity: 'block' | 'warn';
  machineId: string | null;
  machineCode: string | null;
  orderId: string | null;
  orderNo: string | null;
  materialId: string | null;
  materialCode: string | null;
  detail: string;
  /** Pre-computed resolution options the manager can pick from. */
  options: Array<{ key: string; label: string }>;
}

export interface PlanningReadiness {
  date: string;
  shift: string;
  machines: { total: number; available: number; down: number; maintenance: number };
  materials: { total: number; ok: number; short: number };
  orders: { open: number; feasible: number; short: number };
  conflicts: PlanningConflict[];
  ready: boolean;
}

function buildPlanningApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- readiness (Tier 3) ----
    .get('/planning/readiness', guard('read', 'ScheduleEntry'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);
      const shift = q.shift ?? 'A';

      const data = await tx(
        a,
        async (db) => {
          // Machines available this shift (not soft-deleted).
          const machines = await db
            .select({ id: psMachines.id, code: psMachines.code })
            .from(psMachines)
            .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)));

          const dayStatus = await db
            .select({
              machineId: machineDayStatus.machineId,
              status: machineDayStatus.status,
            })
            .from(machineDayStatus)
            .where(
              and(
                eq(machineDayStatus.tenantId, a.tenantId),
                eq(machineDayStatus.date, date),
                eq(machineDayStatus.shift, shift),
              ),
            );

          const statusByMachine = new Map<string, string>();
          for (const s of dayStatus as any[]) statusByMachine.set(s.machineId, s.status);

          let down = 0;
          let maintenance = 0;
          for (const m of machines as any[]) {
            const st = statusByMachine.get(m.id);
            if (st === 'down') down += 1;
            else if (st === 'maintenance') maintenance += 1;
          }
          const available = machines.length - down - maintenance;

          // Materials needed today (BOM explosion of the shift's planned qty).
          const entries = await db
            .select({
              productId: scheduleEntries.productId,
              plannedQty: scheduleEntries.plannedQty,
            })
            .from(scheduleEntries)
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.date, date),
                eq(scheduleEntries.shift, shift),
              ),
            );

          const needByMaterial = new Map<string, number>();
          for (const e of entries as any[]) {
            const bomRows = await db
              .select({ materialId: bom.materialId, qtyPerUnit: bom.qtyPerUnit })
              .from(bom)
              .where(and(eq(bom.tenantId, a.tenantId), eq(bom.productId, e.productId)));
            for (const b of bomRows as any[]) {
              const need = Number(b.qtyPerUnit) * Number(e.plannedQty);
              needByMaterial.set(b.materialId, (needByMaterial.get(b.materialId) ?? 0) + need);
            }
          }

          const materialIds = Array.from(needByMaterial.keys());
          const materials = materialIds.length
            ? await db
                .select({
                  id: rawMaterials.id,
                  code: rawMaterials.code,
                  currentStock: rawMaterials.currentStock,
                })
                .from(rawMaterials)
                .where(and(eq(rawMaterials.tenantId, a.tenantId), inArray(rawMaterials.id, materialIds)))
            : [];

          const conflicts: PlanningConflict[] = [];
          let matOk = 0;
          let matShort = 0;
          for (const m of materials as any[]) {
            const need = needByMaterial.get(m.id) ?? 0;
            const have = Number(m.currentStock);
            if (need > have) {
              matShort += 1;
              conflicts.push({
                kind: 'material',
                severity: 'block',
                machineId: null,
                machineCode: null,
                orderId: null,
                orderNo: null,
                materialId: m.id,
                materialCode: m.code,
                detail: `${m.code}: need ${Math.round(need * 100) / 100}, have ${have}`,
                options: [
                  { key: 'receive', label: 'Receive stock' },
                  { key: 'reduce', label: 'Reduce planned qty' },
                  { key: 'defer', label: 'Defer to next shift' },
                ],
              });
            } else {
              matOk += 1;
            }
          }

          // Machine-down conflicts.
          for (const m of machines as any[]) {
            if (statusByMachine.get(m.id) === 'down') {
              conflicts.push({
                kind: 'machine_down',
                severity: 'block',
                machineId: m.id,
                machineCode: m.code,
                orderId: null,
                orderNo: null,
                materialId: null,
                materialCode: null,
                detail: `${m.code} is down`,
                options: [
                  { key: 'reassign', label: 'Reassign to another machine' },
                  { key: 'defer', label: 'Defer its entries' },
                ],
              });
            }
          }

          // Open orders + feasibility.
          const orders = await db
            .select({
              id: psSalesOrders.id,
              productId: psSalesOrders.productId,
              qtyOrdered: psSalesOrders.qtyOrdered,
              qtyProduced: psSalesOrders.qtyProduced,
              dueDate: psSalesOrders.dueDate,
            })
            .from(psSalesOrders)
            .where(
              and(
                eq(psSalesOrders.tenantId, a.tenantId),
                isNull(psSalesOrders.deletedAt),
                inArray(psSalesOrders.status, ['open', 'in_progress']),
              ),
            );

          let feasible = 0;
          let short = 0;
          for (const o of orders as any[]) {
            const remaining = Number(o.qtyOrdered) - Number(o.qtyProduced);
            const f = await computeOrderFeasibility(
              db,
              a.tenantId,
              o.productId,
              remaining > 0 ? remaining : 0,
              o.dueDate,
            );
            if (f.feasible) feasible += 1;
            else short += 1;
          }

          const ready = conflicts.filter((x) => x.severity === 'block').length === 0;

          const result: PlanningReadiness = {
            date,
            shift,
            machines: { total: machines.length, available, down, maintenance },
            materials: { total: materials.length, ok: matOk, short: matShort },
            orders: { open: orders.length, feasible, short },
            conflicts,
            ready,
          };
          return result;
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data });
    })
    // ---- generate draft plan (Tier 1) ----
    .post(
      '/planning/generate',
      guard('create', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', planningGenerateSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof planningGenerateSchema>;

        const result = await tx(a, async (db) => {
          // Sort open orders by priority (urgent first) then due date.
          const priorityRank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
          const orders = await db
            .select({
              id: psSalesOrders.id,
              orderNo: psSalesOrders.orderNo,
              productId: psSalesOrders.productId,
              qtyOrdered: psSalesOrders.qtyOrdered,
              qtyProduced: psSalesOrders.qtyProduced,
              priority: psSalesOrders.priority,
              dueDate: psSalesOrders.dueDate,
            })
            .from(psSalesOrders)
            .where(
              and(
                eq(psSalesOrders.tenantId, a.tenantId),
                isNull(psSalesOrders.deletedAt),
                inArray(psSalesOrders.status, ['open', 'in_progress']),
              ),
            );

          const sorted = (orders as any[]).sort((x, y) => {
            const pr = (priorityRank[x.priority] ?? 9) - (priorityRank[y.priority] ?? 9);
            if (pr !== 0) return pr;
            return String(x.dueDate).localeCompare(String(y.dueDate));
          });

          // Available machines this shift.
          const machines = await db
            .select({ id: psMachines.id, code: psMachines.code, capacityPerShift: psMachines.capacityPerShift })
            .from(psMachines)
            .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)));

          const dayStatus = await db
            .select({ machineId: machineDayStatus.machineId, status: machineDayStatus.status })
            .from(machineDayStatus)
            .where(
              and(
                eq(machineDayStatus.tenantId, a.tenantId),
                eq(machineDayStatus.date, body.date),
                eq(machineDayStatus.shift, body.shift),
              ),
            );
          const statusByMachine = new Map<string, string>();
          for (const s of dayStatus as any[]) statusByMachine.set(s.machineId, s.status);

          const freeCapacity = new Map<string, number>();
          for (const m of machines as any[]) {
            if (statusByMachine.get(m.id) === 'down' || statusByMachine.get(m.id) === 'maintenance') continue;
            freeCapacity.set(m.id, Number(m.capacityPerShift ?? 0));
          }

          const conflicts: PlanningConflict[] = [];
          const drafts: Array<{
            machineId: string;
            productId: string;
            orderId: string;
            plannedQty: number;
          }> = [];

          // PSC-N2 (no N+1): preload ALL BOM lines for the candidate products and
          // ALL raw-material stocks in TWO set-based queries, then resolve the
          // material cap in-memory inside the loop. Previously this ran one BOM
          // SELECT per order + one rawMaterials SELECT per BOM line (N+1).
          const productIds = Array.from(new Set((sorted as any[]).map((o) => o.productId)));
          const bomByProduct = new Map<string, Array<{ materialId: string; qtyPerUnit: number }>>();
          if (productIds.length > 0) {
            const allBom = await db
              .select({ productId: bom.productId, materialId: bom.materialId, qtyPerUnit: bom.qtyPerUnit })
              .from(bom)
              .where(and(eq(bom.tenantId, a.tenantId), inArray(bom.productId, productIds)));
            for (const b of allBom as any[]) {
              const list = bomByProduct.get(b.productId) ?? [];
              list.push({ materialId: b.materialId, qtyPerUnit: Number(b.qtyPerUnit) });
              bomByProduct.set(b.productId, list);
            }
          }
          const stockByMaterial = new Map<string, number>();
          {
            const allMats = await db
              .select({ id: rawMaterials.id, currentStock: rawMaterials.currentStock })
              .from(rawMaterials)
              .where(eq(rawMaterials.tenantId, a.tenantId));
            for (const m of allMats as any[]) stockByMaterial.set(m.id, Number(m.currentStock ?? 0));
          }

          for (const o of sorted) {
            const remaining = Number(o.qtyOrdered) - Number(o.qtyProduced);
            if (remaining <= 0) continue;

            // Material availability cap (in-memory lookups — no per-order query).
            const bomRows = bomByProduct.get(o.productId) ?? [];
            let materialCap = remaining;
            for (const b of bomRows) {
              const perUnit = b.qtyPerUnit;
              if (perUnit <= 0) continue;
              const have = stockByMaterial.get(b.materialId) ?? 0;
              const cap = Math.floor(have / perUnit);
              if (cap < materialCap) materialCap = cap;
            }

            // Machine capacity cap — pick the machine with the most free capacity.
            let bestMachine: string | null = null;
            let bestFree = 0;
            for (const [mid, free] of freeCapacity.entries()) {
              if (free > bestFree) {
                bestFree = free;
                bestMachine = mid;
              }
            }

            if (!bestMachine || bestFree <= 0) {
              conflicts.push({
                kind: 'capacity',
                severity: 'block',
                machineId: null,
                machineCode: null,
                orderId: o.id,
                orderNo: o.orderNo,
                materialId: null,
                materialCode: null,
                detail: `${o.orderNo}: no machine capacity left this shift`,
                options: [
                  { key: 'defer', label: 'Defer to next shift' },
                  { key: 'overtime', label: 'Add overtime capacity' },
                ],
              });
              continue;
            }

            const planned = Math.min(remaining, materialCap, bestFree);
            if (planned <= 0) {
              conflicts.push({
                kind: 'material',
                severity: 'block',
                machineId: bestMachine,
                machineCode: null,
                orderId: o.id,
                orderNo: o.orderNo,
                materialId: null,
                materialCode: null,
                detail: `${o.orderNo}: no material available`,
                options: [
                  { key: 'receive', label: 'Receive stock' },
                  { key: 'defer', label: 'Defer to next shift' },
                ],
              });
              continue;
            }

            freeCapacity.set(bestMachine, bestFree - planned);
            drafts.push({
              machineId: bestMachine,
              productId: o.productId,
              orderId: o.id,
              plannedQty: planned,
            });
          }

          // Persist draft entries unless dry-run.
          let created = 0;
          if (!body.dryRun) {
            for (const d of drafts) {
              await db.insert(scheduleEntries).values({
                tenantId: a.tenantId,
                date: body.date,
                shift: body.shift,
                machineId: d.machineId,
                productId: d.productId,
                orderId: d.orderId,
                plannedQty: String(d.plannedQty),
                status: 'draft',
              });
              created += 1;
            }
          }

          return { created, drafts: drafts.length, conflicts, dryRun: body.dryRun };
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- publish plan (Tier 1) ----
    .post(
      '/planning/publish',
      guard('update', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', planningPublishSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof planningPublishSchema>;

        const result = await tx(a, async (db) => {
          // Next version for this date+shift.
          const existing = await db
            .select({ version: publishedPlans.version })
            .from(publishedPlans)
            .where(
              and(
                eq(publishedPlans.tenantId, a.tenantId),
                eq(publishedPlans.date, body.date),
                eq(publishedPlans.shift, body.shift),
              ),
            );
          const nextVersion =
            (existing as any[]).reduce((mx, r) => Math.max(mx, Number(r.version)), 0) + 1;

          const [plan] = await db
            .insert(publishedPlans)
            .values({
              tenantId: a.tenantId,
              date: body.date,
              shift: body.shift,
              publishedBy: a.userId,
              version: nextVersion,
            })
            .returning();

          // Freeze the draft entries into this plan version.
          const updated = await db
            .update(scheduleEntries)
            .set({ status: 'published', publishedPlanId: plan.id, updatedAt: new Date() })
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.date, body.date),
                eq(scheduleEntries.shift, body.shift),
                eq(scheduleEntries.status, 'draft'),
              ),
            )
            .returning({ id: scheduleEntries.id });

          await enqueueOutbox(db, a, {
            eventType: 'PLAN_PUBLISHED',
            aggregateId: plan.id,
            payload: {
              planId: plan.id,
              date: body.date,
              shift: body.shift,
              version: nextVersion,
              entries: (updated as any[]).length,
            },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_published_plans',
            entityId: plan.id,
            action: 'publish',
            performedBy: a.userId,
            newValues: { date: body.date, shift: body.shift, version: nextVersion },
          });

          return { plan, entries: (updated as any[]).length };
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- nudge (Tier 2) ----
    .post(
      '/planning/nudge',
      guard('update', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', planningNudgeSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof planningNudgeSchema>;

        const result = await tx(a, async (db) => {
          await enqueueOutbox(db, a, {
            eventType: 'PLANNING_NUDGE',
            aggregateId: body.machineId ?? a.tenantId,
            payload: {
              date: body.date,
              shift: body.shift,
              machineId: body.machineId ?? null,
              message: body.message,
            },
          });
          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_schedule_entries',
            entityId: body.machineId ?? a.tenantId,
            action: 'nudge',
            performedBy: a.userId,
            newValues: { date: body.date, shift: body.shift, message: body.message },
          });
          return { ok: true };
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- bulk-update planned qty (Screen 9 Bulk Grid, Tier 2) ----
    .post(
      '/planning/bulk-update',
      guard('update', 'ScheduleEntry'),
      idempotencyMiddleware(),
      zValidator('json', planningBulkUpdateSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof planningBulkUpdateSchema>;

        const result = await tx(a, async (db) => {
          let updated = 0;
          let inserted = 0;

          for (const row of body.rows) {
            // Upsert the machine's entry for this date+shift. A published entry
            // is immutable — only draft entries may be retyped by the planner.
            const [existing] = await db
              .select({ id: scheduleEntries.id, status: scheduleEntries.status })
              .from(scheduleEntries)
              .where(
                and(
                  eq(scheduleEntries.tenantId, a.tenantId),
                  eq(scheduleEntries.machineId, row.machineId),
                  eq(scheduleEntries.date, body.date),
                  eq(scheduleEntries.shift, body.shift),
                ),
              )
              .limit(1);

            if (existing) {
              if (existing.status === 'published') continue;
              await db
                .update(scheduleEntries)
                .set({ plannedQty: String(row.plannedQty), updatedAt: new Date() })
                .where(eq(scheduleEntries.id, existing.id));
              updated += 1;
            } else {
              await db.insert(scheduleEntries).values({
                tenantId: a.tenantId,
                date: body.date,
                shift: body.shift,
                machineId: row.machineId,
                plannedQty: String(row.plannedQty),
                status: 'draft',
              });
              inserted += 1;
            }
          }

          await enqueueOutbox(db, a, {
            eventType: 'PLAN_BULK_UPDATED',
            aggregateId: `${body.date}:${body.shift}`,
            payload: {
              date: body.date,
              shift: body.shift,
              updated,
              inserted,
              rows: body.rows.length,
            },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'ps_schedule_entries',
            entityId: `${body.date}:${body.shift}`,
            action: 'bulk_update',
            performedBy: a.userId,
            newValues: { date: body.date, shift: body.shift, updated, inserted },
          });

          return { updated, inserted, total: body.rows.length };
        });

        return c.json({ data: result }, 201);
      },
    );
}

// ---------------------------------------------------------------------------
// Analytics app (P7.1) — heat map + planned-vs-actual + downtime + recurring
//
// The plant head's read-only console. Four jobs:
//   GET /analytics/heatmap   — machine grid coloured by day status (Tier 3).
//   GET /analytics/planned-vs-actual — per-machine planned vs produced (Tier 3).
//   GET /analytics/downtime  — downtime minutes by machine / category (Tier 3).
//   GET /analytics/recurring — recurring-issue patterns (≥3/month → needs check).
// ---------------------------------------------------------------------------
const analyticsRangeSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shift: z.string().trim().min(1).max(4).optional(),
  })
  .strict();

export interface HeatmapCell {
  machineId: string;
  code: string;
  name: string;
  groupId: string | null;
  status: string;
  plannedQty: string;
  producedQty: string;
  pct: number;
}

export interface PlannedVsActualRow {
  machineId: string;
  code: string;
  name: string;
  plannedQty: string;
  producedQty: string;
  rejectedQty: string;
  pct: number;
  variance: string;
}

export interface DowntimeRow {
  machineId: string | null;
  code: string | null;
  name: string | null;
  category: string;
  // B3-017: null until a real downtime-minutes column exists — never a
  // fabricated per-event duration.
  minutes: number | null;
  events: number;
}

export interface RecurringIssueRow {
  machineId: string | null;
  code: string | null;
  name: string | null;
  category: string;
  count: number;
  lastAt: string | null;
  needsCheck: boolean;
}

function buildAnalyticsApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- heat map (Tier 3) ----
    .get('/analytics/heatmap', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);
      const shift = q.shift ?? 'A';

      const cells = await tx(
        a,
        async (db) => {
          const machines = await db
            .select({
              id: psMachines.id,
              code: psMachines.code,
              name: psMachines.name,
              groupId: psMachines.groupId,
            })
            .from(psMachines)
            .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt)));

          const statuses = await db
            .select({
              machineId: machineDayStatus.machineId,
              status: machineDayStatus.status,
            })
            .from(machineDayStatus)
            .where(
              and(
                eq(machineDayStatus.tenantId, a.tenantId),
                eq(machineDayStatus.date, date),
                eq(machineDayStatus.shift, shift),
              ),
            );

          const entries = await db
            .select({
              machineId: scheduleEntries.machineId,
              plannedQty: sql<string>`COALESCE(SUM(${scheduleEntries.plannedQty}), 0)`,
              producedQty: sql<string>`COALESCE(SUM(${scheduleEntries.producedQty}), 0)`,
            })
            .from(scheduleEntries)
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.date, date),
                eq(scheduleEntries.shift, shift),
              ),
            )
            .groupBy(scheduleEntries.machineId);

          const statusMap = new Map<string, string>();
          (statuses as Array<{ machineId: string | null; status: string }>).forEach((s) =>
            statusMap.set(s.machineId ?? '', s.status),
          );
          const entryMap = new Map<string, { planned: number; produced: number }>();
          (entries as Array<{ machineId: string | null; plannedQty: string; producedQty: string }>).forEach(
            (e) =>
              entryMap.set(e.machineId ?? '', {
                planned: Number(e.plannedQty),
                produced: Number(e.producedQty),
              }),
          );

          return (machines as Array<{
            id: string;
            code: string;
            name: string;
            groupId: string | null;
          }>).map((m) => {
            const e = entryMap.get(m.id) ?? { planned: 0, produced: 0 };
            const p = e.planned > 0 ? Math.round((e.produced / e.planned) * 100) : 0;
            return {
              machineId: m.id,
              code: m.code,
              name: m.name,
              groupId: m.groupId,
              status: statusMap.get(m.id) ?? 'idle',
              plannedQty: String(e.planned),
              producedQty: String(e.produced),
              pct: p,
            } as HeatmapCell;
          });
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: { date, shift, cells } });
    })
    // ---- planned vs actual (Tier 3) ----
    .get('/analytics/planned-vs-actual', guard('read', 'ScheduleEntry'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const date = q.date ?? new Date().toISOString().slice(0, 10);
      const shift = q.shift ?? 'A';

      const rows = await tx(
        a,
        async (db) => {
          const result = await db
            .select({
              machineId: scheduleEntries.machineId,
              code: psMachines.code,
              name: psMachines.name,
              plannedQty: sql<string>`COALESCE(SUM(${scheduleEntries.plannedQty}), 0)`,
              producedQty: sql<string>`COALESCE(SUM(${scheduleEntries.producedQty}), 0)`,
              rejectedQty: sql<string>`COALESCE(SUM(${scheduleEntries.rejectedQty}), 0)`,
            })
            .from(scheduleEntries)
            .innerJoin(psMachines, eq(scheduleEntries.machineId, psMachines.id))
            .where(
              and(
                eq(scheduleEntries.tenantId, a.tenantId),
                eq(scheduleEntries.date, date),
                eq(scheduleEntries.shift, shift),
              ),
            )
            .groupBy(scheduleEntries.machineId, psMachines.code, psMachines.name);

          return (result as Array<{
            machineId: string | null;
            code: string | null;
            name: string | null;
            plannedQty: string;
            producedQty: string;
            rejectedQty: string;
          }>).map((r) => {
            const planned = Number(r.plannedQty);
            const produced = Number(r.producedQty);
            return {
              machineId: r.machineId,
              code: r.code,
              name: r.name,
              plannedQty: String(planned),
              producedQty: String(produced),
              rejectedQty: String(Number(r.rejectedQty)),
              pct: planned > 0 ? Math.round((produced / planned) * 100) : 0,
              variance: String(Math.round((produced - planned) * 10000) / 10000),
            } as PlannedVsActualRow;
          });
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: { date, shift, rows } });
    })
    // ---- downtime (Tier 3) ----
    .get('/analytics/downtime', guard('read', 'Issue'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const from = q.from ?? new Date().toISOString().slice(0, 10);
      const to = q.to ?? from;

      const rows = await tx(
        a,
        async (db) => {
          const result = await db
            .select({
              machineId: issues.machineId,
              code: psMachines.code,
              name: psMachines.name,
              category: issues.category,
              count: sql<number>`COUNT(*)::int`,
            })
            .from(issues)
            .leftJoin(psMachines, eq(issues.machineId, psMachines.id))
            .where(
              and(
                eq(issues.tenantId, a.tenantId),
                sql`${issues.createdAt}::date >= ${from}`,
                sql`${issues.createdAt}::date <= ${to}`,
                inArray(issues.category, ['machine_down', 'quality_hold']),
              ),
            )
            .groupBy(issues.machineId, psMachines.code, psMachines.name, issues.category);

          // B3-017: report the REAL event count only. The previous
          // `minutes: count * 30` fabricated a 30-minute duration per event —
          // a made-up number presented as measured downtime. Until a dedicated
          // downtime-minutes column exists, `minutes` is reported as null so
          // the UI shows "—" rather than a false figure.
          return (result as Array<{
            machineId: string | null;
            code: string | null;
            name: string | null;
            category: string | null;
            count: number;
          }>).map((r) => ({
            machineId: r.machineId,
            code: r.code,
            name: r.name,
            category: r.category,
            minutes: null,
            events: Number(r.count),
          })) as DowntimeRow[];
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: { from, to, rows } });
    })
    // ---- recurring-issue patterns (Tier 3) ----
    .get('/analytics/recurring', guard('read', 'Issue'), async (c) => {
      const a = c.get('actor') as Actor;
      const q = c.req.query();
      const from = q.from ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
      const to = q.to ?? new Date().toISOString().slice(0, 10);

      const rows = await tx(
        a,
        async (db) => {
          const result = await db
            .select({
              machineId: issues.machineId,
              code: psMachines.code,
              name: psMachines.name,
              category: issues.category,
              count: sql<number>`COUNT(*)::int`,
              lastAt: sql<string>`MAX(${issues.createdAt})`,
            })
            .from(issues)
            .leftJoin(psMachines, eq(issues.machineId, psMachines.id))
            .where(
              and(
                eq(issues.tenantId, a.tenantId),
                sql`${issues.createdAt}::date >= ${from}`,
                sql`${issues.createdAt}::date <= ${to}`,
              ),
            )
            .groupBy(issues.machineId, psMachines.code, psMachines.name, issues.category)
            .having(sql`COUNT(*) >= 3`);

          return (result as any[]).map((r) => ({
            machineId: r.machineId,
            code: r.code,
            name: r.name,
            category: r.category,
            count: Number(r.count),
            lastAt: r.lastAt ? new Date(r.lastAt).toISOString() : null,
            needsCheck: Number(r.count) >= 3,
          })) as RecurringIssueRow[];
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: { from, to, rows } });
    });
}

// ---------------------------------------------------------------------------
// Escalation app (P7.2) — SLA timers + staleness flags
//
//   GET  /escalation/rules   — list escalation rules (Tier 3).
//   PUT  /escalation/rules   — upsert a rule per severity (Tier 2, idem).
//   GET  /escalation/overdue — issues past their ack/resolve SLA (Tier 3).
//   POST /escalation/run     — cron: flag overdue issues, emit ESCALATION_TRIGGERED
//                              (Tier 2, idem, outbox).
// ---------------------------------------------------------------------------
const escalationRuleSchema = z
  .object({
    severity: z.enum(['stops_production', 'at_risk', 'fyi']),
    ackWithinMin: z.number().int().min(1).max(1440),
    resolveWithinMin: z.number().int().min(1).max(10080),
    escalateToRole: z.string().trim().min(1).max(64),
  })
  .strict();

// B3-016: single source of truth for the fallback SLA when a tenant has not
// configured a rule for a severity. Previously duplicated as inline magic
// numbers (`{ ack: 15, resolve: 120 }` / `{ ackWithinMin: 15, ... }`) in two
// handlers, which could silently drift apart.
const DEFAULT_SLA = {
  ackWithinMin: 15,
  resolveWithinMin: 120,
  escalateToRole: 'production_manager',
} as const;

export interface EscalationRuleRow {
  id: string;
  severity: string;
  ackWithinMin: number;
  resolveWithinMin: number;
  escalateToRole: string;
}

export interface OverdueIssueRow {
  id: string;
  title: string;
  severity: string;
  status: string;
  machineId: string | null;
  createdAt: string;
  ageMin: number;
  ackWithinMin: number;
  resolveWithinMin: number;
  breach: 'ack' | 'resolve';
}

function buildEscalationApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- list rules (Tier 3) ----
    .get('/escalation/rules', guard('read', 'Issue'), async (c) => {
      const a = c.get('actor') as Actor;
      const rows = await tx(
        a,
        (db) =>
          db
            .select({
              id: escalationRules.id,
              severity: escalationRules.severity,
              ackWithinMin: escalationRules.ackWithinMin,
              resolveWithinMin: escalationRules.resolveWithinMin,
              escalateToRole: escalationRules.escalateToRole,
            })
            .from(escalationRules)
            .where(eq(escalationRules.tenantId, a.tenantId)),
        true,
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows as EscalationRuleRow[] });
    })
    // ---- upsert a rule (Tier 2, idem) ----
    .put(
      '/escalation/rules',
      guard('update', 'Issue'),
      idempotencyMiddleware(),
      zValidator('json', escalationRuleSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof escalationRuleSchema>;

        const result = await tx(a, async (db) => {
          // B3-015: atomic upsert. The previous read-then-write (SELECT then
          // INSERT/UPDATE) raced two concurrent PUTs into a duplicate-key error
          // or a lost update. `ON CONFLICT (tenant_id, severity) DO UPDATE`
          // makes the whole operation a single atomic statement.
          const [row] = await db
            .insert(escalationRules)
            .values({
              tenantId: a.tenantId,
              severity: body.severity,
              ackWithinMin: body.ackWithinMin,
              resolveWithinMin: body.resolveWithinMin,
              escalateToRole: body.escalateToRole,
            })
            .onConflictDoUpdate({
              target: [escalationRules.tenantId, escalationRules.severity],
              set: {
                ackWithinMin: body.ackWithinMin,
                resolveWithinMin: body.resolveWithinMin,
                escalateToRole: body.escalateToRole,
              },
            })
            .returning();

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'EscalationRule',
            entityId: row.id,
            action: 'upsert',
            performedBy: a.userId,
            newValues: body,
          });

          return row;
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- overdue issues (Tier 3) ----
    .get('/escalation/overdue', guard('read', 'Issue'), async (c) => {
      const a = c.get('actor') as Actor;

      const rows = await tx(
        a,
        async (db) => {
          const rules = (await db
            .select({
              severity: escalationRules.severity,
              ackWithinMin: escalationRules.ackWithinMin,
              resolveWithinMin: escalationRules.resolveWithinMin,
            })
            .from(escalationRules)
            .where(eq(escalationRules.tenantId, a.tenantId))) as Array<{
            severity: string;
            ackWithinMin: number;
            resolveWithinMin: number;
          }>;

          const ruleMap = new Map<string, { ack: number; resolve: number }>();
          rules.forEach((r) =>
            ruleMap.set(r.severity, { ack: r.ackWithinMin, resolve: r.resolveWithinMin }),
          );

          const open = (await db
            .select({
              id: issues.id,
              title: issues.title,
              severity: issues.severity,
              status: issues.status,
              machineId: issues.machineId,
              createdAt: issues.createdAt,
            })
            .from(issues)
            .where(
              and(
                eq(issues.tenantId, a.tenantId),
                inArray(issues.status, ['reported', 'acknowledged', 'in_progress']),
              ),
            )) as Array<{
            id: string;
            title: string;
            severity: string;
            status: string;
            machineId: string | null;
            createdAt: Date;
          }>;

          const now = Date.now();
          const out: OverdueIssueRow[] = [];
          open.forEach((i) => {
            // B3-016: fall back to the shared DEFAULT_SLA constant, not an
            // inline magic number duplicated across handlers.
            const rule = ruleMap.get(i.severity) ?? {
              ack: DEFAULT_SLA.ackWithinMin,
              resolve: DEFAULT_SLA.resolveWithinMin,
            };
            const ageMin = Math.floor((now - new Date(i.createdAt).getTime()) / 60000);
            const ackBreach = i.status === 'reported' && ageMin > rule.ack;
            const resolveBreach = ageMin > rule.resolve;
            if (ackBreach || resolveBreach) {
              out.push({
                id: i.id,
                title: i.title,
                severity: i.severity,
                status: i.status,
                machineId: i.machineId,
                createdAt: new Date(i.createdAt).toISOString(),
                ageMin,
                ackWithinMin: rule.ack,
                resolveWithinMin: rule.resolve,
                breach: resolveBreach ? 'resolve' : 'ack',
              });
            }
          });
          return out;
        },
        true,
      );

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    })
    // ---- cron: run escalation sweep (Tier 2, idem, outbox) ----
    .post(
      '/escalation/run',
      guard('update', 'Issue'),
      idempotencyMiddleware(),
      async (c) => {
        const a = c.get('actor') as Actor;

        const result = await tx(a, async (db) => {
          const rules = (await db
            .select({
              severity: escalationRules.severity,
              ackWithinMin: escalationRules.ackWithinMin,
              resolveWithinMin: escalationRules.resolveWithinMin,
              escalateToRole: escalationRules.escalateToRole,
            })
            .from(escalationRules)
            .where(eq(escalationRules.tenantId, a.tenantId))) as Array<{
            severity: string;
            ackWithinMin: number;
            resolveWithinMin: number;
            escalateToRole: string;
          }>;

          const ruleMap = new Map<string, (typeof rules)[number]>();
          rules.forEach((r) => ruleMap.set(r.severity, r));

          const open = (await db
            .select({
              id: issues.id,
              title: issues.title,
              severity: issues.severity,
              status: issues.status,
              machineId: issues.machineId,
              createdAt: issues.createdAt,
            })
            .from(issues)
            .where(
              and(
                eq(issues.tenantId, a.tenantId),
                inArray(issues.status, ['reported', 'acknowledged', 'in_progress']),
              ),
            )) as Array<{
            id: string;
            title: string;
            severity: string;
            status: string;
            machineId: string | null;
            createdAt: Date;
          }>;

          const now = Date.now();
          // PSC-N1: dedupe window — a repeated sweep must not re-emit
          // ESCALATION_TRIGGERED for the same issue. We look back over the
          // outbox for a recent escalation of the same aggregate and skip it.
          const DEDUPE_WINDOW_MS = 30 * 60 * 1000;
          const since = new Date(now - DEDUPE_WINDOW_MS);
          const recent = (await db
            .select({ aggregateId: outboxEvents.aggregateId })
            .from(outboxEvents)
            .where(
              and(
                eq(outboxEvents.tenantId, a.tenantId),
                eq(outboxEvents.eventType, 'ESCALATION_TRIGGERED'),
                gte(outboxEvents.createdAt, since),
              ),
            )) as Array<{ aggregateId: string }>;
          const alreadyEscalated = new Set<string>(recent.map((r) => r.aggregateId));

          let escalated = 0;
          let skipped = 0;
          for (const i of open) {
            // B3-016: shared DEFAULT_SLA fallback (no inline magic numbers).
            const rule = ruleMap.get(i.severity) ?? DEFAULT_SLA;
            const ageMin = Math.floor((now - new Date(i.createdAt).getTime()) / 60000);
            const breach =
              (i.status === 'reported' && ageMin > rule.ackWithinMin) ||
              ageMin > rule.resolveWithinMin;
            if (!breach) continue;
            // PSC-N1: skip if this issue was already escalated within the window.
            if (alreadyEscalated.has(i.id)) {
              skipped += 1;
              continue;
            }

            await enqueueOutbox(db, a, {
              eventType: 'ESCALATION_TRIGGERED',
              aggregateId: i.id,
              payload: {
                issueId: i.id,
                severity: i.severity,
                status: i.status,
                machineId: i.machineId,
                ageMin,
                escalateToRole: rule.escalateToRole,
              },
            });
            escalated += 1;
          }
          return { escalated, skipped, checked: (open as any[]).length };
        });

        return c.json({ data: result });
      },
    );
}

// ---------------------------------------------------------------------------
// Admin app (P7.3) — machine/group CRUD + QR sticker data + config
//
//   GET    /admin/machines        — list machines (Tier 3).
//   POST   /admin/machines        — create machine (Tier 1, idem).
//   PATCH  /admin/machines/:id    — update machine (Tier 1, idem).
//   DELETE /admin/machines/:id    — soft-delete machine (Tier 1, idem).
//   GET    /admin/groups          — list machine groups (Tier 3).
//   POST   /admin/groups          — create group (Tier 1, idem).
//   GET    /admin/qr-stickers     — QR sticker payloads for printing (Tier 3).
// ---------------------------------------------------------------------------
const adminMachineSchema = z
  .object({
    code: z.string().trim().min(1).max(32),
    name: z.string().trim().min(1).max(120),
    groupId: z.string().uuid().nullish(),
    capacityPerShift: z.number().int().min(0).default(0),
    cycleTimeSeconds: z.number().int().min(0).nullish(),
    activeCavities: z.number().int().min(0).nullish(),
    capacityBufferPct: z.number().int().min(0).max(100).default(15),
    shiftDurationMinutes: z.number().int().min(1).max(1440).default(480),
    minElapsedMinutes: z.number().int().min(1).max(1440).default(15),
  })
  .strict();

const adminMachinePatchSchema = adminMachineSchema.partial().strict();

const adminGroupSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).nullish(),
  })
  .strict();

export interface AdminMachineRow {
  id: string;
  code: string;
  name: string;
  groupId: string | null;
  capacityPerShift: number;
  cycleTimeSeconds: number | null;
  activeCavities: number | null;
  capacityBufferPct: number;
  shiftDurationMinutes: number;
  minElapsedMinutes: number;
  qrToken: string | null;
}

export interface QrStickerRow {
  machineId: string;
  code: string;
  name: string;
  qrToken: string;
  url: string;
}

function buildAdminApp() {
  return new Hono<{ Variables: { actor: Actor } }>()
    // ---- list machines (Tier 3) ----
    .get('/admin/machines', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const rows = await tx(
        a,
        (db) =>
          db
            .select({
              id: psMachines.id,
              code: psMachines.code,
              name: psMachines.name,
              groupId: psMachines.groupId,
              capacityPerShift: psMachines.capacityPerShift,
              cycleTimeSeconds: psMachines.cycleTimeSeconds,
              activeCavities: psMachines.activeCavities,
              capacityBufferPct: psMachines.capacityBufferPct,
              shiftDurationMinutes: psMachines.shiftDurationMinutes,
              minElapsedMinutes: psMachines.minElapsedMinutes,
              qrToken: psMachines.qrToken,
            })
            .from(psMachines)
            .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt))),
        true,
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows as AdminMachineRow[] });
    })
    // ---- create machine (Tier 1, idem) ----
    .post(
      '/admin/machines',
      guard('create', 'Machine'),
      idempotencyMiddleware(),
      zValidator('json', adminMachineSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof adminMachineSchema>;

        const result = await tx(a, async (db) => {
          const [row] = await db
            .insert(psMachines)
            .values({
              tenantId: a.tenantId,
              code: body.code,
              name: body.name,
              groupId: body.groupId ?? null,
              capacityPerShift: body.capacityPerShift,
              cycleTimeSeconds: body.cycleTimeSeconds ?? null,
              activeCavities: body.activeCavities ?? null,
              capacityBufferPct: body.capacityBufferPct,
              shiftDurationMinutes: body.shiftDurationMinutes,
              minElapsedMinutes: body.minElapsedMinutes,
              qrToken: sql`gen_random_uuid()::text`,
            })
            .returning();

          await enqueueOutbox(db, a, {
            eventType: 'MACHINE_CREATED',
            aggregateId: (row as any).id,
            payload: { machineId: (row as any).id, code: body.code },
          });

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'Machine',
            entityId: (row as any).id,
            action: 'create',
            performedBy: a.userId,
            newValues: body,
          } as any);

          return row;
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- update machine (Tier 1, idem) ----
    .patch(
      '/admin/machines/:id',
      guard('update', 'Machine'),
      idempotencyMiddleware(),
      zValidator('json', adminMachinePatchSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const id = c.req.param('id');
        const body = c.req.valid('json' as never) as z.infer<typeof adminMachinePatchSchema>;

        const result = await tx(a, async (db) => {
          const [row] = await db
            .update(psMachines)
            .set({ ...body, updatedAt: new Date() })
            .where(and(eq(psMachines.id, id), eq(psMachines.tenantId, a.tenantId)))
            .returning();
          if (!row) throw new AppError(404, 'NOT_FOUND', 'Machine not found');

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'Machine',
            entityId: id,
            action: 'update',
            performedBy: a.userId,
            newValues: body,
          } as any);

          return row;
        });

        return c.json({ data: result });
      },
    )
    // ---- soft-delete machine (Tier 1, idem) ----
    .delete(
      '/admin/machines/:id',
      guard('delete', 'Machine'),
      idempotencyMiddleware(),
      async (c) => {
        const a = c.get('actor') as Actor;
        const id = c.req.param('id');

        const result = await tx(a, async (db) => {
          const [row] = await db
            .update(psMachines)
            .set({ deletedAt: new Date(), updatedAt: new Date() })
            .where(and(eq(psMachines.id, id), eq(psMachines.tenantId, a.tenantId)))
            .returning();
          if (!row) throw new AppError(404, 'NOT_FOUND', 'Machine not found');

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'Machine',
            entityId: id,
            action: 'delete',
            performedBy: a.userId,
          } as any);

          return row;
        });

        return c.json({ data: { id } });
      },
    )
    // ---- list groups (Tier 3) ----
    .get('/admin/groups', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const rows = await tx(
        a,
        (db) =>
          db
            .select({
              id: machineGroups.id,
              name: machineGroups.name,
              description: machineGroups.description,
            })
            .from(machineGroups)
            .where(eq(machineGroups.tenantId, a.tenantId)),
        true,
      );
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: rows });
    })
    // ---- create group (Tier 1, idem) ----
    .post(
      '/admin/groups',
      guard('create', 'Machine'),
      idempotencyMiddleware(),
      zValidator('json', adminGroupSchema as any),
      async (c) => {
        const a = c.get('actor') as Actor;
        const body = c.req.valid('json' as never) as z.infer<typeof adminGroupSchema>;

        const result = await tx(a, async (db) => {
          const [row] = await db
            .insert(machineGroups)
            .values({
              tenantId: a.tenantId,
              name: body.name,
              description: body.description ?? null,
            })
            .returning();

          await writeAudit(db, {
            tenantId: a.tenantId,
            entityType: 'MachineGroup',
            entityId: (row as any).id,
            action: 'create',
            performedBy: a.userId,
            newValues: body,
          } as any);

          return row;
        });

        return c.json({ data: result }, 201);
      },
    )
    // ---- QR sticker payloads (Tier 3) ----
    .get('/admin/qr-stickers', guard('read', 'Machine'), async (c) => {
      const a = c.get('actor') as Actor;
      const rows = await tx(
        a,
        (db) =>
          db
            .select({
              machineId: psMachines.id,
              code: psMachines.code,
              name: psMachines.name,
              qrToken: psMachines.qrToken,
            })
            .from(psMachines)
            .where(and(eq(psMachines.tenantId, a.tenantId), isNull(psMachines.deletedAt))),
        true,
      );

      const stickers: QrStickerRow[] = (rows as Array<{
        machineId: string;
        code: string;
        name: string;
        qrToken: string | null;
      }>)
        // Type predicate narrows `qrToken` to `string` for the map below.
        .filter((r): r is { machineId: string; code: string; name: string; qrToken: string } =>
          Boolean(r.qrToken),
        )
        .map((r) => ({
          machineId: r.machineId,
          code: r.code,
          name: r.name,
          qrToken: r.qrToken,
          url: `/kiosk?qr=${r.qrToken}`,
        }));

      c.header('Cache-Control', 'no-store, no-cache, must-revalidate');
      return c.json({ data: stickers });
    });
}

// ---------------------------------------------------------------------------
// Session / role-routing app (P2.1)
// ---------------------------------------------------------------------------
function buildSessionApp() {
  return new Hono<{ Variables: { actor: Actor } }>().get('/ps/me', async (c) => {
    const a = c.get('actor') as Actor;
    // B3-012: `Actor` has no `roles` array — it carries a single `roleCode`.
    // The previous `(a as any).roles ?? []` always evaluated to `[]`, so the
    // role-based landing was dead code and every user fell through to the
    // default. Use the real field.
    const roles = a.roleCode ? [a.roleCode] : [];
    const { landing, fab } = resolveRoleLanding(roles);
    return c.json({
      data: {
        userId: a.userId,
        tenantId: a.tenantId,
        roles,
        landing,
        fab,
      },
    });
  });
}

export function buildProductionSchedulingHonoApp(auth: Auth) {
  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildIssuesApp())
    .route('/', buildQrApp())
    .route('/', buildProductionEntryApp())
    .route('/', buildPulseApp())
    .route('/', buildMachineFinderApp())
    .route('/', buildMachineStatusApp())
    .route('/', buildQtyHeartbeatApp())
    .route('/', buildShiftChecklistApp())
    .route('/', buildShiftCronApp())
    .route('/', buildStagingApp())
    .route('/', buildOrdersApp())
    .route('/', buildMaterialsApp())
    .route('/', buildPlanningApp())
    .route('/', buildAnalyticsApp())
    .route('/', buildEscalationApp())
    .route('/', buildAdminApp())
    .route('/', buildSessionApp());
}
