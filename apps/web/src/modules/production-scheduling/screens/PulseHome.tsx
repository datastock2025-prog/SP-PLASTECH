// ============================================================================
// PulseHome — Screen 2 (default landing). "Show exceptions, not inventory."
// apps/web/src/modules/production-scheduling/screens/PulseHome.tsx
//
// Clean, glove-friendly, thumb-first. One hero ProgressRing (plant output),
// a row of status chips (tap to filter the finder), and a NEEDS ATTENTION
// feed. Lightweight motion only (respects prefers-reduced-motion via CSS).
//
// Data: ONE aggregated query — GET /pulse?date&shift (Tier 3, §1L Rule #33).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  ChevronRight,
  HelpCircle,
  PauseCircle,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { pscApi, type PulseData, type MachineDayStatus } from '../api/pscApi';
import { mutationQueue } from '../model/mutationQueue';
import { ProgressRing } from '../components/ui/ProgressRing';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { MACHINE_DAY_STATUS_TOKENS, TYPE, TOUCH_TARGET_PX } from '../model/tokens';
import { currentShift, todayIso } from './ProductionInputKiosk';

export interface PulseHomeProps {
  /** Navigate to the machine finder, optionally pre-filtered by status. */
  onOpenFinder: (status?: MachineDayStatus) => void;
  /** Navigate to a machine detail by code. */
  onOpenMachine: (code: string) => void;
}

const CHIP_ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  confirmed: CheckCircle2,
  assumed: HelpCircle,
  maintenance: Wrench,
  idle: PauseCircle,
  down: AlertOctagon,
};

const CHIP_ORDER: MachineDayStatus[] = ['down', 'assumed', 'maintenance', 'idle', 'confirmed'];

export const PulseHome: React.FC<PulseHomeProps> = ({ onOpenFinder, onOpenMachine }) => {
  const [date] = useState(() => todayIso());
  const [shift] = useState(() => currentShift());
  const [data, setData] = useState<PulseData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [pending, setPending] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pscApi.pulse(date, shift);
      setData(res);
    } catch (e: any) {
      setError(e?.message ?? 'Could not load the pulse');
    } finally {
      setLoading(false);
    }
  }, [date, shift]);

  useEffect(() => {
    void load();
  }, [load]);

  // Offline-first (§1I Rule #22): on reconnect, replay every queued mutation
  // (machine status + qty heartbeat) with its original idempotency key, then
  // refresh the pulse so the operator sees the synced state.
  useEffect(() => {
    const refreshPending = () => {
      void mutationQueue.queuedCount().then(setPending);
    };
    refreshPending();
    const on = () => {
      setOnline(true);
      void mutationQueue.flush().then((n) => {
        refreshPending();
        if (n > 0) void load();
      });
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [load]);

  const hero = data?.hero ?? { plannedTotal: 0, producedTotal: 0, pct: 0 };
  const counts = data?.counts ?? {};
  const attention = data?.needsAttention ?? [];

  const heroColor = useMemo(() => {
    if (hero.pct >= 80) return '#1F8A5F';
    if (hero.pct >= 40) return '#B9790A';
    return '#C4433A';
  }, [hero.pct]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Pulse"
        subtitle={`${date} · Shift ${shift}`}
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
      {!online || pending > 0 ? <OfflineBanner pendingCount={pending} /> : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4 pb-24">
        {/* Hero — plant output for the shift */}
        <section className="flex items-center gap-4 rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <ProgressRing
            produced={hero.producedTotal}
            planned={hero.plannedTotal}
            size={92}
            stroke={9}
            color={heroColor}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Shift output
            </div>
            <div className={`${TYPE.display} text-[#1C2B4D]`}>
              {hero.producedTotal}
              <span className="text-base font-semibold text-[#6B7280]"> / {hero.plannedTotal}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#6B7280]">
              {data?.machineCount ?? 0} machines on the floor
            </div>
          </div>
        </section>

        {/* Status chips — tap to filter the finder */}
        <section className="flex gap-2 overflow-x-auto pb-1">
          {CHIP_ORDER.map((key) => {
            const token = MACHINE_DAY_STATUS_TOKENS[key];
            const Icon = CHIP_ICONS[key] ?? Activity;
            const n = counts[key] ?? 0;
            const loud = key === 'down' && n > 0;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onOpenFinder(key)}
                className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 transition active:scale-[0.97] ${
                  loud ? 'shadow-[0_0_0_1px_#FBE1DE]' : ''
                }`}
                style={{
                  minHeight: TOUCH_TARGET_PX,
                  color: token.fg,
                  backgroundColor: token.bg,
                  borderColor: token.border,
                }}
              >
                <Icon size={16} strokeWidth={2.5} />
                <span className="text-sm font-bold tabular-nums">{n}</span>
                <span className="text-[11px] font-semibold uppercase tracking-wide">
                  {token.label}
                </span>
              </button>
            );
          })}
        </section>

        {/* NEEDS ATTENTION feed */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <h2 className={TYPE.h2 + ' text-[#1C2B4D]'}>Needs attention</h2>
            {attention.length > 0 ? (
              <span className="text-[11px] font-semibold text-[#C4433A]">
                {attention.length}
              </span>
            ) : null}
          </div>

          {loading && !data ? (
            <div className="flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-16 animate-pulse rounded-xl border border-[#E4E0D6] bg-white"
                />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3 text-sm text-[#C4433A]">
              {error}
            </div>
          ) : attention.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#A9DCC3] bg-[#DCF3E7] p-3 text-sm font-semibold text-[#1F8A5F]">
              <CheckCircle2 size={18} strokeWidth={2.5} />
              All machines on track
            </div>
          ) : (
            attention.map((row) => {
              const token = MACHINE_DAY_STATUS_TOKENS[row.status];
              return (
                <button
                  key={row.machineId}
                  type="button"
                  onClick={() => onOpenMachine(row.code)}
                  className="flex items-center gap-3 rounded-xl border border-[#E4E0D6] bg-white p-3 text-left transition active:scale-[0.99] hover:border-[#0F8B8D]"
                  style={{ minHeight: TOUCH_TARGET_PX + 8 }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: token.bg, color: token.fg }}
                  >
                    {React.createElement(CHIP_ICONS[row.status] ?? Activity, {
                      size: 18,
                      strokeWidth: 2.5,
                    })}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`${TYPE.code} font-semibold text-[#1C2B4D]`}>
                        {row.code}
                      </span>
                      <span className="truncate text-sm text-[#1C2B4D]">{row.name}</span>
                    </div>
                    <div className="text-[11px] font-semibold" style={{ color: token.fg }}>
                      {row.reason}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-bold tabular-nums text-[#1C2B4D]">
                      {row.producedQty}
                      <span className="text-[11px] font-semibold text-[#6B7280]">
                        /{row.plannedQty}
                      </span>
                    </div>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-[#6B7280]" />
                </button>
              );
            })
          )}
        </section>
      </main>
    </div>
  );
};

export default PulseHome;
