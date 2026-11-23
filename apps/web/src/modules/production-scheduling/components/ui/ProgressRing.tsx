// ============================================================================
// ProgressRing / ProgressBar — production progress at a glance.
// apps/web/src/modules/production-scheduling/components/ui/ProgressRing.tsx
//
// Integer-safe percentage (see pct() in model/tokens.ts). The ring is used on
// machine cards; the bar on list rows. Colour follows the status token so a
// blocked machine's ring is red, a running one green.
// ============================================================================
import React from 'react';
import { pct } from '../../model/tokens';

export interface ProgressRingProps {
  produced: string | number;
  planned: string | number;
  /** Ring diameter in px (default 44). */
  size?: number;
  /** Stroke width in px (default 5). */
  stroke?: number;
  /** Accent colour (defaults to teal). */
  color?: string;
  /** Track colour. */
  trackColor?: string;
  /** Show the % number in the centre (default true). */
  showLabel?: boolean;
  className?: string;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  produced,
  planned,
  size = 44,
  stroke = 5,
  color = '#0F8B8D',
  trackColor = '#E4E0D6',
  showLabel = true,
  className = '',
}) => {
  const value = pct(produced, planned);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (value / 100) * c;
  return (
    <div
      className={`relative inline-flex items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${value}% complete`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={trackColor} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 400ms ease' }}
        />
      </svg>
      {showLabel ? (
        <span className="absolute text-[11px] font-bold tabular-nums" style={{ color }}>
          {value}%
        </span>
      ) : null}
    </div>
  );
};

export interface ProgressBarProps {
  produced: string | number;
  planned: string | number;
  color?: string;
  trackColor?: string;
  height?: number;
  className?: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  produced,
  planned,
  color = '#0F8B8D',
  trackColor = '#E4E0D6',
  height = 6,
  className = '',
}) => {
  const value = pct(produced, planned);
  return (
    <div
      className={`w-full overflow-hidden rounded-full ${className}`}
      style={{ height, backgroundColor: trackColor }}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${value}%`, backgroundColor: color, transition: 'width 400ms ease' }}
      />
    </div>
  );
};

export default ProgressRing;
