// ============================================================================
// PlanningConvergence — Screen 7 (Planning Convergence).
// apps/web/src/modules/production-scheduling/screens/PlanningConvergence.tsx
//
// The manager's convergence desk. Three departments (Production / Sales / RM
// Store) meet here. The screen answers ONE question: "is this shift ready to
// run, and if not, what is blocking it?"
//
// Three jobs, one screen:
//   1. READINESS  — three meters (Machines / Materials / Orders) + an overall
//                   verdict, computed server-side by the convergence engine.
//   2. CONFLICTS  — every blocking/warning conflict as a ConflictCard with the
//                   pre-computed resolution options (radio-style choices).
//   3. PUBLISH    — generate a draft plan, review it, then freeze an immutable
//                   published version (Tier 1, outbox `PLAN_PUBLISHED`).
//
// Data: GET /planning/readiness (Tier 3), POST /planning/generate +
//       POST /planning/publish + POST /planning/nudge (Tier 1/2, idempotent).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Hammer,
  Lock,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  pscApi,
  newIdempotencyKey,
  type PlanningReadiness,
  type PlanningConflict,
  type PlanningGenerateResult,
  type PlanningPublishResult,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { ReadinessMeter, type ReadinessSegment } from '../components/ui/ReadinessMeter';
import { ConflictCard } from '../components/ui/ConflictCard';
import { TOUCH_TARGET_PX } from '../model/tokens';
import { currentShift, todayIso } from './ProductionInputKiosk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface PlanningConvergenceProps {
  /** Navigate to the Desktop Control Tower (Screen 8). */
  onOpenControlTower?: () => void;
}

const SHIFTS = ['A', 'B', 'C'];

// ---------------------------------------------------------------------------
// Readiness → segments
// ---------------------------------------------------------------------------
function toSegments(r: PlanningReadiness): ReadinessSegment[] {
  const machineLevel =
    r.machines.down > 0 ? 'blocked' : r.machines.available < r.machines.total ? 'at_risk' : 'ready';
  const materialLevel = r.materials.short > 0 ? 'blocked' : r.materials.ok < r.materials.total ? 'at_risk' : 'ready';
  const orderLevel = r.orders.short > 0 ? 'at_risk' : 'ready';
  return [
    {
      key: 'machines',
      label: 'Machines',
      level: machineLevel,
      detail: `${r.machines.available}/${r.machines.total} up${r.machines.down ? ` · ${r.machines.down} down` : ''}`,
    },
    {
      key: 'materials',
      label: 'Materials',
      level: materialLevel,
      detail: `${r.materials.ok}/${r.materials.total} ok${r.materials.short ? ` · ${r.materials.short} short` : ''}`,
    },
    {
      key: 'orders',
      label: 'Orders',
      level: orderLevel,
      detail: `${r.orders.feasible}/${r.orders.open} feasible`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Conflict → ConflictCard props
// ---------------------------------------------------------------------------
const KIND_LABEL: Record<PlanningConflict['kind'], string> = {
  material: 'Material shortfall',
  capacity: 'Capacity conflict',
  machine_down: 'Machine down',
};

const ConflictRow: React.FC<{
  conflict: PlanningConflict;
  choice: string | null;
  onChoose: (key: string) => void;
}> = ({ conflict, choice, onChoose }) => {
  const sides = [
    conflict.machineCode ? { label: conflict.machineCode, detail: 'machine' } : null,
    conflict.orderNo ? { label: conflict.orderNo, detail: 'order' } : null,
    conflict.materialCode ? { label: conflict.materialCode, detail: 'material' } : null,
  ].filter(Boolean) as Array<{ label: string; detail?: string }>;

  return (
    <div className="flex flex-col gap-2">
      <ConflictCard
        title={`${KIND_LABEL[conflict.kind]}${conflict.severity === 'block' ? ' · blocking' : ''}`}
        sides={sides}
        suggestion={conflict.detail}
      />
      {conflict.options.length > 0 ? (
        <div className="flex flex-col gap-1.5 pl-1">
          {conflict.options.map((o) => {
            const active = choice === o.key;
            return (
              <button
                key={o.key}
                type="button"
                onClick={() => onChoose(o.key)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition active:scale-[0.99] ${
                  active
                    ? 'border-[#0F8B8D] bg-[#E7F4F4] text-[#0F8B8D]'
                    : 'border-[#E4E0D6] bg-white text-[#1C2B4D]'
                }`}
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    active ? 'border-[#0F8B8D] bg-[#0F8B8D]' : 'border-[#C9C4B8]'
                  }`}
                >
                  {active ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                </span>
                {o.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export const PlanningConvergence: React.FC<PlanningConvergenceProps> = ({
  onOpenControlTower,
}) => {
  const [date, setDate] = useState<string>(todayIso());
  const [shift, setShift] = useState<string>(currentShift());
  const [data, setData] = useState<PlanningReadiness | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<PlanningGenerateResult | null>(null);
  const [published, setPublished] = useState<PlanningPublishResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const r = await pscApi.planningReadiness(date, shift);
      setData(r);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load readiness');
    } finally {
      setLoading(false);
    }
  }, [date, shift]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const segments = useMemo(() => (data ? toSegments(data) : []), [data]);
  const blocking = useMemo(
    () => (data?.conflicts ?? []).filter((c) => c.severity === 'block'),
    [data]
  );
  const warnings = useMemo(
    () => (data?.conflicts ?? []).filter((c) => c.severity === 'warn'),
    [data]
  );

  const generate = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await pscApi.planningGenerate(
        { date, shift, dryRun: false },
        newIdempotencyKey()
      );
      setDraft(r);
      setPublished(null);
      setToast(`Draft built · ${r.created} entries`);
    } catch (e: any) {
      setError(e?.message ?? 'Generate failed');
    } finally {
      setBusy(false);
    }
  }, [date, shift]);

  const publish = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await pscApi.planningPublish({ date, shift }, newIdempotencyKey());
      setPublished(r);
      setDraft(null);
      setToast(`Published v${r.plan.version} · ${r.entries} entries`);
      void load();
    } catch (e: any) {
      setError(e?.message ?? 'Publish failed');
    } finally {
      setBusy(false);
    }
  }, [date, shift, load]);

  const nudge = useCallback(async () => {
    setBusy(true);
    try {
      await pscApi.planningNudge(
        { date, shift, message: `Shift ${shift} plan is converging — check your queue.` },
        newIdempotencyKey()
      );
      setToast('Nudge sent to the floor');
    } catch (e: any) {
      setError(e?.message ?? 'Nudge failed');
    } finally {
      setBusy(false);
    }
  }, [date, shift]);

  const canPublish = !!data && blocking.length === 0 && !published;

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Planning Convergence"
        subtitle={`${date} · Shift ${shift}`}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E0D6] bg-white text-[#1C2B4D] active:scale-95 transition"
            aria-label="Refresh"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />

      <OfflineBanner />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 p-4 pb-28">
        {/* Date + shift picker */}
        <section className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-[#E4E0D6] bg-white px-3 py-2 text-sm text-[#1C2B4D]"
          />
          <div className="flex gap-1">
            {SHIFTS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setShift(s)}
                className={`rounded-lg border px-3 py-2 text-sm font-semibold transition ${
                  shift === s
                    ? 'border-[#0F8B8D] bg-[#0F8B8D] text-white'
                    : 'border-[#E4E0D6] bg-white text-[#1C2B4D]'
                }`}
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                {s}
              </button>
            ))}
          </div>
        </section>

        {error ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#EBD49A] bg-[#FBF0D6]/50 p-3 text-sm text-[#8A5A00]">
            <AlertTriangle size={16} /> {error}
          </div>
        ) : null}

        {/* Readiness */}
        <section className="flex flex-col gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1C2B4D]">Shift readiness</h2>
            {data ? (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  data.ready ? 'bg-[#E7F4EE] text-[#1F8A5F]' : 'bg-[#FBEAE8] text-[#C4433A]'
                }`}
              >
                {data.ready ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                {data.ready ? 'Ready' : 'Not ready'}
              </span>
            ) : null}
          </div>
          {loading && !data ? (
            <div className="h-16 animate-pulse rounded-lg bg-[#F1EFE9]" />
          ) : segments.length > 0 ? (
            <ReadinessMeter segments={segments} />
          ) : null}
        </section>

        {/* Conflicts */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-[#1C2B4D]">
            Conflicts{' '}
            <span className="text-[#6B7280]">
              ({blocking.length} blocking · {warnings.length} warning)
            </span>
          </h2>
          {data && data.conflicts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white p-3 text-sm text-[#1F8A5F]">
              <CheckCircle2 size={16} /> No conflicts — the shift is clear to publish.
            </div>
          ) : (
            (data?.conflicts ?? []).map((c, i) => (
              <ConflictRow
                key={`${c.kind}-${c.machineId ?? ''}-${c.orderId ?? ''}-${c.materialId ?? ''}-${i}`}
                conflict={c}
                choice={choices[`${c.kind}-${i}`] ?? null}
                onChoose={(key) =>
                  setChoices((prev) => ({ ...prev, [`${c.kind}-${i}`]: key }))
                }
              />
            ))
          )}
        </section>

        {/* Draft plan */}
        {draft ? (
          <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-4">
            <h2 className="text-sm font-semibold text-[#1C2B4D]">
              Draft plan · {draft.created} entries
            </h2>
            <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {draft.drafts.map((d, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-lg bg-[#F6F4EF] px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-[#1C2B4D]">
                    {d.machineCode ?? d.machineId.slice(0, 8)}
                  </span>
                  <span className="text-[#6B7280]">{d.orderNo ?? '—'}</span>
                  <span className="font-mono text-[#0F8B8D]">{d.plannedQty}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {/* Published banner */}
        {published ? (
          <section className="flex items-center gap-2 rounded-2xl border border-[#BFE3D2] bg-[#E7F4EE] p-4 text-sm text-[#1F8A5F]">
            <Lock size={16} />
            Published v{published.plan.version} · {published.entries} entries frozen.
          </section>
        ) : null}

        {/* Actions */}
        <section className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void generate()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-4 py-3 text-sm font-semibold text-[#1C2B4D] active:scale-95 transition disabled:opacity-50"
            style={{ minHeight: TOUCH_TARGET_PX }}
          >
            <Sparkles size={16} /> Generate draft
          </button>
          <button
            type="button"
            onClick={() => void publish()}
            disabled={busy || !canPublish}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0F8B8D] px-4 py-3 text-sm font-semibold text-white active:scale-95 transition disabled:opacity-50"
            style={{ minHeight: TOUCH_TARGET_PX }}
          >
            <Hammer size={16} /> Publish plan
          </button>
          <button
            type="button"
            onClick={() => void nudge()}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-4 py-3 text-sm font-semibold text-[#1C2B4D] active:scale-95 transition disabled:opacity-50"
            style={{ minHeight: TOUCH_TARGET_PX }}
          >
            <Send size={16} /> Nudge floor
          </button>
          {onOpenControlTower ? (
            <button
              type="button"
              onClick={onOpenControlTower}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-4 py-3 text-sm font-semibold text-[#0F8B8D] active:scale-95 transition"
              style={{ minHeight: TOUCH_TARGET_PX }}
            >
              Control Tower →
            </button>
          ) : null}
        </section>
      </main>

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <div className="rounded-full bg-[#14213D] px-4 py-2 text-sm font-medium text-white shadow-lg">
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default PlanningConvergence;
