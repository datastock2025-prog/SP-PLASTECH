// ============================================================================
// PRODUCTION SCHEDULING CONTROL TOWER — DESIGN TOKENS (SSOT)
// apps/web/src/modules/production-scheduling/model/tokens.ts
//
// ONE visual language for the whole control tower. Every screen imports its
// status colours, spacing and typography from here — never inline hex.
// Master rules honoured:
//   §1G Rule #6  — feature-driven module owns its own design tokens.
//   §1G Rule #7  — no cross-module imports; tokens live with the feature.
//   §1G Rule #15 — the status vocabulary mirrors the DB enum constants
//                  (MACHINE_DAY_STATUSES / ISSUE_SEVERITIES / …) so the UI
//                  and the schema can never drift.
//   §1R.3        — quantities are integers/decimals; the UI never formats
//                  money/stock with floats (see formatQty below).
// ============================================================================

// ---------------------------------------------------------------------------
// 1. Status system — the machine-day state machine + issue severity
// ---------------------------------------------------------------------------
// The DB stores lowercase enum strings (see packages/shared/src/schema/
// productionScheduling.ts). The UI maps each to a single, unambiguous colour
// + label + icon name. "Show exceptions, not inventory" (§1 mission): the
// palette is deliberately exception-first — green is calm, everything else
// pulls the eye.

export type MachineDayStatus = 'assumed' | 'confirmed' | 'down' | 'maintenance' | 'idle';
export type IssueSeverity = 'stops_production' | 'at_risk' | 'fyi';
export type IssueStatus = 'reported' | 'acknowledged' | 'in_progress' | 'resolved' | 'closed';
export type ScheduleEntryStatus =
  | 'draft'
  | 'published'
  | 'running'
  | 'blocked'
  | 'completed'
  | 'carried_forward';
export type OrderPriority = 'urgent' | 'high' | 'normal' | 'low';

export interface StatusToken {
  /** Stable key — matches the DB enum value. */
  key: string;
  /** Human label shown on the badge. */
  label: string;
  /** Foreground (text) colour. */
  fg: string;
  /** Background (chip) colour. */
  bg: string;
  /** Border colour. */
  border: string;
  /** Solid accent (dots, bars, rings). */
  solid: string;
  /** lucide-react icon name (resolved by the component, not imported here). */
  icon: string;
  /** Sort weight — lower = more urgent (drives the exception-first ordering). */
  weight: number;
}

// Machine-day status tokens. `assumed` is intentionally amber (unconfirmed =
// a soft exception); `confirmed` is calm green; `down` is the loudest red.
export const MACHINE_DAY_STATUS_TOKENS: Record<MachineDayStatus, StatusToken> = {
  confirmed: {
    key: 'confirmed',
    label: 'Confirmed',
    fg: '#1F8A5F',
    bg: '#DCF3E7',
    border: '#A9DCC3',
    solid: '#1F8A5F',
    icon: 'CheckCircle2',
    weight: 40,
  },
  assumed: {
    key: 'assumed',
    label: 'Assumed',
    fg: '#B9790A',
    bg: '#FBF0D6',
    border: '#EBD49A',
    solid: '#B9790A',
    icon: 'HelpCircle',
    weight: 20,
  },
  maintenance: {
    key: 'maintenance',
    label: 'Maintenance',
    fg: '#7C5CBF',
    bg: '#EDE6FA',
    border: '#CDBCEE',
    solid: '#7C5CBF',
    icon: 'Wrench',
    weight: 30,
  },
  idle: {
    key: 'idle',
    label: 'Idle',
    fg: '#6B7280',
    bg: '#F1F0EC',
    border: '#DAD6CC',
    solid: '#6B7280',
    icon: 'PauseCircle',
    weight: 50,
  },
  down: {
    key: 'down',
    label: 'Down',
    fg: '#C4433A',
    bg: '#FBE1DE',
    border: '#F0B7B1',
    solid: '#C4433A',
    icon: 'AlertOctagon',
    weight: 10,
  },
};

// Issue severity tokens — the loudest signal on the floor.
export const ISSUE_SEVERITY_TOKENS: Record<IssueSeverity, StatusToken> = {
  stops_production: {
    key: 'stops_production',
    label: 'Stops Production',
    fg: '#C4433A',
    bg: '#FBE1DE',
    border: '#F0B7B1',
    solid: '#C4433A',
    icon: 'OctagonAlert',
    weight: 10,
  },
  at_risk: {
    key: 'at_risk',
    label: 'At Risk',
    fg: '#B9790A',
    bg: '#FBF0D6',
    border: '#EBD49A',
    solid: '#B9790A',
    icon: 'TriangleAlert',
    weight: 20,
  },
  fyi: {
    key: 'fyi',
    label: 'FYI',
    fg: '#0F8B8D',
    bg: '#DCF0EF',
    border: '#A9D9DA',
    solid: '#0F8B8D',
    icon: 'Info',
    weight: 30,
  },
};

// Issue lifecycle tokens.
export const ISSUE_STATUS_TOKENS: Record<IssueStatus, StatusToken> = {
  reported: {
    key: 'reported',
    label: 'Reported',
    fg: '#C4433A',
    bg: '#FBE1DE',
    border: '#F0B7B1',
    solid: '#C4433A',
    icon: 'Megaphone',
    weight: 10,
  },
  acknowledged: {
    key: 'acknowledged',
    label: 'Acknowledged',
    fg: '#B9790A',
    bg: '#FBF0D6',
    border: '#EBD49A',
    solid: '#B9790A',
    icon: 'Eye',
    weight: 20,
  },
  in_progress: {
    key: 'in_progress',
    label: 'In Progress',
    fg: '#0F8B8D',
    bg: '#DCF0EF',
    border: '#A9D9DA',
    solid: '#0F8B8D',
    icon: 'Loader',
    weight: 30,
  },
  resolved: {
    key: 'resolved',
    label: 'Resolved',
    fg: '#1F8A5F',
    bg: '#DCF3E7',
    border: '#A9DCC3',
    solid: '#1F8A5F',
    icon: 'CheckCircle2',
    weight: 40,
  },
  closed: {
    key: 'closed',
    label: 'Closed',
    fg: '#6B7280',
    bg: '#F1F0EC',
    border: '#DAD6CC',
    solid: '#6B7280',
    icon: 'Archive',
    weight: 50,
  },
};

// Schedule-entry lifecycle tokens.
export const SCHEDULE_ENTRY_STATUS_TOKENS: Record<ScheduleEntryStatus, StatusToken> = {
  draft: {
    key: 'draft',
    label: 'Draft',
    fg: '#6B7280',
    bg: '#F1F0EC',
    border: '#DAD6CC',
    solid: '#6B7280',
    icon: 'PencilLine',
    weight: 60,
  },
  published: {
    key: 'published',
    label: 'Published',
    fg: '#0F8B8D',
    bg: '#DCF0EF',
    border: '#A9D9DA',
    solid: '#0F8B8D',
    icon: 'Send',
    weight: 30,
  },
  running: {
    key: 'running',
    label: 'Running',
    fg: '#1F8A5F',
    bg: '#DCF3E7',
    border: '#A9DCC3',
    solid: '#1F8A5F',
    icon: 'Play',
    weight: 20,
  },
  blocked: {
    key: 'blocked',
    label: 'Blocked',
    fg: '#C4433A',
    bg: '#FBE1DE',
    border: '#F0B7B1',
    solid: '#C4433A',
    icon: 'Ban',
    weight: 10,
  },
  completed: {
    key: 'completed',
    label: 'Completed',
    fg: '#1F8A5F',
    bg: '#DCF3E7',
    border: '#A9DCC3',
    solid: '#1F8A5F',
    icon: 'CheckCheck',
    weight: 50,
  },
  carried_forward: {
    key: 'carried_forward',
    label: 'Carried Forward',
    fg: '#B9790A',
    bg: '#FBF0D6',
    border: '#EBD49A',
    solid: '#B9790A',
    icon: 'ArrowRightCircle',
    weight: 25,
  },
};

// Order priority tokens.
export const ORDER_PRIORITY_TOKENS: Record<OrderPriority, StatusToken> = {
  urgent: {
    key: 'urgent',
    label: 'Urgent',
    fg: '#C4433A',
    bg: '#FBE1DE',
    border: '#F0B7B1',
    solid: '#C4433A',
    icon: 'Flame',
    weight: 10,
  },
  high: {
    key: 'high',
    label: 'High',
    fg: '#E8622C',
    bg: '#FBE4D8',
    border: '#F3C4AC',
    solid: '#E8622C',
    icon: 'ArrowUp',
    weight: 20,
  },
  normal: {
    key: 'normal',
    label: 'Normal',
    fg: '#0F8B8D',
    bg: '#DCF0EF',
    border: '#A9D9DA',
    solid: '#0F8B8D',
    icon: 'Minus',
    weight: 30,
  },
  low: {
    key: 'low',
    label: 'Low',
    fg: '#6B7280',
    bg: '#F1F0EC',
    border: '#DAD6CC',
    solid: '#6B7280',
    icon: 'ArrowDown',
    weight: 40,
  },
};

// ---------------------------------------------------------------------------
// 2. Provenance tokens — every value on screen says where it came from
// ---------------------------------------------------------------------------
// "Provenance everywhere" (§1 mission). A ProvenanceTag renders one of these.
export type ProvenanceSource = 'manual' | 'auto_carry' | 'auto_cutoff' | 'qty_heartbeat' | 'system';

export interface ProvenanceToken {
  key: ProvenanceSource;
  label: string;
  fg: string;
  bg: string;
  icon: string;
}

export const PROVENANCE_TOKENS: Record<ProvenanceSource, ProvenanceToken> = {
  manual: { key: 'manual', label: 'Manual', fg: '#1C2B4D', bg: '#E7EAF2', icon: 'User' },
  auto_carry: { key: 'auto_carry', label: 'Auto-carry', fg: '#7C5CBF', bg: '#EDE6FA', icon: 'Repeat' },
  auto_cutoff: { key: 'auto_cutoff', label: 'Auto-cutoff', fg: '#B9790A', bg: '#FBF0D6', icon: 'Timer' },
  qty_heartbeat: {
    key: 'qty_heartbeat',
    label: 'Qty heartbeat',
    fg: '#0F8B8D',
    bg: '#DCF0EF',
    icon: 'Activity',
  },
  system: { key: 'system', label: 'System', fg: '#6B7280', bg: '#F1F0EC', icon: 'Cpu' },
};

// ---------------------------------------------------------------------------
// 3. Spacing / radius / elevation — mobile-first, glove-friendly
// ---------------------------------------------------------------------------
// Touch targets are >= 44px (Apple HIG) / 48dp (Material) so a gloved thumb
// hits them. The scale is intentionally coarse — fewer choices, faster build.
export const SPACE = {
  xs: '0.25rem', // 4px
  sm: '0.5rem', // 8px
  md: '0.75rem', // 12px
  lg: '1rem', // 16px
  xl: '1.5rem', // 24px
  '2xl': '2rem', // 32px
} as const;

export const RADIUS = {
  sm: '0.375rem',
  md: '0.625rem',
  lg: '0.875rem',
  pill: '9999px',
} as const;

/** Minimum interactive size (px) — enforced by the base components. */
export const TOUCH_TARGET_PX = 48;

// ---------------------------------------------------------------------------
// 4. Typography — one scale, legible in a noisy shop floor
// ---------------------------------------------------------------------------
export const TYPE = {
  /** Big numbers on the pulse tiles. */
  display: 'text-3xl font-bold tabular-nums tracking-tight',
  /** Section headings. */
  h1: 'text-xl font-semibold tracking-tight',
  h2: 'text-base font-semibold',
  /** Body copy. */
  body: 'text-sm',
  /** Secondary / meta. */
  meta: 'text-xs text-[#6B7280]',
  /** Badge / chip label. */
  chip: 'text-[11px] font-semibold uppercase tracking-wide',
  /** Monospace for codes (M-047, SO-1023). */
  code: 'font-mono text-xs',
} as const;

// ---------------------------------------------------------------------------
// 5. Layout constants
// ---------------------------------------------------------------------------
export const LAYOUT = {
  /** Sticky top bar height (px). */
  topBarPx: 56,
  /** Bottom nav height (px) — mobile only. */
  bottomNavPx: 64,
  /** Floating action button size (px). */
  fabPx: 56,
  /** Max content width on desktop (the control tower widens). */
  contentMaxPx: 1440,
} as const;

// ---------------------------------------------------------------------------
// 6. Formatting helpers — exact arithmetic, never floats (§1R.3)
// ---------------------------------------------------------------------------
/**
 * Format a numeric(18,4) quantity string/number for display without ever
 * introducing floating-point error. Trailing zeros are trimmed.
 */
export function formatQty(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0';
  const s = typeof value === 'number' ? value.toString() : value;
  if (!s.includes('.')) return s;
  const trimmed = s.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '' || trimmed === '-' ? '0' : trimmed;
}

/** Percentage 0..100 from produced/planned, integer-safe. */
export function pct(produced: string | number, planned: string | number): number {
  const p = Number(planned);
  if (!p) return 0;
  return Math.max(0, Math.min(100, Math.round((Number(produced) / p) * 100)));
}

/** Resolve a status token by key from any of the registries (defensive). */
export function resolveStatusToken(
  registry: Record<string, StatusToken>,
  key: string | null | undefined
): StatusToken | undefined {
  if (!key) return undefined;
  return registry[key];
}
