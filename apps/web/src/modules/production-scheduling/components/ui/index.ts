// ============================================================================
// PSC base component library — barrel.
// apps/web/src/modules/production-scheduling/components/ui/index.ts
//
// Every screen imports its primitives from here. One visual language (§1).
// ============================================================================
export { StatusBadge } from './StatusBadge';
export type { StatusBadgeProps } from './StatusBadge';

export { ProvenanceTag } from './ProvenanceTag';
export type { ProvenanceTagProps } from './ProvenanceTag';

export { ProgressRing, ProgressBar } from './ProgressRing';
export type { ProgressRingProps, ProgressBarProps } from './ProgressRing';

export { QtyStepper } from './QtyStepper';
export type { QtyStepperProps } from './QtyStepper';

export { PulseTile } from './PulseTile';
export type { PulseTileProps } from './PulseTile';

export { ReadinessMeter, overallReadiness } from './ReadinessMeter';
export type { ReadinessMeterProps, ReadinessSegment, ReadinessLevel } from './ReadinessMeter';

export { MachineCard } from './MachineCard';
export type { MachineCardProps } from './MachineCard';

export { IssueCard } from './IssueCard';
export type { IssueCardProps, IssueImpactLine } from './IssueCard';

export { ConflictCard } from './ConflictCard';
export type { ConflictCardProps, ConflictSide, ConflictAction } from './ConflictCard';

export { GroupAccordion } from './GroupAccordion';
export type { GroupAccordionProps } from './GroupAccordion';

export { TopBar, BottomNav, Fab, OfflineBanner, PendingSyncChip } from './AppShell';
export type {
  TopBarProps,
  BottomNavProps,
  BottomNavItem,
  FabProps,
  OfflineBannerProps,
  PendingSyncChipProps,
} from './AppShell';

export { UndoToast } from './UndoToast';
export type { UndoToastProps } from './UndoToast';
