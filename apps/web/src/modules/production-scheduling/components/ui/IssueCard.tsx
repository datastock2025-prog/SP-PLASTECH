// ============================================================================
// IssueCard — one issue in the feed / on a machine.
// apps/web/src/modules/production-scheduling/components/ui/IssueCard.tsx
//
// Shows severity, status, the auto-computed impact ("blocks SO-1023 · 400
// pcs"), the SLA countdown and the reporter. The impact line is the whole
// point: an issue is only useful if it says what it breaks.
// ============================================================================
import React from 'react';
import { Clock, MapPin, User, ChevronRight } from 'lucide-react';
import { StatusBadge } from './StatusBadge';
import {
  ISSUE_SEVERITY_TOKENS,
  ISSUE_STATUS_TOKENS,
  type IssueSeverity,
  type IssueStatus,
} from '../../model/tokens';

export interface IssueImpactLine {
  label: string;
  detail?: string;
}

export interface IssueCardProps {
  title: string;
  severity: IssueSeverity;
  status: IssueStatus;
  /** Machine code / location. */
  location?: string;
  /** Reporter name. */
  reportedBy?: string;
  /** Human SLA string, e.g. "Ack in 12m" or "Overdue 4m". */
  sla?: string;
  /** True when the SLA is breached (renders red). */
  slaBreached?: boolean;
  /** Auto-computed impact lines. */
  impacts?: IssueImpactLine[];
  onClick?: () => void;
  className?: string;
}

export const IssueCard: React.FC<IssueCardProps> = ({
  title,
  severity,
  status,
  location,
  reportedBy,
  sla,
  slaBreached = false,
  impacts = [],
  onClick,
  className = '',
}) => {
  const sev = ISSUE_SEVERITY_TOKENS[severity] ?? ISSUE_SEVERITY_TOKENS.fyi;
  const st = ISSUE_STATUS_TOKENS[status] ?? ISSUE_STATUS_TOKENS.reported;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full flex-col gap-2 rounded-xl border bg-white p-3 text-left transition active:scale-[0.99] hover:border-[#0F8B8D] ${className}`}
      style={{ borderColor: sev.border }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge token={sev} size="sm" />
            <StatusBadge token={st} size="sm" showIcon={false} />
          </div>
          <div className="mt-1.5 text-sm font-semibold text-[#1C2B4D]">{title}</div>
        </div>
        <ChevronRight size={18} className="mt-1 shrink-0 text-[#9CA3AF]" />
      </div>

      {impacts.length > 0 ? (
        <div className="flex flex-col gap-0.5 rounded-lg bg-[#F6F4EF] px-2 py-1.5">
          {impacts.map((im, i) => (
            <div key={i} className="text-[11px] text-[#1C2B4D]">
              <span className="font-semibold">{im.label}</span>
              {im.detail ? <span className="text-[#6B7280]"> · {im.detail}</span> : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#6B7280]">
        {location ? (
          <span className="inline-flex items-center gap-1">
            <MapPin size={11} strokeWidth={2.5} />
            <span className="font-mono">{location}</span>
          </span>
        ) : null}
        {reportedBy ? (
          <span className="inline-flex items-center gap-1">
            <User size={11} strokeWidth={2.5} />
            {reportedBy}
          </span>
        ) : null}
        {sla ? (
          <span
            className="inline-flex items-center gap-1 font-semibold"
            style={{ color: slaBreached ? '#C4433A' : '#6B7280' }}
          >
            <Clock size={11} strokeWidth={2.5} />
            {sla}
          </span>
        ) : null}
      </div>
    </button>
  );
};

export default IssueCard;
