/**
 * Production Scheduling Control Tower — Issues domain service (§1P.3 Tier 2).
 *
 * The heart of Phase 2: `POST /api/issues` auto-computes impacts SERVER-SIDE.
 * Given a reported issue (machine / material / order), it finds the schedule
 * entries that are actually affected and links them as `ps_issue_impacts` rows.
 * `?preview=true` runs the SAME computation and returns it WITHOUT committing —
 * so the operator sees the exact impact (order + qty) before they tap submit.
 *
 * Pure functions (no DB) live here so they are unit-testable; the DB-touching
 * orchestration is `computeImpacts` / `createIssue` / `updateIssueStatus`.
 *
 * Reliability: Tier 2 (§1P.9) — incoming idempotency + transactional outbox.
 * The outbox event is enqueued INSIDE the caller's transaction (§1P.3), so the
 * issue row and its `ISSUE_CREATED` event commit atomically.
 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema } from '../../database.js';
import { enqueueOutbox } from '../../core/query.js';
import { AppError } from '../../core/errors.js';

const { issues, issueImpacts, issueUpdates, scheduleEntries, psSalesOrders, psMachines, bom, rawMaterials } =
  schema as any;

export type IssueDept = 'production' | 'sales' | 'rm_store';
export type IssueCategory =
  | 'machine_down'
  | 'material_short'
  | 'quality'
  | 'manpower'
  | 'power'
  | 'order_change'
  | 'other';
export type IssueSeverity = 'stops_production' | 'at_risk' | 'fyi';
export type IssueStatus = 'reported' | 'acknowledged' | 'in_progress' | 'resolved' | 'closed';
export type ImpactType = 'blocked' | 'delayed' | 'reduced';

export interface IssueInput {
  dept: IssueDept;
  category: IssueCategory;
  title: string;
  severity: IssueSeverity;
  machineId?: string | null;
  orderId?: string | null;
  materialId?: string | null;
  eta?: string | null;
  assignedTo?: string | null;
}

export interface ComputedImpact {
  scheduleEntryId: string | null;
  orderId: string | null;
  impactType: ImpactType;
  affectedQty: string;
  /** Human-readable provenance for the preview card. */
  label: string;
}

/**
 * Pure: map (category, severity) → the impact type applied to affected entries.
 * A machine-down / power / material-short that stops production BLOCKS entries;
 * an at-risk issue DELAYS them; an FYI REDUCES nothing (informational only).
 */
export function deriveImpactType(category: IssueCategory, severity: IssueSeverity): ImpactType {
  if (severity === 'fyi') return 'reduced';
  if (severity === 'stops_production') return 'blocked';
  // at_risk
  if (category === 'order_change') return 'reduced';
  return 'delayed';
}

/**
 * Pure: which schedule-entry statuses are "live" (still affected by an issue).
 * Completed / carried-forward entries are historical and never re-blocked.
 */
export const LIVE_ENTRY_STATUSES = ['draft', 'published', 'running', 'blocked'] as const;

/**
 * Compute the impacts of an issue WITHOUT writing anything.
 *
 * Resolution order (first match wins, mirrors the plan §4):
 *  1. machineId  → today's live entries on that machine
 *  2. materialId → live entries whose product BOM consumes that material
 *  3. orderId    → live entries fulfilling that order
 *
 * Returns one ComputedImpact per affected entry, with the remaining (unproduced)
 * quantity as `affectedQty` — that is the quantity genuinely at risk.
 */
export async function computeImpacts(
  db: any,
  tenantId: string,
  input: IssueInput,
  date: string,
  shift: string,
): Promise<ComputedImpact[]> {
  const impactType = deriveImpactType(input.category, input.severity);
  const liveStatuses = [...LIVE_ENTRY_STATUSES];

  let entries: any[] = [];

  if (input.machineId) {
    entries = await db
      .select()
      .from(scheduleEntries)
      .where(
        and(
          eq(scheduleEntries.tenantId, tenantId),
          eq(scheduleEntries.machineId, input.machineId),
          eq(scheduleEntries.date, date),
          eq(scheduleEntries.shift, shift),
          inArray(scheduleEntries.status, liveStatuses),
        ),
      );
  } else if (input.materialId) {
    // Entries whose product consumes this material (via BOM), live today.
    const consumingProducts = await db
      .select({ productId: bom.productId })
      .from(bom)
      .where(and(eq(bom.tenantId, tenantId), eq(bom.materialId, input.materialId)));
    const productIds = consumingProducts.map((r: any) => r.productId);
    if (productIds.length > 0) {
      entries = await db
        .select()
        .from(scheduleEntries)
        .where(
          and(
            eq(scheduleEntries.tenantId, tenantId),
            inArray(scheduleEntries.productId, productIds),
            eq(scheduleEntries.date, date),
            eq(scheduleEntries.shift, shift),
            inArray(scheduleEntries.status, liveStatuses),
          ),
        );
    }
  } else if (input.orderId) {
    // Audit finding P8.1-S1: this branch previously returned EVERY live entry
    // for the order across all dates/shifts, unlike the machine/material
    // branches. Scope it to the reported day+shift so the impact list matches
    // what the operator actually sees on the board.
    entries = await db
      .select()
      .from(scheduleEntries)
      .where(
        and(
          eq(scheduleEntries.tenantId, tenantId),
          eq(scheduleEntries.orderId, input.orderId),
          eq(scheduleEntries.date, date),
          eq(scheduleEntries.shift, shift),
          inArray(scheduleEntries.status, liveStatuses),
        ),
      );
  }

  return entries.map((e: any) => {
    const planned = Number(e.plannedQty ?? 0);
    const produced = Number(e.producedQty ?? 0);
    const remaining = Math.max(0, planned - produced);
    return {
      scheduleEntryId: e.id,
      orderId: e.orderId ?? null,
      impactType,
      affectedQty: remaining.toFixed(4),
      label: `${e.date} ${e.shift} · planned ${planned} · remaining ${remaining}`,
    };
  });
}

/**
 * Create an issue + its impacts + the first thread update, all in ONE caller
 * transaction, and enqueue `ISSUE_CREATED` in the SAME transaction (§1P.3).
 * Returns the created issue row plus the impacts that were linked.
 */
export async function createIssue(
  db: any,
  actor: { tenantId: string; userId: string },
  input: IssueInput,
  date: string,
  shift: string,
): Promise<{ issue: any; impacts: ComputedImpact[] }> {
  const impacts = await computeImpacts(db, actor.tenantId, input, date, shift);

  const [issue] = await db
    .insert(issues)
    .values({
      tenantId: actor.tenantId,
      dept: input.dept,
      category: input.category,
      title: input.title,
      severity: input.severity,
      status: 'reported',
      reportedBy: actor.userId,
      assignedTo: input.assignedTo ?? null,
      machineId: input.machineId ?? null,
      orderId: input.orderId ?? null,
      materialId: input.materialId ?? null,
      eta: input.eta ? new Date(input.eta) : null,
    })
    .returning();

  if (impacts.length > 0) {
    await db.insert(issueImpacts).values(
      impacts.map((i) => ({
        tenantId: actor.tenantId,
        issueId: issue.id,
        scheduleEntryId: i.scheduleEntryId,
        orderId: i.orderId,
        impactType: i.impactType,
        affectedQty: i.affectedQty,
      })),
    );
  }

  // §1P.3 — outbox event in the SAME transaction as the domain write.
  await enqueueOutbox(db, actor, {
    eventType: 'ISSUE_CREATED',
    aggregateId: issue.id,
    payload: {
      issueId: issue.id,
      dept: issue.dept,
      category: issue.category,
      severity: issue.severity,
      machineId: issue.machineId,
      orderId: issue.orderId,
      materialId: issue.materialId,
      impactCount: impacts.length,
      affectedQty: impacts.reduce((s, i) => s + Number(i.affectedQty), 0).toFixed(4),
    },
  });

  return { issue, impacts };
}

/**
 * Transition an issue's status (acknowledge / start / resolve / close) and
 * enqueue `ISSUE_UPDATED`. Resolving stamps `resolvedAt`.
 */
/**
 * Forward-only status pipeline (audit finding P8.1-M4). The frontend already
 * renders a forward-only pipeline, but the backend accepted ANY transition —
 * a `resolved` issue could be silently moved back to `reported`, corrupting the
 * SLA/escalation history. `closed` is terminal; every other step may only move
 * forward (or stay put, which is a no-op).
 */
const STATUS_RANK: Record<IssueStatus, number> = {
  reported: 0,
  acknowledged: 1,
  in_progress: 2,
  resolved: 3,
  closed: 4,
};

export async function updateIssueStatus(
  db: any,
  actor: { tenantId: string; userId: string },
  issueId: string,
  status: IssueStatus,
  note?: string,
): Promise<any> {
  const [existing] = await db
    .select()
    .from(issues)
    .where(and(eq(issues.tenantId, actor.tenantId), eq(issues.id, issueId)))
    .limit(1);
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'Issue not found');

  const fromRank = STATUS_RANK[existing.status as IssueStatus] ?? 0;
  const toRank = STATUS_RANK[status] ?? 0;
  if (toRank < fromRank) {
    throw new AppError(
      409,
      'INVALID_TRANSITION',
      `Cannot move an issue from "${existing.status}" back to "${status}".`,
    );
  }

  const patch: Record<string, unknown> = { status, updatedAt: new Date() };
  if (status === 'resolved' || status === 'closed') patch.resolvedAt = new Date();

  const [updated] = await db
    .update(issues)
    .set(patch)
    .where(and(eq(issues.tenantId, actor.tenantId), eq(issues.id, issueId)))
    .returning();

  if (note) {
    await db.insert(issueUpdates).values({
      tenantId: actor.tenantId,
      issueId,
      userId: actor.userId,
      text: note,
    });
  }

  await enqueueOutbox(db, actor, {
    eventType: 'ISSUE_UPDATED',
    aggregateId: issueId,
    payload: { issueId, from: existing.status, to: status, note: note ?? null },
  });

  return updated;
}

/**
 * Append a thread update (text / photo / voice) to an issue and enqueue
 * `ISSUE_UPDATED` so connected clients refresh the thread via SSE.
 */
export async function addIssueUpdate(
  db: any,
  actor: { tenantId: string; userId: string },
  issueId: string,
  body: { text?: string | null; photoUrl?: string | null; voiceUrl?: string | null },
): Promise<any> {
  const [existing] = await db
    .select({ id: issues.id })
    .from(issues)
    .where(and(eq(issues.tenantId, actor.tenantId), eq(issues.id, issueId)))
    .limit(1);
  if (!existing) throw new AppError(404, 'NOT_FOUND', 'Issue not found');

  const [row] = await db
    .insert(issueUpdates)
    .values({
      tenantId: actor.tenantId,
      issueId,
      userId: actor.userId,
      text: body.text ?? null,
      photoUrl: body.photoUrl ?? null,
      voiceUrl: body.voiceUrl ?? null,
    })
    .returning();

  await enqueueOutbox(db, actor, {
    eventType: 'ISSUE_UPDATED',
    aggregateId: issueId,
    payload: { issueId, updateId: row.id, kind: body.photoUrl ? 'photo' : body.voiceUrl ? 'voice' : 'text' },
  });

  return row;
}

/**
 * List issues for the feed, newest + most severe first. Tenant-scoped.
 * `status` / `severity` / `dept` are optional filters.
 */
export async function listIssues(
  db: any,
  tenantId: string,
  filters: { status?: string; severity?: string; dept?: string; limit?: number },
): Promise<any[]> {
  const conds: any[] = [eq(issues.tenantId, tenantId)];
  if (filters.status) conds.push(eq(issues.status, filters.status));
  if (filters.severity) conds.push(eq(issues.severity, filters.severity));
  if (filters.dept) conds.push(eq(issues.dept, filters.dept));
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);

  return db
    .select()
    .from(issues)
    .where(and(...conds))
    .orderBy(
      sql`CASE ${issues.severity} WHEN 'stops_production' THEN 0 WHEN 'at_risk' THEN 1 ELSE 2 END`,
      sql`${issues.createdAt} DESC`,
    )
    .limit(limit);
}

/** Fetch one issue with its impacts + thread. Tenant-scoped. */
export async function getIssueDetail(db: any, tenantId: string, issueId: string): Promise<any> {
  const [issue] = await db
    .select()
    .from(issues)
    .where(and(eq(issues.tenantId, tenantId), eq(issues.id, issueId)))
    .limit(1);
  if (!issue) throw new AppError(404, 'NOT_FOUND', 'Issue not found');

  const impacts = await db
    .select()
    .from(issueImpacts)
    .where(and(eq(issueImpacts.tenantId, tenantId), eq(issueImpacts.issueId, issueId)));

  const thread = await db
    .select()
    .from(issueUpdates)
    .where(and(eq(issueUpdates.tenantId, tenantId), eq(issueUpdates.issueId, issueId)))
    .orderBy(sql`${issueUpdates.createdAt} ASC`);

  return { ...issue, impacts, thread };
}

/**
 * Resolve a QR token → the machine it belongs to (Screen 3 landing, §4
 * `GET /api/qr/:token`). Returns null when the token is unknown / soft-deleted.
 */
export async function resolveQrToken(db: any, tenantId: string, token: string): Promise<any | null> {
  const [machine] = await db
    .select()
    .from(psMachines)
    .where(
      and(
        eq(psMachines.tenantId, tenantId),
        eq(psMachines.qrToken, token),
        isNull(psMachines.deletedAt),
      ),
    )
    .limit(1);
  return machine ?? null;
}

// Re-export for tests / manual replay tooling.
export { psSalesOrders, rawMaterials };
