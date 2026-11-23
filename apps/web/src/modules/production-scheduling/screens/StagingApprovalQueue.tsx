// ============================================================================
// StagingApprovalQueue — Screen 4b (Supervisor Batch Approval).
// apps/web/src/modules/production-scheduling/screens/StagingApprovalQueue.tsx
//
// The supervisor's review desk for operator QR submissions (§3.1). The Golden
// Rule: nothing an operator submits touches the live ledger until a supervisor
// approves it here.
//
// Layout — clean vs flagged separation:
//   • CLEAN   — no anomaly flags → one-tap "Approve all clean" (batch).
//   • FLAGGED — has anomaly flags → review each: approve-as-is, edit-and-
//               approve, or reject-with-mandatory-reason.
//
// Every action is Tier 1/2 idempotent (§1P.5) with a stable Idempotency-Key.
// Glove-friendly (48px targets), thumb-first, lightweight motion.
//
// Data: GET /production/staging?status&date&shift (Tier 3, no-store).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  ChevronDown,
  Pencil,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  pscApi,
  newIdempotencyKey,
  type StagingRow,
  type AnomalyFlag,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { QtyStepper } from '../components/ui/QtyStepper';
import { TYPE, TOUCH_TARGET_PX } from '../model/tokens';
import { currentShift, todayIso } from './ProductionInputKiosk';

export interface StagingApprovalQueueProps {
  /** Optional: navigate back to the pulse home. */
  onBack?: () => void;
}

// Human labels for the anomaly flags (§3.1 Phase C + §3.2 capacity ceilings).
const FLAG_LABELS: Record<AnomalyFlag, string> = {
  over_production: 'Over production',
  impossible_rate: 'Impossible rate',
  rapid_repeat: 'Rapid repeat',
  high_rejection: 'High rejection',
  exceeds_cycle_rate: 'Exceeds cycle rate',
  cavity_multiple_mismatch: 'Cavity multiple mismatch',
  missing_cycle_time_master: 'Missing cycle-time master',
};

const FLAG_HINTS: Record<AnomalyFlag, string> = {
  over_production: 'Reported qty is above the planned balance for this entry.',
  impossible_rate: 'Rate is faster than the machine can physically run.',
  rapid_repeat: 'Another entry for this machine landed moments ago.',
  high_rejection: 'Rejection share is unusually high for this shift.',
  exceeds_cycle_rate: 'Above the elapsed-time capacity ceiling (soft warning).',
  cavity_multiple_mismatch: 'Good qty is not a multiple of the active cavities.',
  missing_cycle_time_master: 'Machine has no cycle-time / cavity master data set.',
};

const num = (v: string | number | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

interface EditState {
  goodQty: number;
  rejectedQty: number;
}

export const StagingApprovalQueue: React.FC<StagingApprovalQueueProps> = ({ onBack }) => {
  const [date] = useState(() => todayIso());
  const [shift] = useState(() => currentShift());
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Record<string, EditState>>({});
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pscApi.listStaging({ status: 'pending', date, shift });
      setRows(res);
      setSelected({});
      setEditing({});
    } catch (e: any) {
      setError(e?.message ?? 'Could not load the staging queue');
    } finally {
      setLoading(false);
    }
  }, [date, shift]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const { clean, flagged } = useMemo(() => {
    const c: StagingRow[] = [];
    const f: StagingRow[] = [];
    for (const r of rows) {
      if ((r.anomalyFlags ?? []).length === 0) c.push(r);
      else f.push(r);
    }
    return { clean: c, flagged: f };
  }, [rows]);

  const selectedCleanIds = useMemo(
    () => clean.filter((r) => selected[r.id]).map((r) => r.id),
    [clean, selected]
  );

  const toggle = (id: string) =>
    setSelected((s) => ({ ...s, [id]: !s[id] }));

  const toggleAllClean = () => {
    const allOn = clean.length > 0 && clean.every((r) => selected[r.id]);
    const next: Record<string, boolean> = { ...selected };
    for (const r of clean) next[r.id] = !allOn;
    setSelected(next);
  };

  const approveOne = useCallback(
    async (row: StagingRow) => {
      setBusy(row.id);
      setError(null);
      try {
        const edit = editing[row.id];
        await pscApi.approveStaging(
          row.id,
          edit
            ? { goodQty: edit.goodQty, rejectedQty: edit.rejectedQty }
            : {},
          newIdempotencyKey()
        );
        setToast('Approved — committed to the live ledger');
        await load();
      } catch (e: any) {
        setError(e?.message ?? 'Approve failed');
      } finally {
        setBusy(null);
      }
    },
    [editing, load]
  );

  const bulkApprove = useCallback(async () => {
    if (selectedCleanIds.length === 0) return;
    setBusy('bulk');
    setError(null);
    try {
      const res = await pscApi.bulkApproveStaging(selectedCleanIds, newIdempotencyKey());
      setToast(`${res.count} entr${res.count === 1 ? 'y' : 'ies'} approved`);
      await load();
    } catch (e: any) {
      setError(e?.message ?? 'Bulk approve failed');
    } finally {
      setBusy(null);
    }
  }, [selectedCleanIds, load]);

  const confirmReject = useCallback(async () => {
    if (!rejecting) return;
    const reason = rejectReason.trim();
    if (!reason) {
      setError('A rejection reason is required');
      return;
    }
    setBusy(rejecting);
    setError(null);
    try {
      await pscApi.rejectStaging(rejecting, reason, newIdempotencyKey());
      setToast('Rejected');
      setRejecting(null);
      setRejectReason('');
      await load();
    } catch (e: any) {
      setError(e?.message ?? 'Reject failed');
    } finally {
      setBusy(null);
    }
  }, [rejecting, rejectReason, load]);

  const startEdit = (row: StagingRow) =>
    setEditing((e) => ({
      ...e,
      [row.id]: { goodQty: num(row.goodQty), rejectedQty: num(row.rejectedQty) },
    }));

  const setEdit = (id: string, patch: Partial<EditState>) =>
    setEditing((e) => ({ ...e, [id]: { ...e[id], ...patch } }));

  const renderRow = (row: StagingRow, isFlagged: boolean) => {
    const edit = editing[row.id];
    const good = edit ? edit.goodQty : num(row.goodQty);
    const rejected = edit ? edit.rejectedQty : num(row.rejectedQty);
    const flags = row.anomalyFlags ?? [];
    return (
      <li
        key={row.id}
        className="flex flex-col gap-3 border-t border-[#F0EDE4] p-3 first:border-t-0"
      >
        <div className="flex items-start gap-3">
          {!isFlagged ? (
            <button
              type="button"
              onClick={() => toggle(row.id)}
              aria-label={selected[row.id] ? 'Deselect' : 'Select'}
              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition ${
                selected[row.id]
                  ? 'border-[#0F8B8D] bg-[#0F8B8D] text-white'
                  : 'border-[#C9C4B8] bg-white'
              }`}
            >
              {selected[row.id] ? <Check size={15} strokeWidth={3} /> : null}
            </button>
          ) : (
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#FBE1DE] text-[#C4433A]">
              <AlertTriangle size={15} strokeWidth={2.5} />
            </span>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className={`${TYPE.code} font-semibold text-[#1C2B4D]`}>
                {row.machineId.slice(0, 8)}
              </span>
              <span className="truncate text-sm text-[#1C2B4D]">{row.operatorName}</span>
            </div>
            <div className="text-[11px] text-[#6B7280]">
              {row.date} · Shift {row.shift} ·{' '}
              {new Date(row.submittedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="text-sm font-bold tabular-nums text-[#1F8A5F]">{good}</div>
            {rejected > 0 ? (
              <div className="text-[11px] font-semibold tabular-nums text-[#C4433A]">
                {rejected} rej
              </div>
            ) : null}
          </div>
        </div>

        {/* Anomaly flags */}
        {flags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {flags.map((f) => (
              <span
                key={f}
                title={FLAG_HINTS[f]}
                className="rounded-full border border-[#F0C9A8] bg-[#FDF0E4] px-2 py-0.5 text-[11px] font-semibold text-[#B9790A]"
              >
                {FLAG_LABELS[f] ?? f}
              </span>
            ))}
          </div>
        ) : null}

        {/* Edit panel */}
        {edit ? (
          <div className="flex flex-col gap-2 rounded-xl border border-[#E4E0D6] bg-[#F6F4EF] p-3">
            <QtyStepper
              label="Good qty"
              value={edit.goodQty}
              onChange={(n) => setEdit(row.id, { goodQty: n })}
            />
            <QtyStepper
              label="Rejected qty"
              value={edit.rejectedQty}
              onChange={(n) => setEdit(row.id, { rejectedQty: n })}
            />
          </div>
        ) : null}

        {/* Reject reason panel */}
        {rejecting === row.id ? (
          <div className="flex flex-col gap-2 rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-[#C4433A]">
              Rejection reason (required)
            </label>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={2}
              placeholder="Why is this entry being rejected?"
              className="w-full resize-none rounded-lg border border-[#E4E0D6] bg-white p-2 text-sm text-[#1C2B4D] outline-none focus:border-[#C4433A]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy === row.id || !rejectReason.trim()}
                onClick={() => void confirmReject()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#C4433A] px-3 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                <X size={16} strokeWidth={2.5} />
                Confirm reject
              </button>
              <button
                type="button"
                onClick={() => {
                  setRejecting(null);
                  setRejectReason('');
                }}
                className="flex items-center justify-center rounded-lg border border-[#E4E0D6] bg-white px-3 text-sm font-semibold text-[#1C2B4D] transition active:scale-[0.98]"
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy === row.id}
              onClick={() => void approveOne(row)}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1F8A5F] px-3 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
              style={{ minHeight: TOUCH_TARGET_PX }}
            >
              <Check size={16} strokeWidth={2.5} />
              {edit ? 'Save & approve' : 'Approve'}
            </button>
            <button
              type="button"
              onClick={() => (edit ? setEditing((e) => {
                const next = { ...e };
                delete next[row.id];
                return next;
              }) : startEdit(row))}
              aria-label={edit ? 'Cancel edit' : 'Edit qty'}
              className="flex items-center justify-center rounded-lg border border-[#E4E0D6] bg-white px-3 text-[#1C2B4D] transition active:scale-[0.98]"
              style={{ minHeight: TOUCH_TARGET_PX, minWidth: TOUCH_TARGET_PX }}
            >
              <Pencil size={16} strokeWidth={2.5} />
            </button>
            <button
              type="button"
              onClick={() => {
                setRejecting(row.id);
                setRejectReason('');
              }}
              aria-label="Reject"
              className="flex items-center justify-center rounded-lg border border-[#F0B7B1] bg-white px-3 text-[#C4433A] transition active:scale-[0.98]"
              style={{ minHeight: TOUCH_TARGET_PX, minWidth: TOUCH_TARGET_PX }}
            >
              <X size={16} strokeWidth={2.5} />
            </button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Approvals"
        subtitle={`${date} · Shift ${shift}`}
        onBack={onBack}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh"
            className="flex items-center justify-center rounded-lg text-[#1C2B4D] transition active:scale-95"
            style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
          >
            <RefreshCw size={20} strokeWidth={2.4} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />
      {!online ? <OfflineBanner /> : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4 pb-28">
        {/* Summary */}
        <section className="flex items-center gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E3F1F1] text-[#0F8B8D]">
            <ShieldCheck size={20} strokeWidth={2.5} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Pending approval
            </div>
            <div className={`${TYPE.display} text-[#1C2B4D]`}>
              {rows.length}
              <span className="text-base font-semibold text-[#6B7280]">
                {' '}
                · {flagged.length} flagged
              </span>
            </div>
          </div>
        </section>

        {error ? (
          <div className="rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3 text-sm text-[#C4433A]">
            {error}
          </div>
        ) : null}

        {loading && rows.length === 0 ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl border border-[#E4E0D6] bg-white"
              />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#A9DCC3] bg-[#DCF3E7] p-3 text-sm font-semibold text-[#1F8A5F]">
            <CheckCheck size={18} strokeWidth={2.5} />
            Nothing waiting — the queue is clear
          </div>
        ) : (
          <>
            {/* CLEAN section */}
            {clean.length > 0 ? (
              <section className="flex flex-col overflow-hidden rounded-2xl border border-[#E4E0D6] bg-white">
                <div className="flex items-center gap-3 p-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#DCF3E7] text-[#1F8A5F]">
                    <CheckCheck size={18} strokeWidth={2.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`${TYPE.h2} text-[#1C2B4D]`}>Clean</span>
                      <span className="rounded-full bg-[#DCF3E7] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#1F8A5F]">
                        {clean.length}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      No anomalies — safe to batch-approve
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={toggleAllClean}
                    className="shrink-0 rounded-lg border border-[#E4E0D6] px-2.5 py-1.5 text-[11px] font-semibold text-[#1C2B4D] transition active:scale-95"
                  >
                    {clean.every((r) => selected[r.id]) ? 'Clear' : 'All'}
                  </button>
                </div>
                <ul className="flex flex-col">{clean.map((r) => renderRow(r, false))}</ul>
              </section>
            ) : null}

            {/* FLAGGED section */}
            {flagged.length > 0 ? (
              <section className="flex flex-col overflow-hidden rounded-2xl border border-[#F0C9A8] bg-white">
                <div className="flex items-center gap-3 p-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FDF0E4] text-[#B9790A]">
                    <AlertTriangle size={18} strokeWidth={2.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`${TYPE.h2} text-[#1C2B4D]`}>Flagged</span>
                      <span className="rounded-full bg-[#FDF0E4] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#B9790A]">
                        {flagged.length}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      Review each — approve, edit, or reject
                    </div>
                  </div>
                  <ChevronDown size={18} className="shrink-0 text-[#6B7280]" />
                </div>
                <ul className="flex flex-col">{flagged.map((r) => renderRow(r, true))}</ul>
              </section>
            ) : null}
          </>
        )}
      </main>

      {/* Sticky batch-approve bar */}
      {selectedCleanIds.length > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#E4E0D6] bg-white/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-md items-center gap-3 p-3">
            <span className="min-w-0 flex-1 text-sm font-semibold text-[#1C2B4D]">
              {selectedCleanIds.length} selected
            </span>
            <button
              type="button"
              disabled={busy === 'bulk'}
              onClick={() => void bulkApprove()}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#0F8B8D] px-4 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
              style={{ minHeight: TOUCH_TARGET_PX }}
            >
              <CheckCheck size={18} strokeWidth={2.5} />
              {busy === 'bulk' ? 'Approving…' : 'Approve selected'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Toast */}
      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
          <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl bg-[#14213D] px-4 py-3 text-sm font-semibold text-white shadow-lg">
            <Check size={18} strokeWidth={2.5} />
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default StagingApprovalQueue;
