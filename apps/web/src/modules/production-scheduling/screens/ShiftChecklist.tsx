// ============================================================================
// ShiftChecklist — Screen 4 (Shift Start Checklist).
// apps/web/src/modules/production-scheduling/screens/ShiftChecklist.tsx
//
// The supervisor's 60-second shift-start ritual. "Show exceptions, not
// inventory." Four priority-ordered sections:
//   1. DOWN          — machines flagged down (loudest, act first)
//   2. ASSUMED       — carried-forward machines nobody has confirmed yet
//   3. NEEDS CHECK   — has a plan entry but zero produced this shift
//   4. MAINTENANCE   — planned maintenance (informational)
//
// One-tap bulk-confirm per section (Tier 1, idempotent, batch
// MACHINE_STATUS_CHANGED) with an UNDO toast that re-confirms the previous
// status. Glove-friendly (48px targets), thumb-first, lightweight motion.
//
// Data: GET /shift/checklist?date&shift (Tier 3, §1L Rule #33).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  RefreshCw,
  Undo2,
  Wrench,
} from 'lucide-react';
import { pscApi, newIdempotencyKey, type MachineDayStatus } from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { MACHINE_DAY_STATUS_TOKENS, TYPE, TOUCH_TARGET_PX } from '../model/tokens';
import { currentShift, todayIso } from './ProductionInputKiosk';

// ---------------------------------------------------------------------------
// Types — mirror the GET /shift/checklist response (productionScheduling.hono.ts)
// ---------------------------------------------------------------------------
export interface ChecklistRow {
  machineId: string;
  code: string;
  name: string;
  groupId: string | null;
  status: MachineDayStatus;
  source: string;
  plannedQty: number;
  producedQty: number;
  hasEntry: boolean;
}

export interface ChecklistData {
  date: string;
  shift: string;
  total: number;
  counts: {
    assumed: number;
    down: number;
    maintenance: number;
    needsCheck: number;
  };
  sections: {
    assumed: ChecklistRow[];
    down: ChecklistRow[];
    maintenance: ChecklistRow[];
    needsCheck: ChecklistRow[];
  };
}

export interface ShiftChecklistProps {
  /** Navigate to a machine detail by code. */
  onOpenMachine: (code: string) => void;
}

type SectionKey = 'down' | 'assumed' | 'needsCheck' | 'maintenance';

interface SectionDef {
  key: SectionKey;
  title: string;
  hint: string;
  /** The status a bulk-confirm applies to this section. */
  confirmStatus: MachineDayStatus;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  /** Whether the section offers a one-tap bulk-confirm. */
  confirmable: boolean;
}

const SECTIONS: SectionDef[] = [
  {
    key: 'down',
    title: 'Down',
    hint: 'Machines flagged down — act first',
    confirmStatus: 'down',
    icon: AlertOctagon,
    confirmable: false,
  },
  {
    key: 'assumed',
    title: 'Assumed',
    hint: 'Carried forward — confirm they are running',
    confirmStatus: 'confirmed',
    icon: HelpCircle,
    confirmable: true,
  },
  {
    key: 'needsCheck',
    title: 'Needs check',
    hint: 'Planned but nothing produced yet',
    confirmStatus: 'confirmed',
    icon: CheckCircle2,
    confirmable: true,
  },
  {
    key: 'maintenance',
    title: 'Maintenance',
    hint: 'Planned maintenance this shift',
    confirmStatus: 'maintenance',
    icon: Wrench,
    confirmable: false,
  },
];

interface UndoState {
  machineIds: string[];
  previous: Record<string, MachineDayStatus>;
  label: string;
}

export const ShiftChecklist: React.FC<ShiftChecklistProps> = ({ onOpenMachine }) => {
  const [date] = useState(() => todayIso());
  const [shift] = useState(() => currentShift());
  const [data, setData] = useState<ChecklistData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [undo, setUndo] = useState<UndoState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pscApi.shiftChecklist(date, shift);
      setData(res);
    } catch (e: any) {
      setError(e?.message ?? 'Could not load the checklist');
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

  // Auto-dismiss the toast after 4s.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const sections = data?.sections;
  const counts = data?.counts;

  const bulkConfirm = useCallback(
    async (section: SectionDef, rows: ChecklistRow[]) => {
      if (rows.length === 0) return;
      setBusy(section.key);
      setError(null);
      try {
        const previous: Record<string, MachineDayStatus> = {};
        for (const r of rows) previous[r.machineId] = r.status;
        await pscApi.bulkConfirm(
          {
            machineIds: rows.map((r) => r.machineId),
            date,
            shift,
            status: section.confirmStatus,
          },
          newIdempotencyKey()
        );
        setUndo({
          machineIds: rows.map((r) => r.machineId),
          previous,
          label: `${rows.length} ${section.title.toLowerCase()} confirmed`,
        });
        setToast(`${rows.length} machine${rows.length === 1 ? '' : 's'} confirmed`);
        await load();
      } catch (e: any) {
        setError(e?.message ?? 'Bulk confirm failed');
      } finally {
        setBusy(null);
      }
    },
    [date, shift, load]
  );

  const runUndo = useCallback(async () => {
    if (!undo) return;
    setBusy('undo');
    setError(null);
    try {
      // Re-confirm each machine to its previous status (best-effort, grouped
      // by status so we issue one bulk call per distinct previous status).
      const byStatus = new Map<MachineDayStatus, string[]>();
      for (const id of undo.machineIds) {
        const st = undo.previous[id] ?? 'assumed';
        const arr = byStatus.get(st) ?? [];
        arr.push(id);
        byStatus.set(st, arr);
      }
      for (const [status, ids] of byStatus) {
        await pscApi.bulkConfirm(
          { machineIds: ids, date, shift, status },
          newIdempotencyKey()
        );
      }
      setToast('Undone');
      setUndo(null);
      await load();
    } catch (e: any) {
      setError(e?.message ?? 'Undo failed');
    } finally {
      setBusy(null);
    }
  }, [undo, date, shift, load]);

  const totalAttention = useMemo(() => {
    if (!counts) return 0;
    return counts.down + counts.assumed + counts.needsCheck;
  }, [counts]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Shift start"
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
      {!online ? <OfflineBanner /> : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4 pb-24">
        {/* Summary strip */}
        <section className="flex items-center gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-4">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Needs your attention
            </div>
            <div className={`${TYPE.display} text-[#1C2B4D]`}>
              {totalAttention}
              <span className="text-base font-semibold text-[#6B7280]">
                {' '}
                / {data?.total ?? 0}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#6B7280]">
              machines to review before the shift runs
            </div>
          </div>
          {totalAttention === 0 && data ? (
            <span className="flex items-center gap-1.5 rounded-xl border border-[#A9DCC3] bg-[#DCF3E7] px-3 py-2 text-sm font-semibold text-[#1F8A5F]">
              <CheckCircle2 size={18} strokeWidth={2.5} />
              Ready
            </span>
          ) : null}
        </section>

        {error ? (
          <div className="rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3 text-sm text-[#C4433A]">
            {error}
          </div>
        ) : null}

        {loading && !data ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse rounded-2xl border border-[#E4E0D6] bg-white"
              />
            ))}
          </div>
        ) : (
          SECTIONS.map((section) => {
            const rows = sections?.[section.key] ?? [];
            if (rows.length === 0) return null;
            const token = MACHINE_DAY_STATUS_TOKENS[section.confirmStatus];
            const isCollapsed = collapsed[section.key] ?? false;
            const Icon = section.icon;
            return (
              <section
                key={section.key}
                className="flex flex-col overflow-hidden rounded-2xl border border-[#E4E0D6] bg-white"
              >
                {/* Section header */}
                <div className="flex items-center gap-3 p-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: token.bg, color: token.fg }}
                  >
                    <Icon size={18} strokeWidth={2.5} />
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((c) => ({ ...c, [section.key]: !isCollapsed }))
                    }
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    style={{ minHeight: TOUCH_TARGET_PX }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className={`${TYPE.h2} text-[#1C2B4D]`}>{section.title}</span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums"
                          style={{ backgroundColor: token.bg, color: token.fg }}
                        >
                          {rows.length}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-[#6B7280]">{section.hint}</div>
                    </div>
                    <ChevronDown
                      size={18}
                      className={`shrink-0 text-[#6B7280] transition-transform ${
                        isCollapsed ? '-rotate-90' : ''
                      }`}
                    />
                  </button>
                </div>

                {!isCollapsed ? (
                  <>
                    {/* Bulk-confirm action */}
                    {section.confirmable ? (
                      <div className="px-3 pb-2">
                        <button
                          type="button"
                          disabled={busy === section.key}
                          onClick={() => void bulkConfirm(section, rows)}
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F8B8D] px-3 text-sm font-bold text-white transition active:scale-[0.98] disabled:opacity-60"
                          style={{ minHeight: TOUCH_TARGET_PX }}
                        >
                          <CheckCircle2 size={18} strokeWidth={2.5} />
                          {busy === section.key
                            ? 'Confirming…'
                            : `Confirm all ${rows.length} as ${token.label}`}
                        </button>
                      </div>
                    ) : null}

                    {/* Rows */}
                    <ul className="flex flex-col divide-y divide-[#F0EDE4] border-t border-[#F0EDE4]">
                      {rows.map((row) => (
                        <li key={row.machineId}>
                          <button
                            type="button"
                            onClick={() => onOpenMachine(row.code)}
                            className="flex w-full items-center gap-3 px-3 text-left transition active:bg-[#F6F4EF]"
                            style={{ minHeight: TOUCH_TARGET_PX + 8 }}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className={`${TYPE.code} font-semibold text-[#1C2B4D]`}>
                                  {row.code}
                                </span>
                                <span className="truncate text-sm text-[#1C2B4D]">
                                  {row.name}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#6B7280]">
                                {row.hasEntry
                                  ? `${row.producedQty} / ${row.plannedQty} produced`
                                  : 'No plan entry'}
                              </div>
                            </div>
                            <ChevronRight size={18} className="shrink-0 text-[#6B7280]" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </section>
            );
          })
        )}

        {!loading && data && totalAttention === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#A9DCC3] bg-[#DCF3E7] p-3 text-sm font-semibold text-[#1F8A5F]">
            <CheckCircle2 size={18} strokeWidth={2.5} />
            All machines confirmed — the shift is ready to run
          </div>
        ) : null}
      </main>

      {/* Undo toast */}
      {undo ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl bg-[#14213D] px-4 py-3 text-white shadow-lg">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
              {toast ?? undo.label}
            </span>
            <button
              type="button"
              disabled={busy === 'undo'}
              onClick={() => void runUndo()}
              className="flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-2 text-sm font-bold transition active:scale-95 disabled:opacity-60"
            >
              <Undo2 size={16} strokeWidth={2.5} />
              Undo
            </button>
          </div>
        </div>
      ) : toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl bg-[#14213D] px-4 py-3 text-sm font-semibold text-white shadow-lg">
            <CheckCircle2 size={18} strokeWidth={2.5} />
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default ShiftChecklist;
