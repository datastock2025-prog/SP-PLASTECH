// ============================================================================
// PRODUCTION SCHEDULING CONTROL TOWER — PUBLIC API
// apps/web/src/modules/production-scheduling/index.ts
//
// Feature-driven module boundary (§1G Rule #6). Other modules import ONLY
// from this file — never from `./components/*` or `./model/*` directly.
// ============================================================================

// Routes + lazy screens
export {
  ProductionSchedulingViews,
  KioskViews,
  PulseHomeView,
  MachineFinderView,
  ShiftChecklistView,
  StagingApprovalQueueView,
  SalesDemandPoolView,
  RmStoreView,
  PlanningConvergenceView,
  ControlTowerView,
  BulkGridView,
  IssueDetailView,
  AdminQrView,
  productionSchedulingRoutes,
} from './routes';

// API client (§1G Rule #7 — consumes the one shared transport)
export { pscApi, newIdempotencyKey } from './api/pscApi';
// NOTE: IssueSeverity / IssueStatus are already exported from ./model/tokens
// (the design-token SSOT) — do not re-export them here (duplicate identifier).
export type {
  IssueDept,
  IssueCategory,
  ImpactType,
  ComputedImpact,
  IssueInput,
  IssueRow,
  IssueDetail,
  MachineRow,
  MachineGroupRow,
  ProductRow,
  ProductionEntryInput,
  PsMe,
  PulseAttention,
  PulseData,
  MachineFinderRow,
  MachineFinderResult,
  MachineDayDetail,
  MachineStatusInput,
  QtyHeartbeatInput,
  OrderStatus,
  OrderShortfallLine,
  OrderFeasibility,
  OrderRow,
  OrderCreateInput,
  OrderImportRow,
  OrderImportResult,
  MaterialTxnType,
  MaterialTxnInput,
  MaterialTxnResult,
  MaterialTodayRow,
  PlanningConflictKind,
  PlanningConflictSeverity,
  PlanningConflictOption,
  PlanningConflict,
  PlanningReadiness,
  PlanningGenerateInput,
  PlanningGenerateResult,
  PlanningPublishInput,
  PlanningPublishResult,
  PlanningNudgeInput,
  PlanningBulkUpdateInput,
  PlanningBulkUpdateResult,
  HeatmapCell,
  HeatmapData,
  PlannedVsActualRow,
  DowntimeRow,
  RecurringIssueRow,
  EscalationRuleRow,
  EscalationRuleInput,
  OverdueIssueRow,
  AdminMachineRow,
  AdminMachineInput,
  AdminGroupRow,
  QrStickerRow,
} from './api/pscApi';

// Offline draft store (§1I Rule #22)
export { draftStore } from './model/draftStore';
export type { IssueDraft } from './model/draftStore';

// Offline mutation queue (§1I Rule #22 + §1P.5 — Tier-1 writes survive offline)
export { mutationQueue } from './model/mutationQueue';
export type { QueuedMutation, MutationKind } from './model/mutationQueue';

// Kiosk screens (QR scan → production input, no login)
export { KioskScreen } from './screens/KioskScreen';
export { QrKioskEntry, readKioskBinding, clearKioskBinding } from './screens/QrKioskEntry';
export type { KioskBinding } from './screens/QrKioskEntry';
export {
  ProductionInputKiosk,
  currentShift,
  todayIso,
  readOperatorName,
  writeOperatorName,
} from './screens/ProductionInputKiosk';

// Phase 3 screens — Mobile Pulse Home (Screen 2) + Machine Finder/Detail (Screen 3)
export { PulseHome } from './screens/PulseHome';
export { MachineFinder } from './screens/MachineFinder';

// Phase 4 screens — Shift Start Checklist (Screen 4) + Staging Approval Queue (Screen 4b)
export { ShiftChecklist } from './screens/ShiftChecklist';
export type { ShiftChecklistProps, ChecklistRow, ChecklistData } from './screens/ShiftChecklist';
export { StagingApprovalQueue } from './screens/StagingApprovalQueue';
export type { StagingApprovalQueueProps } from './screens/StagingApprovalQueue';

// Phase 5 screens — Sales Demand Pool (Screen 5) + RM Store (Screen 6)
export { SalesDemandPool } from './screens/SalesDemandPool';
export type { SalesDemandPoolProps } from './screens/SalesDemandPool';
export { RmStore } from './screens/RmStore';
export type { RmStoreProps } from './screens/RmStore';

// Phase 6 screens — Planning Convergence (Screen 7) + Desktop Control Tower (Screen 8)
export { PlanningConvergence } from './screens/PlanningConvergence';
export type { PlanningConvergenceProps } from './screens/PlanningConvergence';
export { ControlTower } from './screens/ControlTower';
export type { ControlTowerProps } from './screens/ControlTower';

// Phase 7 screens — Bulk Grid (Screen 9) + Issue Detail (Screen 10) + Admin & QR (Screen 11)
export { BulkGrid } from './screens/BulkGrid';
export type { BulkGridProps } from './screens/BulkGrid';
// NOTE: the `IssueDetail` *type* is already exported from ./api/pscApi above —
// alias the screen component to avoid a duplicate identifier.
export { IssueDetail as IssueDetailScreen } from './screens/IssueDetail';
export type { IssueDetailProps } from './screens/IssueDetail';
export { AdminQr } from './screens/AdminQr';
export type { AdminQrProps } from './screens/AdminQr';

// Design tokens (the one visual language)
export {
  MACHINE_DAY_STATUS_TOKENS,
  ISSUE_SEVERITY_TOKENS,
  ISSUE_STATUS_TOKENS,
  SCHEDULE_ENTRY_STATUS_TOKENS,
  ORDER_PRIORITY_TOKENS,
  PROVENANCE_TOKENS,
  SPACE,
  RADIUS,
  TYPE,
  LAYOUT,
  TOUCH_TARGET_PX,
  formatQty,
  pct,
  resolveStatusToken,
} from './model/tokens';
export type {
  MachineDayStatus,
  IssueSeverity,
  IssueStatus,
  ScheduleEntryStatus,
  OrderPriority,
  ProvenanceSource,
  StatusToken,
  ProvenanceToken,
} from './model/tokens';

// Base component library
export * from './components/ui';
