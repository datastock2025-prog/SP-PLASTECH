// ============================================================================
// GroupAccordion — collapsible machine-group section (CNC / Press / …).
// apps/web/src/modules/production-scheduling/components/ui/GroupAccordion.tsx
//
// The floor grid groups machines by line/cell. Each group header shows a
// roll-up (n machines, n exceptions) so a supervisor scans the whole floor
// without expanding anything. Expanding reveals the machine cards.
// ============================================================================
import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export interface GroupAccordionProps {
  title: string;
  /** Number of machines in the group. */
  count: number;
  /** Number of exceptions (down / assumed / issue) in the group. */
  exceptions?: number;
  /** Start expanded (default false). */
  defaultOpen?: boolean;
  children?: React.ReactNode;
  className?: string;
}

export const GroupAccordion: React.FC<GroupAccordionProps> = ({
  title,
  count,
  exceptions = 0,
  defaultOpen = false,
  children,
  className = '',
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const hasExceptions = exceptions > 0;
  return (
    <div className={`overflow-hidden rounded-xl border border-[#E4E0D6] bg-white ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition hover:bg-[#F6F4EF]/60"
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown size={16} className="shrink-0 text-[#6B7280]" />
        ) : (
          <ChevronRight size={16} className="shrink-0 text-[#6B7280]" />
        )}
        <span className="flex-1 text-sm font-semibold text-[#1C2B4D]">{title}</span>
        <span className="text-[11px] tabular-nums text-[#6B7280]">{count} machines</span>
        {hasExceptions ? (
          <span className="rounded-full bg-[#FBE1DE] px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#C4433A]">
            {exceptions}
          </span>
        ) : (
          <span className="rounded-full bg-[#DCF3E7] px-2 py-0.5 text-[10px] font-bold text-[#1F8A5F]">
            OK
          </span>
        )}
      </button>
      {open ? <div className="flex flex-col gap-2 border-t border-[#E4E0D6] p-2">{children}</div> : null}
    </div>
  );
};

export default GroupAccordion;
