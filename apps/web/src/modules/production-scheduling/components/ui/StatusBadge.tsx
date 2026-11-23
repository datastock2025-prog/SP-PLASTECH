// ============================================================================
// StatusBadge — the single status chip used across every PSC screen.
// apps/web/src/modules/production-scheduling/components/ui/StatusBadge.tsx
//
// Renders a StatusToken (from model/tokens.ts) as a coloured chip with an
// icon. Never inline a colour — pass a token. §1G Rule #6 (feature owns UI).
// ============================================================================
import React from 'react';
import {
  CheckCircle2,
  HelpCircle,
  Wrench,
  PauseCircle,
  AlertOctagon,
  OctagonAlert,
  TriangleAlert,
  Info,
  Megaphone,
  Eye,
  Loader,
  Archive,
  PencilLine,
  Send,
  Play,
  Ban,
  CheckCheck,
  ArrowRightCircle,
  Flame,
  ArrowUp,
  Minus,
  ArrowDown,
  type LucideIcon,
} from 'lucide-react';
import type { StatusToken } from '../../model/tokens';

// Icon registry — tokens store a string name; we resolve it here so the token
// file stays free of React imports (it is also imported by non-React code).
const ICONS: Record<string, LucideIcon> = {
  CheckCircle2,
  HelpCircle,
  Wrench,
  PauseCircle,
  AlertOctagon,
  OctagonAlert,
  TriangleAlert,
  Info,
  Megaphone,
  Eye,
  Loader,
  Archive,
  PencilLine,
  Send,
  Play,
  Ban,
  CheckCheck,
  ArrowRightCircle,
  Flame,
  ArrowUp,
  Minus,
  ArrowDown,
};

export interface StatusBadgeProps {
  token: StatusToken;
  /** 'sm' for dense grids, 'md' (default) for cards, 'lg' for detail headers. */
  size?: 'sm' | 'md' | 'lg';
  /** Show the leading icon (default true). */
  showIcon?: boolean;
  /** Optional trailing count (e.g. "Down · 3"). */
  count?: number;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<StatusBadgeProps['size']>, string> = {
  sm: 'text-[10px] px-1.5 py-0.5 gap-1',
  md: 'text-[11px] px-2 py-1 gap-1.5',
  lg: 'text-xs px-2.5 py-1.5 gap-2',
};

const ICON_SIZE: Record<NonNullable<StatusBadgeProps['size']>, number> = {
  sm: 11,
  md: 13,
  lg: 15,
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  token,
  size = 'md',
  showIcon = true,
  count,
  className = '',
}) => {
  const Icon = ICONS[token.icon];
  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold uppercase tracking-wide whitespace-nowrap ${SIZE_CLASSES[size]} ${className}`}
      style={{ color: token.fg, backgroundColor: token.bg, borderColor: token.border }}
      title={token.label}
    >
      {showIcon && Icon ? <Icon size={ICON_SIZE[size]} strokeWidth={2.5} aria-hidden /> : null}
      <span>{token.label}</span>
      {typeof count === 'number' ? <span className="tabular-nums opacity-80">· {count}</span> : null}
    </span>
  );
};

export default StatusBadge;
