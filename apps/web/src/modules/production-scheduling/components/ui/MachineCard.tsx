// ============================================================================
// MachineCard — one machine on the floor grid / finder list.
// apps/web/src/modules/production-scheduling/components/ui/MachineCard.tsx
//
// Shows: code, name, current status badge, production progress ring, the
// active order, and a provenance tag. Tapping opens the machine detail
// (<=2 taps to reachability, §1 mission).
// ============================================================================
import React from 'react';
import { ChevronRight, Package } from 'lucide-react';
import { StatusBadge } from './StatusBadge';
import { ProgressRing } from './ProgressRing';
import { ProvenanceTag } from './ProvenanceTag';
import {
  MACHINE_DAY_STATUS_TOKENS,
  formatQty,
  type MachineDayStatus,
  type ProvenanceSource,
} from '../../model/tokens';

export interface MachineCardProps {
  code: string;
  name: string;
  status: MachineDayStatus;
  /** Current order code (e.g. "SO-1023") — optional. */
  orderCode?: string;
  productName?: string;
  produced?: string | number;
  planned?: string | number;
  provenance?: ProvenanceSource;
  /** Highlight when the machine has an open issue. */
  hasIssue?: boolean;
  onClick?: () => void;
  className?: string;
}

export const MachineCard: React.FC<MachineCardProps> = ({
  code,
  name,
  status,
  orderCode,
  productName,
  produced = 0,
  planned = 0,
  provenance,
  hasIssue = false,
  onClick,
  className = '',
}) => {
  const token = MACHINE_DAY_STATUS_TOKENS[status] ?? MACHINE_DAY_STATUS_TOKENS.idle;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left transition active:scale-[0.99] hover:border-[#0F8B8D] ${
        hasIssue ? 'border-[#F0B7B1]' : 'border-[#E4E0D6]'
      } ${className}`}
    >
      <ProgressRing produced={produced} planned={planned} color={token.solid} size={46} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-bold text-[#1C2B4D]">{code}</span>
          <StatusBadge token={token} size="sm" />
        </div>
        <div className="truncate text-sm font-medium text-[#1C2B4D]">{name}</div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#6B7280]">
          {orderCode ? (
            <span className="inline-flex items-center gap-1">
              <Package size={11} strokeWidth={2.5} />
              <span className="font-mono">{orderCode}</span>
            </span>
          ) : null}
          {productName ? <span className="truncate">{productName}</span> : null}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <span className="text-[11px] tabular-nums text-[#6B7280]">
            {formatQty(produced)} / {formatQty(planned)}
          </span>
          {provenance ? <ProvenanceTag source={provenance} /> : null}
        </div>
      </div>
      <ChevronRight size={18} className="shrink-0 text-[#9CA3AF]" />
    </button>
  );
};

export default MachineCard;
