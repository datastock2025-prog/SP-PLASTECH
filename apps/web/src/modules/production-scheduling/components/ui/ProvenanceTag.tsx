// ============================================================================
// ProvenanceTag — "where did this value come from?" (§1 mission).
// apps/web/src/modules/production-scheduling/components/ui/ProvenanceTag.tsx
//
// Every value on the floor screen carries a provenance tag so a supervisor can
// trust it: Manual / Auto-carry / Auto-cutoff / Qty heartbeat / System.
// ============================================================================
import React from 'react';
import { User, Repeat, Timer, Activity, Cpu, type LucideIcon } from 'lucide-react';
import { PROVENANCE_TOKENS, type ProvenanceSource } from '../../model/tokens';

const ICONS: Record<string, LucideIcon> = { User, Repeat, Timer, Activity, Cpu };

export interface ProvenanceTagProps {
  source: ProvenanceSource;
  /** Optional actor name / timestamp shown after the label. */
  detail?: string;
  className?: string;
}

export const ProvenanceTag: React.FC<ProvenanceTagProps> = ({ source, detail, className = '' }) => {
  const token = PROVENANCE_TOKENS[source] ?? PROVENANCE_TOKENS.system;
  const Icon = ICONS[token.icon];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${className}`}
      style={{ color: token.fg, backgroundColor: token.bg }}
      title={detail ? `${token.label} · ${detail}` : token.label}
    >
      {Icon ? <Icon size={10} strokeWidth={2.5} aria-hidden /> : null}
      <span>{token.label}</span>
      {detail ? <span className="opacity-70">· {detail}</span> : null}
    </span>
  );
};

export default ProvenanceTag;
