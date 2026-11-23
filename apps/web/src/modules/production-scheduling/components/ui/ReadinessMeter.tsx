// ============================================================================
// ReadinessMeter — "can this machine run this shift?" (feasibility engine).
// apps/web/src/modules/production-scheduling/components/ui/ReadinessMeter.tsx
//
// A 3-segment meter: Material / Machine / Manpower. Each segment is green
// (ready), amber (at risk) or red (blocked). The overall verdict is the worst
// segment — the same rule the server-side feasibility engine uses.
// ============================================================================
import React from 'react';
import { CheckCircle2, TriangleAlert, OctagonAlert, type LucideIcon } from 'lucide-react';

export type ReadinessLevel = 'ready' | 'at_risk' | 'blocked';

export interface ReadinessSegment {
  key: string;
  label: string;
  level: ReadinessLevel;
  /** Optional detail (e.g. "RM-12 short by 40kg"). */
  detail?: string;
}

export interface ReadinessMeterProps {
  segments: ReadinessSegment[];
  /** Show the overall verdict pill (default true). */
  showVerdict?: boolean;
  className?: string;
}

const LEVEL: Record<ReadinessLevel, { fg: string; bg: string; icon: LucideIcon; label: string }> = {
  ready: { fg: '#1F8A5F', bg: '#DCF3E7', icon: CheckCircle2, label: 'Ready' },
  at_risk: { fg: '#B9790A', bg: '#FBF0D6', icon: TriangleAlert, label: 'At Risk' },
  blocked: { fg: '#C4433A', bg: '#FBE1DE', icon: OctagonAlert, label: 'Blocked' },
};

const RANK: Record<ReadinessLevel, number> = { ready: 0, at_risk: 1, blocked: 2 };

export function overallReadiness(segments: ReadinessSegment[]): ReadinessLevel {
  return segments.reduce<ReadinessLevel>(
    (worst, s) => (RANK[s.level] > RANK[worst] ? s.level : worst),
    'ready'
  );
}

export const ReadinessMeter: React.FC<ReadinessMeterProps> = ({
  segments,
  showVerdict = true,
  className = '',
}) => {
  const overall = overallReadiness(segments);
  const v = LEVEL[overall];
  const VIcon = v.icon;
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      {showVerdict ? (
        <span
          className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-semibold uppercase tracking-wide"
          style={{ color: v.fg, backgroundColor: v.bg }}
        >
          <VIcon size={13} strokeWidth={2.5} />
          {v.label}
        </span>
      ) : null}
      <div className="flex gap-1.5">
        {segments.map((s) => {
          const l = LEVEL[s.level];
          return (
            <div
              key={s.key}
              className="flex flex-1 flex-col gap-1 rounded-lg border border-[#E4E0D6] bg-white p-2"
              title={s.detail ? `${s.label}: ${s.detail}` : s.label}
            >
              <div className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: l.fg }} />
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  {s.label}
                </span>
              </div>
              {s.detail ? (
                <span className="text-[10px] leading-tight text-[#1C2B4D]">{s.detail}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ReadinessMeter;
