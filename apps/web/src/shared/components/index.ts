export { StreamingText } from './StreamingText';
export type { StreamingTextProps } from './StreamingText';

export { PromptBuilder, promptBuilderSchema } from './PromptBuilder';
export type { PromptBuilderFormValues, PromptBuilderProps } from './PromptBuilder';

// Modular prompt builder subcomponents
export * from './prompt-builder';

export { RequireAuth } from './RequireAuth';
export { SanitizedHtml } from './SanitizedHtml';

export { EntityTable } from './EntityTable';
export type { ColumnDef, EntityTableProps } from './EntityTable';

// §1I Rule #23 (P1): named virtualized-table entry point (delegates to EntityTable).
export { VirtualizedDataTable } from './VirtualizedDataTable';
export type { VirtualizedDataTableProps } from './VirtualizedDataTable';

export { EntityDrawer } from './EntityDrawer';
export type { EntityDrawerProps, TabItem } from './EntityDrawer';

export { AuditHistoryDrawer } from './AuditHistoryDrawer';
export type { AuditHistoryDrawerProps, AuditRecord } from './AuditHistoryDrawer';

// NOTE: ApprovalPanel / ImportWizard are identity-domain components and now live in
// `modules/identity` (import them from there). They are intentionally NOT re-exported
// here — the shared layer must not depend on a domain module (layering rule).

export { EmptyState } from './EmptyState';
export type { EmptyStateProps } from './EmptyState';

export { QueryErrorState } from './QueryErrorState';
export type { QueryErrorStateProps } from './QueryErrorState';
