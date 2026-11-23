// ============================================================================
// QtyStepper — glove-friendly quantity input (zero mandatory typing).
// apps/web/src/modules/production-scheduling/components/ui/QtyStepper.tsx
//
// Big +/- buttons (>=48px) plus an optional numeric field. The value is kept
// as an integer string so no float ever touches a quantity (§1R.3). Used by
// the qty heartbeat and the shift checklist.
// ============================================================================
import React, { useCallback } from 'react';
import { Minus, Plus } from 'lucide-react';
import { TOUCH_TARGET_PX } from '../../model/tokens';

export interface QtyStepperProps {
  value: number;
  onChange: (next: number) => void;
  /** Step size (default 1). */
  step?: number;
  /** Minimum (default 0). */
  min?: number;
  /** Optional maximum. */
  max?: number;
  /** Quick-add presets rendered as chips (e.g. [10, 50, 100]). */
  presets?: number[];
  /** Disable interaction (e.g. while a mutation is in flight). */
  disabled?: boolean;
  /** Accessible label. */
  label?: string;
  className?: string;
}

export const QtyStepper: React.FC<QtyStepperProps> = ({
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  presets,
  disabled = false,
  label = 'Quantity',
  className = '',
}) => {
  const clamp = useCallback(
    (n: number) => {
      let v = Math.trunc(n);
      if (v < min) v = min;
      if (typeof max === 'number' && v > max) v = max;
      return v;
    },
    [min, max]
  );

  const dec = () => !disabled && onChange(clamp(value - step));
  const inc = () => !disabled && onChange(clamp(value + step));

  const btn =
    'flex items-center justify-center rounded-lg border border-[#E4E0D6] bg-white text-[#1C2B4D] active:scale-95 transition disabled:opacity-40 disabled:active:scale-100';

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={dec}
          disabled={disabled || value <= min}
          aria-label={`Decrease ${label}`}
          className={btn}
          style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
        >
          <Minus size={20} strokeWidth={2.5} />
        </button>
        <input
          type="number"
          inputMode="numeric"
          value={value}
          disabled={disabled}
          aria-label={label}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
          className="h-12 w-20 rounded-lg border border-[#E4E0D6] bg-white text-center text-lg font-bold tabular-nums text-[#1C2B4D] focus:outline-none focus:ring-2 focus:ring-[#0F8B8D]"
        />
        <button
          type="button"
          onClick={inc}
          disabled={disabled || (typeof max === 'number' && value >= max)}
          aria-label={`Increase ${label}`}
          className={btn}
          style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
        >
          <Plus size={20} strokeWidth={2.5} />
        </button>
      </div>
      {presets && presets.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              disabled={disabled}
              onClick={() => onChange(clamp(value + p))}
              className="rounded-full border border-[#E4E0D6] bg-[#F6F4EF] px-3 py-1 text-xs font-semibold text-[#1C2B4D] active:scale-95 transition disabled:opacity-40"
            >
              +{p}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default QtyStepper;
