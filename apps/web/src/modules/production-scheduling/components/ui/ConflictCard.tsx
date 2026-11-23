// ============================================================================
// ConflictCard — a planning conflict the convergence engine surfaced.
// apps/web/src/modules/production-scheduling/components/ui/ConflictCard.tsx
//
// Example: "M-047 is double-booked for shift B" or "SO-1023 needs 400 pcs but
// only 250 are feasible". The card states the conflict, the two sides, and
// offers the resolution actions (reassign / split / defer).
// ============================================================================
import React from 'react';
import { TriangleAlert, ArrowRight } from 'lucide-react';

export interface ConflictSide {
  label: string;
  detail?: string;
}

export interface ConflictAction {
  label: string;
  onClick: () => void;
  /** 'primary' | 'ghost' */
  variant?: 'primary' | 'ghost';
}

export interface ConflictCardProps {
  title: string;
  /** The two (or more) competing sides. */
  sides: ConflictSide[];
  /** Optional suggested resolution text. */
  suggestion?: string;
  actions?: ConflictAction[];
  className?: string;
}

export const ConflictCard: React.FC<ConflictCardProps> = ({
  title,
  sides,
  suggestion,
  actions = [],
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border border-[#EBD49A] bg-[#FBF0D6]/40 p-3 ${className}`}
    >
      <div className="flex items-start gap-2">
        <TriangleAlert size={16} className="mt-0.5 shrink-0 text-[#B9790A]" strokeWidth={2.5} />
        <div className="text-sm font-semibold text-[#1C2B4D]">{title}</div>
      </div>

      <div className="flex flex-col gap-1.5">
        {sides.map((s, i) => (
          <div key={i} className="flex items-center gap-2 text-[12px]">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#B9790A]" />
            <span className="font-semibold text-[#1C2B4D]">{s.label}</span>
            {s.detail ? <span className="text-[#6B7280]">{s.detail}</span> : null}
          </div>
        ))}
      </div>

      {suggestion ? (
        <div className="flex items-center gap-1.5 rounded-lg bg-white px-2 py-1.5 text-[11px] text-[#1C2B4D]">
          <ArrowRight size={12} strokeWidth={2.5} className="text-[#0F8B8D]" />
          {suggestion}
        </div>
      ) : null}

      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((a, i) => (
            <button
              key={i}
              type="button"
              onClick={a.onClick}
              className={
                a.variant === 'ghost'
                  ? 'rounded-lg border border-[#E4E0D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C2B4D] active:scale-95 transition'
                  : 'rounded-lg bg-[#0F8B8D] px-3 py-1.5 text-xs font-semibold text-white active:scale-95 transition'
              }
            >
              {a.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default ConflictCard;
