// ============================================================================
// IssueDetail — Screen 10 (Issue Detail + Resolution).
// apps/web/src/modules/production-scheduling/screens/IssueDetail.tsx
//
// The one place an issue is actually worked. Everything the floor reported and
// the engine computed converges here:
//   • the status pipeline (reported → acknowledged → in_progress → resolved)
//   • the auto-computed impacts ("blocks SO-1023 · 400 pcs")
//   • the escalation countdown (ack SLA / resolve SLA, red when breached)
//   • the thread (every note, newest last, append-only)
//
// Data: GET /issues/:id (Tier 3), PATCH /issues/:id (Tier 2),
//       POST /issues/:id/updates (Tier 2), GET /escalation/overdue (Tier 3).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Send,
  User,
} from 'lucide-react';
import {
  pscApi,
  type IssueDetail as IssueDetailData,
  type OverdueIssueRow,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  ISSUE_SEVERITY_TOKENS,
  ISSUE_STATUS_TOKENS,
  TOUCH_TARGET_PX,
  type IssueStatus,
} from '../model/tokens';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface IssueDetailProps {
  /** The issue to open. */
  issueId: string;
  /** Back to the feed / control tower. */
  onBack?: () => void;
  /** Open the machine this issue is attached to (Screen 3). */
  onOpenMachine?: (code: string) => void;
}

/** The forward-only pipeline a supervisor walks an issue through. */
const PIPELINE: IssueStatus[] = ['reported', 'acknowledged', 'in_progress', 'resolved'];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function minutesSince(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 60_000));
}

function humanAge(min: number | null): string {
  if (min === null) return '—';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export const IssueDetail: React.FC<IssueDetailProps> = ({ issueId, onBack, onOpenMachine }) => {
  const [issue, setIssue] = useState<IssueDetailData | null>(null);
  const [overdue, setOverdue] = useState<OverdueIssueRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detail, od] = await Promise.all([
        pscApi.getIssue(issueId),
        pscApi.escalationOverdue().catch(() => [] as OverdueIssueRow[]),
      ]);
      setIssue(detail);
      setOverdue(od.find((o) => o.id === issueId) ?? null);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load the issue');
    } finally {
      setLoading(false);
    }
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2400);
  }, []);

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  const advance = useCallback(
    async (status: IssueStatus) => {
      setBusy(true);
      setError(null);
      try {
        await pscApi.updateIssueStatus(issueId, status);
        flash(`Moved to ${ISSUE_STATUS_TOKENS[status].label}.`);
        await load();
      } catch (e: any) {
        setError(e?.message ?? 'Failed to update the status');
      } finally {
        setBusy(false);
      }
    },
    [issueId, flash, load]
  );

  const postNote = useCallback(async () => {
    const body = note.trim();
    if (!body) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await pscApi.addIssueUpdate(issueId, body);
      setIssue(updated);
      setNote('');
      flash('Note added.');
    } catch (e: any) {
      setError(e?.message ?? 'Failed to add the note');
    } finally {
      setBusy(false);
    }
  }, [issueId, note, flash]);

  // -------------------------------------------------------------------------
  // Derived
  // -------------------------------------------------------------------------
  const age = useMemo(() => minutesSince(issue?.createdAt), [issue?.createdAt]);
  const currentIdx = issue ? PIPELINE.indexOf(issue.status) : -1;
  const isTerminal = issue?.status === 'resolved' || issue?.status === 'closed';

  const slaText = useMemo(() => {
    if (!overdue) return null;
    const label = overdue.breach === 'ack' ? 'Ack' : 'Resolve';
    return `${label} overdue by ${humanAge(overdue.ageMin - (overdue.breach === 'ack' ? overdue.ackWithinMin : overdue.resolveWithinMin))}`;
  }, [overdue]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Issue"
        subtitle={issue ? issue.title : 'Loading…'}
        onBack={onBack}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="flex h-9 items-center gap-1.5 rounded-full border border-[#E4E0D6] bg-white px-3 text-xs font-semibold text-[#1C2B4D] active:scale-95 transition"
          >
            Refresh
          </button>
        }
      />

      <OfflineBanner />

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 p-4 pb-24">
        {error ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#EBD49A] bg-[#FBF0D6]/50 p-3 text-sm text-[#8A5A00]">
            <AlertTriangle size={16} /> {error}
          </div>
        ) : null}

        {loading && !issue ? (
          <div className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-[#F1EFE9]" />
            ))}
          </div>
        ) : !issue ? (
          <div className="rounded-2xl border border-[#E4E0D6] bg-white p-4 text-sm text-[#6B7280]">
            Issue not found.
          </div>
        ) : (
          <>
            {/* Header card — severity, status, meta */}
            <section className="flex flex-col gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge token={ISSUE_SEVERITY_TOKENS[issue.severity]} size="lg" />
                <StatusBadge token={ISSUE_STATUS_TOKENS[issue.status]} size="lg" />
                {overdue ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#F0B7B1] bg-[#FBE1DE] px-2.5 py-1 text-[11px] font-semibold text-[#C4433A]">
                    <Clock size={12} /> {slaText}
                  </span>
                ) : null}
              </div>

              <h1 className="text-lg font-semibold text-[#1C2B4D]">{issue.title}</h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B7280]">
                <span className="inline-flex items-center gap-1">
                  <Clock size={13} /> Open {humanAge(age)}
                </span>
                {issue.machineId ? (
                  <button
                    type="button"
                    onClick={() => onOpenMachine?.(issue.machineId as string)}
                    className="inline-flex items-center gap-1 text-[#0F8B8D]"
                  >
                    <MapPin size={13} /> {issue.machineId}
                  </button>
                ) : null}
                {issue.reportedBy ? (
                  <span className="inline-flex items-center gap-1">
                    <User size={13} /> {issue.reportedBy}
                  </span>
                ) : null}
                <span className="rounded-full bg-[#F1F0EC] px-2 py-0.5 font-medium uppercase tracking-wide">
                  {issue.category.replace(/_/g, ' ')}
                </span>
              </div>
            </section>

            {/* Status pipeline */}
            <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-4">
              <h2 className="text-sm font-semibold text-[#1C2B4D]">Resolution pipeline</h2>
              <div className="flex items-center gap-1">
                {PIPELINE.map((s, i) => {
                  const done = currentIdx >= i;
                  const tok = ISSUE_STATUS_TOKENS[s];
                  return (
                    <React.Fragment key={s}>
                      <div className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold"
                          style={{
                            backgroundColor: done ? tok.solid : '#F1F0EC',
                            color: done ? '#fff' : '#9CA3AF',
                          }}
                        >
                          {done ? <CheckCircle2 size={14} /> : i + 1}
                        </div>
                        <span
                          className="text-[10px] font-semibold uppercase tracking-wide"
                          style={{ color: done ? tok.fg : '#9CA3AF' }}
                        >
                          {tok.label}
                        </span>
                      </div>
                      {i < PIPELINE.length - 1 ? (
                        <div
                          className="mb-4 h-0.5 flex-1"
                          style={{ backgroundColor: currentIdx > i ? tok.solid : '#E4E0D6' }}
                        />
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </div>

              {!isTerminal ? (
                <div className="mt-1 flex flex-wrap gap-2">
                  {PIPELINE.filter((s) => PIPELINE.indexOf(s) > currentIdx).map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={busy}
                      onClick={() => void advance(s)}
                      style={{ minHeight: TOUCH_TARGET_PX }}
                      className="flex items-center gap-1.5 rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm font-semibold text-[#1C2B4D] active:scale-95 transition disabled:opacity-40"
                    >
                      {ISSUE_STATUS_TOKENS[s].label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-[#A9DCC3] bg-[#DCF3E7] p-2.5 text-sm text-[#1F8A5F]">
                  <CheckCircle2 size={16} /> This issue is {issue.status}.
                </div>
              )}
            </section>

            {/* Auto-computed impacts */}
            {issue.impacts && issue.impacts.length > 0 ? (
              <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-4">
                <h2 className="text-sm font-semibold text-[#1C2B4D]">
                  Impact <span className="text-[#6B7280]">(auto-computed)</span>
                </h2>
                <ul className="flex flex-col gap-1.5">
                  {issue.impacts.map((im, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between rounded-xl bg-[#F6F4EF] px-3 py-2 text-sm"
                    >
                      <span className="font-medium text-[#1C2B4D]">
                        {im.impactType.replace(/_/g, ' ')}
                      </span>
                      <span className="tabular-nums text-[#6B7280]">
                        {im.affectedQty != null ? `${im.affectedQty} pcs` : '—'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Thread */}
            <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-4">
              <h2 className="text-sm font-semibold text-[#1C2B4D]">
                Thread <span className="text-[#6B7280]">({issue.updates?.length ?? 0})</span>
              </h2>

              {issue.updates && issue.updates.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {issue.updates.map((u) => (
                    <li key={u.id} className="flex flex-col gap-0.5 rounded-xl bg-[#F6F4EF] p-3">
                      <span className="text-sm text-[#1C2B4D]">{u.body}</span>
                      <span className="text-[11px] text-[#9CA3AF]">
                        {u.authorId ?? 'system'} · {humanAge(minutesSince(u.createdAt))} ago
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[#6B7280]">No notes yet.</p>
              )}

              <div className="mt-1 flex items-end gap-2">
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder="Add a note…"
                  className="flex-1 resize-none rounded-xl border border-[#E4E0D6] bg-white p-2.5 text-sm text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
                />
                <button
                  type="button"
                  disabled={busy || note.trim() === ''}
                  onClick={() => void postNote()}
                  style={{ minHeight: TOUCH_TARGET_PX }}
                  className="flex items-center gap-1.5 rounded-xl bg-[#0F8B8D] px-3 text-sm font-semibold text-white active:scale-95 transition disabled:opacity-40"
                >
                  <Send size={15} /> Post
                </button>
              </div>
            </section>
          </>
        )}
      </main>

      {toast ? (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#14213D] px-4 py-2 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      ) : null}
    </div>
  );
};

export default IssueDetail;
