// ============================================================================
// PRODUCTION SCHEDULING CONTROL TOWER — API client
// apps/web/src/modules/production-scheduling/api/pscApi.ts
//
// §1G Rule #7 — ONE HTTP client. This module never declares a transport; it
// consumes the canonical `api` singleton from shared/api/http.ts.
//
// §1P.5 — every mutating call sends a STABLE `Idempotency-Key` so a retry
// (offline replay, double-tap, flaky network) can never create a duplicate
// issue. The key is generated once per draft and reused on every retry.
// ============================================================================
import { api } from '../../../shared/api/http';

// ---------------------------------------------------------------------------
// Types — mirror the server contract (issuesService.ts + productionScheduling.hono.ts)
// ---------------------------------------------------------------------------
export type IssueDept = 'production' | 'sales' | 'rm_store';
export type IssueCategory =
  | 'machine_down'
  | 'material_short'
  | 'quality_hold'
  | 'order_change'
  | 'manpower'
  | 'other';
export type IssueSeverity = 'stops_production' | 'at_risk' | 'fyi';
export type IssueStatus = 'reported' | 'acknowledged' | 'in_progress' | 'resolved' | 'closed';
export type ImpactType = 'blocked' | 'delayed' | 'reduced';

export interface ComputedImpact {
  impactType: ImpactType;
  entryId?: string | null;
  orderId?: string | null;
  machineId?: string | null;
  materialId?: string | null;
  affectedQty?: string | number | null;
  note?: string | null;
}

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
  date?: string | null;
  shift?: string | null;
}

export interface IssueRow {
  id: string;
  dept: IssueDept;
  category: IssueCategory;
  title: string;
  severity: IssueSeverity;
  status: IssueStatus;
  machineId?: string | null;
  orderId?: string | null;
  materialId?: string | null;
  reportedBy?: string | null;
  assignedTo?: string | null;
  eta?: string | null;
  createdAt?: string;
  resolvedAt?: string | null;
}

export interface IssueDetail extends IssueRow {
  impacts: ComputedImpact[];
  updates: Array<{ id: string; body: string; authorId?: string | null; createdAt?: string }>;
}

export interface MachineRow {
  id: string;
  code: string;
  name: string;
  groupId?: string | null;
  qrToken?: string | null;
}

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  unit: string;
  standardBatchSize?: number;
}

export interface ProductionEntryInput {
  machineId: string;
  productId: string;
  date: string;
  shift: string;
  /** Operator name — there is no login, so the operator identifies by name. */
  operatorName: string;
  producedQty: number;
  rejectedQty: number;
  downtimeMinutes: number;
  downtimeReason?: string | null;
  rejectionReason?: string | null;
  note?: string | null;
}

export interface MachineGroupRow {
  id: string;
  code: string;
  name: string;
}

export interface PsMe {
  userId: string;
  tenantId: string;
  roles: string[];
  landing: string;
  fab: string | null;
}

// ---------------------------------------------------------------------------
// Phase 3 types — pulse, machine finder/detail, status, qty heartbeat
// ---------------------------------------------------------------------------
export type MachineDayStatus = 'assumed' | 'confirmed' | 'down' | 'maintenance' | 'idle';

export interface PulseAttention {
  machineId: string;
  code: string;
  name: string;
  status: MachineDayStatus;
  plannedQty: number;
  producedQty: number;
  reason: string;
}

export interface PulseData {
  date: string;
  shift: string;
  counts: Record<string, number>;
  hero: { plannedTotal: number; producedTotal: number; pct: number };
  needsAttention: PulseAttention[];
  machineCount: number;
}

export interface MachineFinderRow extends MachineRow {
  dayStatus: MachineDayStatus;
}

export interface MachineFinderResult {
  total: number;
  rows: MachineFinderRow[];
}

export interface MachineDayDetail {
  machine: MachineRow & { capacityPerShift?: number; productCapability?: string[] };
  dayStatus: { status: MachineDayStatus; source?: string };
  entry: {
    id: string;
    plannedQty?: string | number;
    producedQty?: string | number;
    rejectedQty?: string | number;
    status?: string;
  } | null;
}

export interface MachineStatusInput {
  status: MachineDayStatus;
  date: string;
  shift: string;
  note?: string | null;
  issueId?: string | null;
}

// ---------------------------------------------------------------------------
// §3.1 — Staging Queue types (operator submit → supervisor batch approval)
// ---------------------------------------------------------------------------
export type StagingStatus = 'pending' | 'approved' | 'rejected';
// Phase 4 — Shift Start Checklist (Screen 4)
export interface ShiftChecklistRow {
  machineId: string;
  code: string;
  name: string;
  groupId: string | null;
  status: MachineDayStatus;
  source: string;
  plannedQty: number;
  producedQty: number;
  hasEntry: boolean;
}

export interface ShiftChecklistData {
  date: string;
  shift: string;
  total: number;
  counts: {
    assumed: number;
    down: number;
    maintenance: number;
    needsCheck: number;
  };
  sections: {
    assumed: ShiftChecklistRow[];
    down: ShiftChecklistRow[];
    maintenance: ShiftChecklistRow[];
    needsCheck: ShiftChecklistRow[];
  };
}

export type AnomalyFlag =
  | 'over_production'
  | 'impossible_rate'
  | 'rapid_repeat'
  | 'high_rejection'
  | 'exceeds_cycle_rate'
  | 'cavity_multiple_mismatch'
  | 'missing_cycle_time_master';

export interface StagingSubmitInput {
  machineId: string;
  productId?: string | null;
  workOrderId?: string | null;
  scheduleEntryId?: string | null;
  date: string;
  shift: string;
  goodQty: number;
  rejectedQty: number;
  operatorName: string;
  operatorId?: string | null;
  deviceMeta?: Record<string, unknown> | null;
}

export interface StagingRow {
  id: string;
  machineId: string;
  productId: string | null;
  workOrderId: string | null;
  scheduleEntryId: string | null;
  date: string;
  shift: string;
  goodQty: string;
  rejectedQty: string;
  operatorName: string;
  submittedAt: string;
  anomalyFlags: AnomalyFlag[];
  capacitySnapshot: Record<string, unknown> | null;
  status: StagingStatus;
  approvedGoodQty: string | null;
  approvedRejectedQty: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
}

export interface QtyHeartbeatInput {
  producedQty: number;
  rejectedQty: number;
  operatorName: string;
  note?: string | null;
}

// ---------------------------------------------------------------------------
// Phase 5 — Sales Demand Pool (Screen 5) + RM Store (Screen 6)
// ---------------------------------------------------------------------------
export type OrderPriority = 'urgent' | 'high' | 'normal' | 'low';
export type OrderStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';

export interface OrderShortfallLine {
  materialId: string;
  code: string;
  name: string;
  required: number;
  available: number;
  gap: number;
}

export interface OrderFeasibility {
  feasible: boolean;
  materialOk: boolean;
  capacityOk: boolean;
  shortfall: OrderShortfallLine[];
  capacityDaysNeeded: number | null;
  capacityDaysAvailable: number | null;
  reason: string | null;
}

export interface OrderRow {
  id: string;
  orderNo: string;
  customer: string;
  productId: string;
  productSku: string | null;
  productName: string | null;
  qtyOrdered: string;
  qtyProduced: string;
  priority: OrderPriority;
  dueDate: string;
  status: OrderStatus;
  notes: string | null;
  createdAt: string;
  feasibility: OrderFeasibility | null;
}

export interface OrderCreateInput {
  orderNo: string;
  customer: string;
  productId: string;
  qtyOrdered: number;
  priority: OrderPriority;
  dueDate: string;
  notes?: string | null;
}

export interface OrderImportRow {
  orderNo: string;
  customer: string;
  productSku: string;
  qtyOrdered: number;
  priority: OrderPriority;
  dueDate: string;
  notes?: string | null;
}

export interface OrderImportResult {
  created: number;
  failed: number;
  errors: Array<{ row: number; orderNo: string; error: string }>;
}

export type MaterialTxnType = 'receipt' | 'issue' | 'adjustment' | 'count';

export interface MaterialTxnInput {
  materialId: string;
  qty: number;
  machineId?: string | null;
  scheduleId?: string | null;
  refDoc?: string | null;
  photoUrl?: string | null;
  note?: string | null;
}

export interface MaterialTxnResult {
  txn: {
    id: string;
    materialId: string;
    type: MaterialTxnType;
    qty: string;
    createdAt: string;
  };
  material: {
    id: string;
    code: string;
    name: string;
    unit: string;
    currentStock: string;
    minStock: string;
  };
}

export interface MaterialTodayRow {
  materialId: string;
  code: string;
  name: string;
  unit: string;
  needed: number;
  have: number;
  gap: number;
  belowMin: boolean;
  short: boolean;
}

// ---------------------------------------------------------------------------
// Phase 6 — Planning Convergence (Screen 7) + Desktop Control Tower (Screen 8)
// ---------------------------------------------------------------------------
export type PlanningConflictKind = 'material' | 'capacity' | 'machine_down';
export type PlanningConflictSeverity = 'block' | 'warn';

export interface PlanningConflictOption {
  key: string;
  label: string;
}

export interface PlanningConflict {
  kind: PlanningConflictKind;
  severity: PlanningConflictSeverity;
  machineId: string | null;
  machineCode: string | null;
  orderId: string | null;
  orderNo: string | null;
  materialId: string | null;
  materialCode: string | null;
  detail: string;
  options: PlanningConflictOption[];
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

export interface PlanningGenerateInput {
  date: string;
  shift: string;
  dryRun?: boolean;
}

export interface PlanningGenerateResult {
  created: number;
  drafts: Array<{
    machineId: string;
    machineCode: string | null;
    orderId: string | null;
    orderNo: string | null;
    productId: string;
    plannedQty: string;
  }>;
  conflicts: PlanningConflict[];
  dryRun: boolean;
}

export interface PlanningPublishInput {
  date: string;
  shift: string;
}

export interface PlanningPublishResult {
  plan: {
    id: string;
    date: string;
    shift: string;
    version: number;
    publishedAt: string;
  };
  entries: number;
}

export interface PlanningNudgeInput {
  date: string;
  shift: string;
  machineId?: string | null;
  message: string;
}

/** Screen 9 Bulk Grid — retype planned qty across many machines in one commit. */
export interface PlanningBulkUpdateInput {
  date: string;
  shift: string;
  rows: Array<{ machineId: string; plannedQty: number }>;
}

export interface PlanningBulkUpdateResult {
  updated: number;
  inserted: number;
  total: number;
}

// ---------------------------------------------------------------------------
// Phase 7 — Analytics (Screen 8 heat map) + Escalation + Admin (Screen 11)
// ---------------------------------------------------------------------------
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

export interface HeatmapData {
  date: string;
  shift: string;
  cells: HeatmapCell[];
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
  minutes: number;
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

export interface EscalationRuleRow {
  id: string;
  severity: string;
  ackWithinMin: number;
  resolveWithinMin: number;
  escalateToRole: string;
}

export interface EscalationRuleInput {
  severity: 'stops_production' | 'at_risk' | 'fyi';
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

export interface AdminMachineInput {
  code: string;
  name: string;
  groupId?: string | null;
  capacityPerShift?: number;
  cycleTimeSeconds?: number | null;
  activeCavities?: number | null;
  capacityBufferPct?: number;
  shiftDurationMinutes?: number;
  minElapsedMinutes?: number;
}

export interface AdminGroupRow {
  id: string;
  name: string;
  description: string | null;
}

export interface QrStickerRow {
  machineId: string;
  code: string;
  name: string;
  qrToken: string;
  url: string;
}

// ---------------------------------------------------------------------------
// Idempotency key — stable per draft (§1P.5)
// ---------------------------------------------------------------------------
/**
 * Generate a stable idempotency key. Call ONCE when a draft is created and
 * reuse it for every retry of that draft. `crypto.randomUUID` is available in
 * every modern browser and in the service worker.
 */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `psc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------------------
// Unwrap helpers — the server returns `{ data }` or a bare object
// ---------------------------------------------------------------------------
function unwrap<T>(res: any): T {
  if (res && typeof res === 'object' && 'data' in res) return res.data as T;
  return res as T;
}

// ---------------------------------------------------------------------------
// API surface
// ---------------------------------------------------------------------------
export const pscApi = {
  /** GET /ps/me — role + landing for the signed-in user (P2.1). */
  me: async (): Promise<PsMe> => {
    const res = await api.get<any>('/ps/me');
    return unwrap<PsMe>(res);
  },

  /** GET /machines — the machine picker source. */
  machines: async (): Promise<MachineRow[]> => {
    const res = await api.get<any>('/machines', { params: { limit: 200 } });
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** GET /machine-groups — grouping for the machine picker. */
  machineGroups: async (): Promise<MachineGroupRow[]> => {
    const res = await api.get<any>('/machine-groups', { params: { limit: 100 } });
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /**
   * GET /machines/:id/items — the machine-scoped item dropdown (kiosk).
   * Returns ONLY the products this machine can produce (BOM-filtered), so the
   * operator never sees an item the machine cannot make.
   */
  machineItems: async (machineId: string): Promise<ProductRow[]> => {
    const res = await api.get<any>(`/machines/${encodeURIComponent(machineId)}/items`);
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /**
   * POST /production-entries — the kiosk production input (Tier 2, idempotent,
   * outbox). Sends the stable Idempotency-Key so an offline replay can never
   * double-count production (§1P.5).
   */
  createProductionEntry: async (
    input: ProductionEntryInput,
    idempotencyKey: string
  ): Promise<{ id: string }> => {
    const res = await api.post<any>('/production-entries', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<{ id: string }>(res);
  },

  /** GET /qr/:token — resolve a scanned QR token to a machine (P3, used here for deep-link). */
  resolveQr: async (token: string): Promise<MachineRow | null> => {
    const res = await api.get<any>(`/qr/${encodeURIComponent(token)}`);
    return unwrap<MachineRow | null>(res);
  },

  /**
   * POST /issues?preview=true — compute the auto-impact WITHOUT committing.
   * This is the "instant impact" step of the wizard (§1 mission): the operator
   * sees what the issue breaks before they submit.
   */
  previewIssue: async (input: IssueInput): Promise<ComputedImpact[]> => {
    const res = await api.post<any>('/issues?preview=true', input);
    const out = unwrap<any>(res);
    return Array.isArray(out) ? out : (out?.impacts ?? []);
  },

  /**
   * POST /issues — commit the issue. Sends the stable Idempotency-Key so a
   * retry can never double-create (§1P.5).
   */
  createIssue: async (input: IssueInput, idempotencyKey: string): Promise<IssueRow> => {
    const res = await api.post<any>('/issues', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<IssueRow>(res);
  },

  /** GET /issues — the severity-ordered feed. */
  listIssues: async (filters?: {
    dept?: IssueDept;
    status?: IssueStatus;
    severity?: IssueSeverity;
    limit?: number;
  }): Promise<IssueRow[]> => {
    const res = await api.get<any>('/issues', {
      params: {
        dept: filters?.dept,
        status: filters?.status,
        severity: filters?.severity,
        limit: filters?.limit ?? 100,
      },
    });
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** GET /issues/:id — issue + impacts + thread. */
  getIssue: async (id: string): Promise<IssueDetail> => {
    const res = await api.get<any>(`/issues/${encodeURIComponent(id)}`);
    return unwrap<IssueDetail>(res);
  },

  /** PATCH /issues/:id — transition status. */
  updateIssueStatus: async (id: string, status: IssueStatus, note?: string): Promise<IssueRow> => {
    const res = await api.patch<any>(`/issues/${encodeURIComponent(id)}`, { status, note });
    return unwrap<IssueRow>(res);
  },

  /** POST /issues/:id/updates — append a thread update. */
  addIssueUpdate: async (id: string, body: string): Promise<IssueDetail> => {
    const res = await api.post<any>(`/issues/${encodeURIComponent(id)}/updates`, { body });
    return unwrap<IssueDetail>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 3 — Pulse home (Screen 2) + Machine finder/detail (Screen 3)
  // -------------------------------------------------------------------------

  /** GET /pulse — ONE aggregated query for the pulse home (Tier 3). */
  pulse: async (date: string, shift: string): Promise<PulseData> => {
    const res = await api.get<any>('/pulse', { params: { date, shift } });
    return unwrap<PulseData>(res);
  },

  /** GET /machines/search — fuzzy finder, paginated (Tier 3). */
  searchMachines: async (filters: {
    q?: string;
    group?: string;
    status?: MachineDayStatus;
    date: string;
    shift: string;
    limit?: number;
    offset?: number;
  }): Promise<MachineFinderResult> => {
    const res = await api.get<any>('/machines/search', {
      params: {
        q: filters.q,
        group: filters.group,
        status: filters.status,
        date: filters.date,
        shift: filters.shift,
        limit: filters.limit ?? 50,
        offset: filters.offset ?? 0,
      },
    });
    const out = unwrap<any>(res);
    return { total: out?.total ?? 0, rows: out?.rows ?? [] };
  },

  /** GET /machines/:code/day — machine detail, fixed anatomy (Tier 3). */
  machineDay: async (code: string, date: string, shift: string): Promise<MachineDayDetail> => {
    const res = await api.get<any>(`/machines/${encodeURIComponent(code)}/day`, {
      params: { date, shift },
    });
    return unwrap<MachineDayDetail>(res);
  },

  /**
   * POST /machines/:id/status — machine-day status transition (Tier 1,
   * idempotent, outbox `MACHINE_STATUS_CHANGED`).
   */
  setMachineStatus: async (
    machineId: string,
    input: MachineStatusInput,
    idempotencyKey: string
  ): Promise<{ id: string; status: MachineDayStatus }> => {
    const res = await api.post<any>(`/machines/${encodeURIComponent(machineId)}/status`, input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<{ id: string; status: MachineDayStatus }>(res);
  },

  /**
   * POST /schedule/:entryId/production — the qty heartbeat (Tier 1, idempotent,
   * outbox `PRODUCTION_UPDATED`). ONE action, FOUR effects, ONE transaction:
   * advances the entry, updates the order, deducts BOM materials, confirms the
   * machine running (§8 acceptance test #5).
   */
  qtyHeartbeat: async (
    entryId: string,
    input: QtyHeartbeatInput,
    idempotencyKey: string
  ): Promise<{ id: string }> => {
    const res = await api.post<any>(
      `/schedule/${encodeURIComponent(entryId)}/production`,
      input,
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<{ id: string }>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 4 — Shift Start Checklist + bulk-confirm (Screen 4)
  // -------------------------------------------------------------------------

  /** GET /shift/checklist?date&shift — the supervisor's shift-start ritual (Tier 3). */
  shiftChecklist: async (date: string, shift: string): Promise<ShiftChecklistData> => {
    const res = await api.get<any>('/shift/checklist', { params: { date, shift } });
    return unwrap<ShiftChecklistData>(res);
  },

  /**
   * POST /machines/bulk-confirm — one-tap confirm a whole section
   * (Tier 1, idempotent, batch MACHINE_STATUS_CHANGED).
   */
  bulkConfirm: async (
    input: {
      machineIds: string[];
      date: string;
      shift: string;
      status: MachineDayStatus;
    },
    idempotencyKey: string
  ): Promise<{ confirmed: number; rows: Array<{ machineId: string; code: string; status: string }> }> => {
    const res = await api.post<any>('/machines/bulk-confirm', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<{ confirmed: number; rows: Array<{ machineId: string; code: string; status: string }> }>(
      res
    );
  },

  // -------------------------------------------------------------------------
  // §3.1 — Operator QR Scan (Staging Queue) & Supervisor Batch Approval
  // -------------------------------------------------------------------------

  /**
   * POST /production/staging — operator submission → Pending Staging Queue
   * (Tier 2, idempotent, outbox `PRODUCTION_STAGED`). NEVER touches the live
   * ledger; a supervisor must approve first (the Golden Rule).
   */
  submitStaging: async (
    input: StagingSubmitInput,
    idempotencyKey: string
  ): Promise<StagingRow> => {
    const res = await api.post<any>('/production/staging', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<StagingRow>(res);
  },

  /** GET /production/staging — the supervisor review queue (Tier 3). */
  listStaging: async (filters?: {
    status?: StagingStatus;
    date?: string;
    shift?: string;
  }): Promise<StagingRow[]> => {
    const res = await api.get<any>('/production/staging', {
      params: {
        status: filters?.status ?? 'pending',
        date: filters?.date,
        shift: filters?.shift,
      },
    });
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /**
   * POST /production/staging/:id/approve — approve ONE row → live ledger commit
   * (Tier 1, idempotent, outbox `PRODUCTION_APPROVED`). May edit the qty first.
   */
  approveStaging: async (
    id: string,
    input: { goodQty?: number; rejectedQty?: number },
    idempotencyKey: string
  ): Promise<StagingRow> => {
    const res = await api.post<any>(
      `/production/staging/${encodeURIComponent(id)}/approve`,
      input,
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<StagingRow>(res);
  },

  /**
   * POST /production/staging/bulk-approve — batch-approve clean rows
   * (Tier 1, idempotent, all-or-nothing ledger commit).
   */
  bulkApproveStaging: async (
    ids: string[],
    idempotencyKey: string
  ): Promise<{ approvedIds: string[]; count: number }> => {
    const res = await api.post<any>(
      '/production/staging/bulk-approve',
      { ids },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<{ approvedIds: string[]; count: number }>(res);
  },

  /**
   * POST /production/staging/:id/reject — reject with a MANDATORY reason
   * (Tier 2, idempotent, outbox `PRODUCTION_REJECTED`).
   */
  rejectStaging: async (
    id: string,
    reason: string,
    idempotencyKey: string
  ): Promise<StagingRow> => {
    const res = await api.post<any>(
      `/production/staging/${encodeURIComponent(id)}/reject`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<StagingRow>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 5 — Sales Demand Pool (Screen 5)
  // -------------------------------------------------------------------------

  /** GET /orders — list sales orders with inline feasibility (Tier 3, read). */
  orders: async (filters?: {
    status?: string;
    priority?: string;
  }): Promise<OrderRow[]> => {
    const res = await api.get<any>('/orders', { params: filters });
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** POST /orders — create a sales order (Tier 1, idempotent, outbox `ORDER_CREATED`). */
  createOrder: async (
    input: OrderCreateInput,
    idempotencyKey: string
  ): Promise<OrderRow> => {
    const res = await api.post<any>('/orders', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<OrderRow>(res);
  },

  /** PATCH /orders/:id — update a sales order (Tier 1, idempotent, outbox `ORDER_UPDATED`). */
  updateOrder: async (
    id: string,
    patch: Partial<OrderCreateInput> & { status?: OrderStatus },
    idempotencyKey: string
  ): Promise<OrderRow> => {
    const res = await api.patch<any>(
      `/orders/${encodeURIComponent(id)}`,
      patch,
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<OrderRow>(res);
  },

  /** POST /orders/import — bulk CSV import (Tier 1, idempotent, outbox `ORDERS_IMPORTED`). */
  importOrders: async (
    rows: OrderImportRow[],
    idempotencyKey: string
  ): Promise<OrderImportResult> => {
    const res = await api.post<any>(
      '/orders/import',
      { rows },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<OrderImportResult>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 5 — RM Store (Screen 6)
  // -------------------------------------------------------------------------

  /** POST /materials/receive — receive stock (Tier 1, idempotent, outbox `MATERIAL_RECEIVED`). */
  receiveMaterial: async (
    input: MaterialTxnInput,
    idempotencyKey: string
  ): Promise<MaterialTxnResult> => {
    const res = await api.post<any>('/materials/receive', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<MaterialTxnResult>(res);
  },

  /** POST /materials/issue — issue stock (Tier 1, idempotent, outbox `MATERIAL_ISSUED`). */
  issueMaterial: async (
    input: MaterialTxnInput,
    idempotencyKey: string
  ): Promise<MaterialTxnResult> => {
    const res = await api.post<any>('/materials/issue', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<MaterialTxnResult>(res);
  },

  /** POST /materials/count — physical count adjustment (Tier 1, idempotent, outbox `MATERIAL_COUNTED`). */
  countMaterial: async (
    input: {
      materialId: string;
      countedQty: number;
      refDoc?: string | null;
      note?: string | null;
    },
    idempotencyKey: string
  ): Promise<MaterialTxnResult> => {
    const res = await api.post<any>('/materials/count', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<MaterialTxnResult>(res);
  },

  /** GET /materials/today — today's need-vs-have table (Tier 3, read). */
  materialsToday: async (date: string): Promise<MaterialTodayRow[]> => {
    const res = await api.get<any>('/materials/today', { params: { date } });
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  // -------------------------------------------------------------------------
  // Phase 6 — Planning Convergence (Screen 7)
  // -------------------------------------------------------------------------

  /** GET /planning/readiness — readiness meters + conflicts (Tier 3, read). */
  planningReadiness: async (
    date: string,
    shift: string
  ): Promise<PlanningReadiness> => {
    const res = await api.get<any>('/planning/readiness', {
      params: { date, shift },
    });
    return unwrap<PlanningReadiness>(res);
  },

  /** POST /planning/generate — build a draft plan (Tier 1, idempotent). */
  planningGenerate: async (
    input: PlanningGenerateInput,
    idempotencyKey: string
  ): Promise<PlanningGenerateResult> => {
    const res = await api.post<any>('/planning/generate', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<PlanningGenerateResult>(res);
  },

  /** POST /planning/publish — freeze an immutable plan version (Tier 1, idempotent, outbox `PLAN_PUBLISHED`). */
  planningPublish: async (
    input: PlanningPublishInput,
    idempotencyKey: string
  ): Promise<PlanningPublishResult> => {
    const res = await api.post<any>('/planning/publish', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<PlanningPublishResult>(res);
  },

  /** POST /planning/nudge — send a shift nudge to the floor (Tier 2, idempotent, outbox `PLANNING_NUDGE`). */
  planningNudge: async (
    input: PlanningNudgeInput,
    idempotencyKey: string
  ): Promise<{ ok: boolean }> => {
    const res = await api.post<any>('/planning/nudge', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<{ ok: boolean }>(res);
  },

  /** POST /planning/bulk-update — retype planned qty across machines (Tier 2, idempotent). */
  planningBulkUpdate: async (
    input: PlanningBulkUpdateInput,
    idempotencyKey: string
  ): Promise<PlanningBulkUpdateResult> => {
    const res = await api.post<any>('/planning/bulk-update', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<PlanningBulkUpdateResult>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 7 — Analytics (Screen 8 heat map)
  // -------------------------------------------------------------------------

  /** GET /analytics/heatmap — machine grid coloured by day status (Tier 3). */
  analyticsHeatmap: async (date: string, shift: string): Promise<HeatmapData> => {
    const res = await api.get<any>('/analytics/heatmap', { params: { date, shift } });
    return unwrap<HeatmapData>(res);
  },

  /** GET /analytics/planned-vs-actual — per-machine planned vs produced (Tier 3). */
  analyticsPlannedVsActual: async (
    date: string,
    shift: string
  ): Promise<{ date: string; shift: string; rows: PlannedVsActualRow[] }> => {
    const res = await api.get<any>('/analytics/planned-vs-actual', {
      params: { date, shift },
    });
    return unwrap<{ date: string; shift: string; rows: PlannedVsActualRow[] }>(res);
  },

  /** GET /analytics/downtime — downtime rollup by machine / category (Tier 3). */
  analyticsDowntime: async (
    from: string,
    to: string
  ): Promise<{ from: string; to: string; rows: DowntimeRow[] }> => {
    const res = await api.get<any>('/analytics/downtime', { params: { from, to } });
    return unwrap<{ from: string; to: string; rows: DowntimeRow[] }>(res);
  },

  /** GET /analytics/recurring — recurring-issue patterns (≥3/month → needs check). */
  analyticsRecurring: async (
    from: string,
    to: string
  ): Promise<{ from: string; to: string; rows: RecurringIssueRow[] }> => {
    const res = await api.get<any>('/analytics/recurring', { params: { from, to } });
    return unwrap<{ from: string; to: string; rows: RecurringIssueRow[] }>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 7 — Escalation engine
  // -------------------------------------------------------------------------

  /** GET /escalation/rules — list escalation rules (Tier 3). */
  escalationRules: async (): Promise<EscalationRuleRow[]> => {
    const res = await api.get<any>('/escalation/rules');
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** PUT /escalation/rules — upsert a rule per severity (Tier 2, idempotent). */
  escalationUpsertRule: async (
    input: EscalationRuleInput,
    idempotencyKey: string
  ): Promise<EscalationRuleRow> => {
    const res = await api.put<any>('/escalation/rules', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<EscalationRuleRow>(res);
  },

  /** GET /escalation/overdue — issues past their ack/resolve SLA (Tier 3). */
  escalationOverdue: async (): Promise<OverdueIssueRow[]> => {
    const res = await api.get<any>('/escalation/overdue');
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** POST /escalation/run — cron sweep, emits ESCALATION_TRIGGERED (Tier 2, idempotent). */
  escalationRun: async (
    idempotencyKey: string
  ): Promise<{ escalated: number; checked: number }> => {
    const res = await api.post<any>(
      '/escalation/run',
      {},
      { headers: { 'Idempotency-Key': idempotencyKey } }
    );
    return unwrap<{ escalated: number; checked: number }>(res);
  },

  // -------------------------------------------------------------------------
  // Phase 7 — Admin & QR printing (Screen 11)
  // -------------------------------------------------------------------------

  /** GET /admin/machines — machine master list (Tier 3). */
  adminMachines: async (): Promise<AdminMachineRow[]> => {
    const res = await api.get<any>('/admin/machines');
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** POST /admin/machines — create machine (Tier 1, idempotent, outbox `MACHINE_CREATED`). */
  adminCreateMachine: async (
    input: AdminMachineInput,
    idempotencyKey: string
  ): Promise<AdminMachineRow> => {
    const res = await api.post<any>('/admin/machines', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<AdminMachineRow>(res);
  },

  /** PATCH /admin/machines/:id — update machine (Tier 1, idempotent). */
  adminUpdateMachine: async (
    id: string,
    input: Partial<AdminMachineInput>,
    idempotencyKey: string
  ): Promise<AdminMachineRow> => {
    const res = await api.patch<any>(`/admin/machines/${id}`, input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<AdminMachineRow>(res);
  },

  /** DELETE /admin/machines/:id — soft-delete machine (Tier 1, idempotent). */
  adminDeleteMachine: async (
    id: string,
    idempotencyKey: string
  ): Promise<{ id: string }> => {
    const res = await api.delete<any>(`/admin/machines/${id}`, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<{ id: string }>(res);
  },

  /** GET /admin/groups — machine groups (Tier 3). */
  adminGroups: async (): Promise<AdminGroupRow[]> => {
    const res = await api.get<any>('/admin/groups');
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },

  /** POST /admin/groups — create group (Tier 1, idempotent). */
  adminCreateGroup: async (
    input: { name: string; description?: string | null },
    idempotencyKey: string
  ): Promise<AdminGroupRow> => {
    const res = await api.post<any>('/admin/groups', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return unwrap<AdminGroupRow>(res);
  },

  /** GET /admin/qr-stickers — QR sticker payloads for printing (Tier 3). */
  adminQrStickers: async (): Promise<QrStickerRow[]> => {
    const res = await api.get<any>('/admin/qr-stickers');
    const rows = unwrap<any>(res);
    return Array.isArray(rows) ? rows : (rows?.data ?? []);
  },
};
