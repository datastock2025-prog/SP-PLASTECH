// ============================================================================
// PulseTile — the big-number tile on the Pulse home (Screen 2).
// apps/web/src/modules/production-scheduling/components/ui/PulseTile.tsx
//
// "Show exceptions, not inventory": a tile is calm when its count is zero and
// loud when it is not. Tapping it deep-links to the filtered list.
// ============================================================================
import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { TYPE } from '../../model/tokens';

export interface PulseTileProps {
  label: string;
  value: number | string;
  icon: LucideIcon;
  /** Accent colour for the icon + value. */
  accent?: string;
  /** Soft background for the icon chip. */
  accentBg?: string;
  /** When true the tile is "loud" (exception present). */
  alert?: boolean;
  /** Optional sub-label under the value. */
  hint?: string;
  onClick?: () => void;
  className?: string;
}

export const PulseTile: React.FC<PulseTileProps> = ({
  label,
  value,
  icon: Icon,
  accent = '#0F8B8D',
  accentBg = '#DCF0EF',
  alert = false,
  hint,
  onClick,
  className = '',
}) => {
  const interactive = typeof onClick === 'function';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!interactive}
      className={`flex w-full flex-col gap-2 rounded-xl border bg-white p-3 text-left transition ${
        alert ? 'border-[#F0B7B1] shadow-[0_0_0_1px_#FBE1DE]' : 'border-[#E4E0D6]'
      } ${interactive ? 'active:scale-[0.98] hover:border-[#0F8B8D]' : 'cursor-default'} ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
          {label}
        </span>
        <span
          className="flex h-7 w-7 items-center justify-center rounded-lg"
          style={{ backgroundColor: accentBg, color: accent }}
        >
          <Icon size={15} strokeWidth={2.5} />
        </span>
      </div>
      <div className={TYPE.display} style={{ color: alert ? '#C4433A' : accent }}>
        {value}
      </div>
      {hint ? <div className="text-[11px] text-[#6B7280]">{hint}</div> : null}
    </button>
  );
};

export default PulseTile;
