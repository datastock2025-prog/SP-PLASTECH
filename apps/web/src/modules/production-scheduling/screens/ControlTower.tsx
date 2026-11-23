// ============================================================================
// ControlTower — Screen 8 (Desktop Control Tower).
// apps/web/src/modules/production-scheduling/screens/ControlTower.tsx
//
// The desktop command view. Where the mobile screens are for the floor, this
// is for the planner sitting at a monitor: one screen, everything that needs a
// decision, live.
//
// Layout (§5 responsive rules, >1280px):
//   ┌───────────────────────────────────────────────────────────┐
//   │  STICKY PULSE BAR  (hero % + exception tiles)             │
//   ├───────────────────────┬───────────────────────────────────┤
//   │  WORK QUEUE  (35%)    │  LIVE ISSUES FEED  (65%)          │
//   │  machines needing     │  newest first, SLA countdown,     │
//   │  a decision           │  auto-computed impact             │
//   └───────────────────────┴───────────────────────────────────┘
//   + optional HEAT-MAP toggle (machine grid coloured by status)
//
// Data: GET /pulse (Tier 3), GET /issues (Tier 3), GET /machines/search (Tier 3).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Grid3x3,
  ListChecks,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import {
  pscApi,
  type PulseData,
  type PulseAttention,
  type IssueRow,
  type MachineFinderRow,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { PulseTile } from '../components/ui/PulseTile';
import { IssueCard } from '../components/ui/IssueCard';
import { ProgressRing } from '../components/ui/ProgressRing';
import { MACHINE_DAY_STATUS_TOKENS, TOUCH_TARGET_PX } from '../model/tokens';
import { currentShift, todayIso } from './ProductionInputKiosk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface ControlTowerProps {
  /** Navigate to Planning Convergence (Screen 7). */
  onOpenPlanning?: () => void;
  /** Open a machine's detail (Screen 3). */
  onOpenMachine?: (code: string) => void;
}

const SHIFTS = ['A', 'B', 'C'];

// ---------------------------------------------------------------------------
// Work-queue row — a machine that needs a decision.
// ---------------------------------------------------------------------------
const WorkRow: React.FC<{
  row: PulseAttention;
  onOpen?: (code: string) => void;
}> = ({ row, onOpen }) => {
  const token = MACHINE_DAY_STATUS_TOKENS[row.status];
  const pctDone =
    row.plannedQty > 0 ? Math.min(100, Math.round((row.producedQty / row.plannedQty) * 100)) : 0;
  return (
    <button
      type="button"
      onClick={() => onOpen?.(row.code)}
      className="flex w-full items-center gap-3 rounded-xl border border-[#E4E0D6] bg-white p-3 text-left transition hover:border-[#0F8B8D] active:scale-[0.99]"
      style={{ minHeight: TOUCH_TARGET_PX }}
    >
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ background: token?.solid ?? '#9CA3AF' }}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold text-[#1C2B4D]">
          {row.code} · {row.name}
        </span>
        <span className="truncate text-[11px] text-[#6B7280]">{row.reason}</span>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <span className="font-mono text-xs text-[#0F8B8D]">{pctDone}%</span>
        <span className="text-[10px] text-[#6B7280]">
          {row.producedQty}/{row.plannedQty}
        </span>
      </div>
    </button>
  );
};

// ---------------------------------------------------------------------------
// Heat-map cell — one machine coloured by day status.
// ---------------------------------------------------------------------------
const HeatCell: React.FC<{ m: MachineFinderRow; onOpen?: (code: string) => void }> = ({
  m,
  onOpen,
}) => {
  const token = MACHINE_DAY_STATUS_TOKENS[m.dayStatus];
  return (
    <button
      type="button"
      onClick={() => onOpen?.(m.code)}
      title={`${m.code} · ${token?.label ?? m.dayStatus}`}
      className="flex aspect-square flex-col items-center justify-center rounded-lg border border-[#E4E0D6] text-[10px] font-semibold transition hover:scale-105"
      style={{ background: token?.bg ?? '#F1EFE9', color: token?.fg ?? '#6B7280' }}
    >
      {m.code}
    </button>
  );
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export const ControlTower: React.FC<ControlTowerProps> = ({ onOpenPlanning, onOpenMachine }) => {
  const [date, setDate] = useState<string>(todayIso());
  const [shift, setShift] = useState<string>(currentShift());
  const [pulse, setPulse] = useState<PulseData | null>(null);
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [machines, setMachines] = useState<MachineFinderRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heat, setHeat] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, iss, m] = await Promise.all([
        pscApi.pulse(date, shift),
        pscApi.listIssues({ status: 'reported' }),
        pscApi.searchMachines({ date, shift }),
      ]);
      setPulse(p);
      setIssues(iss);
      setMachines(m.rows);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load control tower');
    } finally {
      setLoading(false);
    }
  }, [date, shift]);

  useEffect(() => {
    void load();
  }, [load]);

  // Live refresh every 30s while the tab is visible.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const h = setInterval(tick, 30_000);
    return () => clearInterval(h);
  }, [load]);

  const heroPct = pulse?.hero.pct ?? 0;
  const attention = pulse?.needsAttention ?? [];
  const openIssues = useMemo(
    () => issues.filter((i) => i.status !== 'resolved' && i.status !== 'closed'),
    [issues]
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Control Tower"
        subtitle={`${date} · Shift ${shift}`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHeat((v) => !v)}
              className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                heat
                  ? 'border-[#0F8B8D] bg-[#0F8B8D] text-white'
                  : 'border-[#E4E0D6] bg-white text-[#1C2B4D]'
              }`}
              aria-pressed={heat}
            >
              <Grid3x3 size={14} /> Heat map
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E0D6] bg-white text-[#1C2B4D] active:scale-95 transition"
              aria-label="Refresh"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      />

      <OfflineBanner />

      {/* Sticky pulse bar */}
      <div className="sticky top-0 z-30 border-b border-[#E4E0D6] bg-[#F6F4EF]/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <ProgressRing
              produced={pulse?.hero.producedTotal ?? 0}
              planned={pulse?.hero.plannedTotal ?? 0}
              size={56}
              showLabel
            />
            <div className="flex flex-col">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                Shift output
              </span>
              <span className="text-sm font-semibold text-[#1C2B4D]">
                {pulse?.hero.producedTotal ?? 0} / {pulse?.hero.plannedTotal ?? 0}
              </span>
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="min-w-[150px] flex-1">
              <PulseTile
                label="Needs attention"
                value={attention.length}
                icon={AlertTriangle}
                accent="#C4433A"
                accentBg="#FBE1DE"
                alert={attention.length > 0}
              />
            </div>
            <div className="min-w-[150px] flex-1">
              <PulseTile
                label="Open issues"
                value={openIssues.length}
                icon={Activity}
                accent="#B9790A"
                accentBg="#FBF0D6"
                alert={openIssues.length > 0}
              />
            </div>
            <div className="min-w-[150px] flex-1">
              <PulseTile
                label="Machines"
                value={pulse?.machineCount ?? machines.length}
                icon={Wrench}
                accent="#0F8B8D"
                accentBg="#DCF0EF"
              />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border border-[#E4E0D6] bg-white px-2 py-1.5 text-xs text-[#1C2B4D]"
            />
            <div className="flex gap-1">
              {SHIFTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setShift(s)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    shift === s
                      ? 'border-[#0F8B8D] bg-[#0F8B8D] text-white'
                      : 'border-[#E4E0D6] bg-white text-[#1C2B4D]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            {onOpenPlanning ? (
              <button
                type="button"
                onClick={onOpenPlanning}
                className="rounded-lg border border-[#E4E0D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F8B8D] active:scale-95 transition"
              >
                Planning →
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 p-4">
        {error ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#EBD49A] bg-[#FBF0D6]/50 p-3 text-sm text-[#8A5A00]">
            <AlertTriangle size={16} /> {error}
          </div>
        ) : null}

        {/* Heat map (optional) */}
        {heat ? (
          <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-4">
            <h2 className="text-sm font-semibold text-[#1C2B4D]">
              Machine heat map{' '}
              <span className="text-[#6B7280]">({machines.length} machines)</span>
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-1.5">
              {machines.map((m) => (
                <HeatCell key={m.id} m={m} onOpen={onOpenMachine} />
              ))}
            </div>
          </section>
        ) : null}

        {/* Two-column desktop layout */}
        <div className="flex flex-col gap-4 lg:flex-row">
          {/* Work queue — 35% */}
          <section className="flex flex-col gap-2 lg:w-[35%]">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C2B4D]">
              <ListChecks size={16} className="text-[#0F8B8D]" /> Work queue
              <span className="text-[#6B7280]">({attention.length})</span>
            </h2>
            {loading && attention.length === 0 ? (
              <div className="flex flex-col gap-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-[#F1EFE9]" />
                ))}
              </div>
            ) : attention.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white p-3 text-sm text-[#1F8A5F]">
                <CheckCircle2 size={16} /> Nothing needs a decision right now.
              </div>
            ) : (
              attention.map((row) => (
                <WorkRow key={row.machineId} row={row} onOpen={onOpenMachine} />
              ))
            )}
          </section>

          {/* Live issues feed — 65% */}
          <section className="flex flex-col gap-2 lg:w-[65%]">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#1C2B4D]">
              <Activity size={16} className="text-[#B9790A]" /> Live issues feed
              <span className="text-[#6B7280]">({openIssues.length})</span>
            </h2>
            {loading && openIssues.length === 0 ? (
              <div className="flex flex-col gap-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded-xl bg-[#F1EFE9]" />
                ))}
              </div>
            ) : openIssues.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white p-3 text-sm text-[#1F8A5F]">
                <CheckCircle2 size={16} /> No open issues.
              </div>
            ) : (
              openIssues.map((i) => (
                <IssueCard
                  key={i.id}
                  title={i.title}
                  severity={i.severity}
                  status={i.status}
                  location={i.machineId ?? undefined}
                  reportedBy={i.reportedBy ?? undefined}
                />
              ))
            )}
          </section>
        </div>
      </main>
    </div>
  );
};

export default ControlTower;
