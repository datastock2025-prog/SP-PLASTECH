// ============================================================================
// UndoToast — reversible action feedback (optimistic UI safety net).
// apps/web/src/modules/production-scheduling/components/ui/UndoToast.tsx
//
// After a quick action (confirm machine, log qty) the toast offers Undo for a
// few seconds. This is what makes "input in flow" safe on a noisy floor.
// ============================================================================
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Undo2, X } from 'lucide-react';

export interface UndoToastProps {
  message: string;
  /** Seconds before auto-dismiss (default 5). */
  durationSec?: number;
  onUndo?: () => void;
  onDismiss?: () => void;
  className?: string;
}

export const UndoToast: React.FC<UndoToastProps> = ({
  message,
  durationSec = 5,
  onUndo,
  onDismiss,
  className = '',
}) => {
  const [remaining, setRemaining] = useState(durationSec);

  useEffect(() => {
    if (remaining <= 0) {
      onDismiss?.();
      return;
    }
    const t = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [remaining, onDismiss]);

  return (
    <div
      className={`fixed inset-x-3 bottom-24 z-50 flex items-center gap-3 rounded-xl bg-[#1C2B4D] px-3 py-2.5 text-white shadow-xl md:inset-x-auto md:right-6 md:bottom-6 md:w-80 ${className}`}
      role="status"
    >
      <CheckCircle2 size={18} className="shrink-0 text-[#7FE0B0]" strokeWidth={2.5} />
      <span className="flex-1 text-sm">{message}</span>
      {onUndo ? (
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-xs font-semibold active:scale-95 transition"
        >
          <Undo2 size={13} strokeWidth={2.5} />
          Undo
        </button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 text-white/60 active:scale-95 transition"
      >
        <X size={16} strokeWidth={2.5} />
      </button>
    </div>
  );
};

export default UndoToast;
