// ============================================================================
// MachineFinder — Screen 3. Fuzzy search + status filter + machine detail.
// apps/web/src/modules/production-scheduling/screens/MachineFinder.tsx
//
// "Any machine reachable in <=2 taps from home" (§8 acceptance test #3):
// search "47", tap a status chip, or browse. Detail = fixed anatomy:
//   machine header · day status · today's entry · qty heartbeat · status change.
//
// Data: GET /machines/search (Tier 3) + GET /machines/:code/day (Tier 3).
// Mutations: POST /machines/:id/status (Tier 1) + POST /schedule/:id/production
// (Tier 1) — both idempotent + transactional outbox.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  ChevronLeft,
  HelpCircle,
  PauseCircle,
  Search,
  Wrench,
} from 'lucide-react';
import {
  pscApi,
  newIdempotencyKey,
  type MachineDayStatus,
  type MachineFinderRow,
  type MachineDayDetail,
} from '../api/pscApi';
import { mutationQueue } from '../model/mutationQueue';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ProgressRing } from '../components/ui/ProgressRing';
import { QtyStepper } from '../components/ui/QtyStepper';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import {
  MACHINE_DAY_STATUS_TOKENS,
  TYPE,
  TOUCH_TARGET_PX,
  formatQty,
} from '../model/tokens';
import { currentShift, todayIso, readOperatorName, writeOperatorName } from './ProductionInputKiosk';

export interface MachineFinderProps {
  /** Pre-filter by status (from a pulse chip). */
  initialStatus?: MachineDayStatus;
  /** Open a machine detail directly (from the pulse feed). */
  initialCode?: string;
  onBack: () => void;
}

const STATUS_ICONS: Record<string, React.ComponentType<{ size?: number; strokeWidth?: number }>> = {
  confirmed: CheckCircle2,
  assumed: HelpCircle,
  maintenance: Wrench,
  idle: PauseCircle,
  down: AlertOctagon,
};

const FILTERS: Array<{ key: MachineDayStatus | 'all'; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'down', label: 'Down' },
  { key: 'assumed', label: 'Assumed' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'idle', label: 'Idle' },
  { key: 'confirmed', label: 'Confirmed' },
];

// ---------------------------------------------------------------------------
// Detail view
// ---------------------------------------------------------------------------
const MachineDetail: React.FC<{
  code: string;
  date: string;
  shift: string;
  onBack: () => void;
}> = ({ code, date, shift, onBack }) => {
  const [detail, setDetail] = useState<MachineDayDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [operatorName, setOperatorName] = useState(() => readOperatorName());
  const [produced, setProduced] = useState(0);
  const [rejected, setRejected] = useState(0);
  const keyRef = useRef<string>(newIdempotencyKey());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pscApi.machineDay(code, date, shift);
      setDetail(res);
      setProduced(Number(res.entry?.producedQty ?? 0));
      setRejected(Number(res.entry?.rejectedQty ?? 0));
    } catch (e: any) {
      setError(e?.message ?? 'Could not load the machine');
    } finally {
      setLoading(false);
    }
  }, [code, date, shift]);

  useEffect(() => {
    void load();
  }, [load]);

  const setStatus = useCallback(
    async (status: MachineDayStatus) => {
      if (!detail) return;
      setBusy(true);
      setMessage(null);
      const payload = { status, date, shift };
      const key = newIdempotencyKey();
      // Offline-first (§1I Rule #22): if the device is offline, queue the
      // mutation with its stable key and replay it on reconnect (§1P.5).
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        await mutationQueue.enqueue('machine_status', detail.machine.id, payload, key);
        setMessage(`Queued ${MACHINE_DAY_STATUS_TOKENS[status].label} — will sync`);
        setBusy(false);
        return;
      }
      try {
        await pscApi.setMachineStatus(detail.machine.id, payload, key);
        setMessage(`Marked ${MACHINE_DAY_STATUS_TOKENS[status].label}`);
        await load();
      } catch (e: any) {
        // A network drop (no HTTP status) is queued, not lost.
        const httpStatus = e?.status ?? e?.response?.status ?? 0;
        if (httpStatus === 0) {
          await mutationQueue.enqueue('machine_status', detail.machine.id, payload, key);
          setMessage(`Queued ${MACHINE_DAY_STATUS_TOKENS[status].label} — will sync`);
        } else {
          setMessage(e?.message ?? 'Could not change status');
        }
      } finally {
        setBusy(false);
      }
    },
    [detail, date, shift, load]
  );

  const submitHeartbeat = useCallback(async () => {
    if (!detail?.entry) {
      setMessage('No schedule entry for this machine yet');
      return;
    }
    if (!operatorName.trim()) {
      setMessage('Enter your name first');
      return;
    }
    setBusy(true);
    setMessage(null);
    writeOperatorName(operatorName);
    const payload = {
      producedQty: produced,
      rejectedQty: rejected,
      operatorName: operatorName.trim(),
    };
    const key = keyRef.current;
    // Offline-first (§1I Rule #22): queue with the SAME stable key so a
    // replay can never double-apply (§1P.5).
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await mutationQueue.enqueue('qty_heartbeat', detail.entry.id, payload, key);
      keyRef.current = newIdempotencyKey();
      setMessage('Queued production — will sync');
      setBusy(false);
      return;
    }
    try {
      await pscApi.qtyHeartbeat(detail.entry.id, payload, key);
      keyRef.current = newIdempotencyKey();
      setMessage('Production saved');
      await load();
    } catch (e: any) {
      const httpStatus = e?.status ?? e?.response?.status ?? 0;
      if (httpStatus === 0) {
        await mutationQueue.enqueue('qty_heartbeat', detail.entry.id, payload, key);
        keyRef.current = newIdempotencyKey();
        setMessage('Queued production — will sync');
      } else {
        setMessage(e?.message ?? 'Could not save production');
      }
    } finally {
      setBusy(false);
    }
  }, [detail, operatorName, produced, rejected, load]);

  const status = detail?.dayStatus?.status ?? 'assumed';
  const token = MACHINE_DAY_STATUS_TOKENS[status];
  const planned = Number(detail?.entry?.plannedQty ?? 0);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title={detail?.machine.code ?? code}
        subtitle={detail ? `${detail.machine.name} · Shift ${shift}` : `${date} · Shift ${shift}`}
        onBack={onBack}
      />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4 pb-24">
        {loading && !detail ? (
          <div className="h-40 animate-pulse rounded-2xl border border-[#E4E0D6] bg-white" />
        ) : error ? (
          <div className="rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3 text-sm text-[#C4433A]">
            {error}
          </div>
        ) : detail ? (
          <>
            {/* Header — status + progress */}
            <section className="flex items-center gap-4 rounded-2xl border border-[#E4E0D6] bg-white p-4">
              <ProgressRing
                produced={produced}
                planned={planned}
                size={80}
                stroke={8}
                color={token.solid}
              />
              <div className="min-w-0 flex-1">
                <StatusBadge token={token} size="lg" />
                <div className="mt-2 text-sm text-[#1C2B4D]">
                  {formatQty(produced)} produced
                  {rejected > 0 ? (
                    <span className="text-[#C4433A]"> · {formatQty(rejected)} rejected</span>
                  ) : null}
                </div>
                <div className="text-[11px] text-[#6B7280]">
                  Planned {formatQty(planned)} · {detail.machine.capacityPerShift ?? 0}/shift
                </div>
              </div>
            </section>

            {/* Status change — big, glove-friendly buttons */}
            <section className="flex flex-col gap-2">
              <h2 className={TYPE.h2 + ' px-1 text-[#1C2B4D]'}>Machine status</h2>
              <div className="grid grid-cols-2 gap-2">
                {(['confirmed', 'down', 'maintenance', 'idle'] as MachineDayStatus[]).map((s) => {
                  const t = MACHINE_DAY_STATUS_TOKENS[s];
                  const Icon = STATUS_ICONS[s] ?? Activity;
                  const active = status === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={busy}
                      onClick={() => void setStatus(s)}
                      className={`flex items-center justify-center gap-2 rounded-xl border font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
                        active ? 'ring-2' : ''
                      }`}
                      style={{
                        minHeight: TOUCH_TARGET_PX + 8,
                        color: t.fg,
                        backgroundColor: active ? t.bg : '#FFFFFF',
                        borderColor: t.border,
                      }}
                    >
                      <Icon size={18} strokeWidth={2.5} />
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Qty heartbeat — one action, four effects */}
            <section className="flex flex-col gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-3">
              <h2 className={TYPE.h2 + ' text-[#1C2B4D]'}>Production</h2>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-[#1C2B4D]">Operator name</span>
                <input
                  value={operatorName}
                  onChange={(e) => setOperatorName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  className="rounded-xl border border-[#E4E0D6] bg-white px-3 text-base text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
                  style={{ height: TOUCH_TARGET_PX }}
                />
              </label>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-[#1C2B4D]">Produced</span>
                <QtyStepper value={produced} onChange={setProduced} />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-[#1C2B4D]">Rejected</span>
                <QtyStepper value={rejected} onChange={setRejected} />
              </div>
              <button
                type="button"
                disabled={busy || !detail.entry}
                onClick={() => void submitHeartbeat()}
                className="flex items-center justify-center gap-2 rounded-xl bg-[#0F8B8D] font-semibold text-white transition active:scale-[0.98] disabled:opacity-60"
                style={{ minHeight: TOUCH_TARGET_PX + 4 }}
              >
                <Activity size={18} strokeWidth={2.6} />
                Save production
              </button>
              {!detail.entry ? (
                <p className="text-[11px] text-[#6B7280]">
                  No schedule entry for this machine yet — report production from the kiosk first.
                </p>
              ) : null}
            </section>

            {message ? (
              <div className="rounded-xl border border-[#E4E0D6] bg-white p-3 text-sm text-[#1C2B4D]">
                {message}
              </div>
            ) : null}
          </>
        ) : null}
      </main>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Finder view
// ---------------------------------------------------------------------------
export const MachineFinder: React.FC<MachineFinderProps> = ({
  initialStatus,
  initialCode,
  onBack,
}) => {
  const [date] = useState(() => todayIso());
  const [shift] = useState(() => currentShift());
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState<MachineDayStatus | 'all'>(initialStatus ?? 'all');
  const [rows, setRows] = useState<MachineFinderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openCode, setOpenCode] = useState<string | null>(initialCode ?? null);
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pscApi.searchMachines({
        q: term.trim() || undefined,
        status: filter === 'all' ? undefined : filter,
        date,
        shift,
        limit: 100,
      });
      setRows(res.rows);
      setTotal(res.total);
    } catch (e: any) {
      setError(e?.message ?? 'Could not load machines');
    } finally {
      setLoading(false);
    }
  }, [term, filter, date, shift]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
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

  const grouped = useMemo(() => rows, [rows]);

  if (openCode) {
    return (
      <MachineDetail
        code={openCode}
        date={date}
        shift={shift}
        onBack={() => setOpenCode(null)}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Machines"
        subtitle={`${date} · Shift ${shift}`}
        onBack={onBack}
      />
      {!online ? <OfflineBanner /> : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 p-4 pb-24">
        {/* Search */}
        <div className="relative">
          <Search
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
          />
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search code or name (e.g. 47)"
            inputMode="search"
            className="w-full rounded-xl border border-[#E4E0D6] bg-white pl-10 pr-3 text-base text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
            style={{ height: TOUCH_TARGET_PX }}
          />
        </div>

        {/* Status filter */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const t = f.key === 'all' ? null : MACHINE_DAY_STATUS_TOKENS[f.key];
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className="shrink-0 rounded-full border px-3 text-sm font-semibold transition active:scale-[0.97]"
                style={{
                  minHeight: 40,
                  color: active ? '#FFFFFF' : t?.fg ?? '#1C2B4D',
                  backgroundColor: active ? t?.solid ?? '#0F8B8D' : '#FFFFFF',
                  borderColor: active ? t?.solid ?? '#0F8B8D' : '#E4E0D6',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div className="px-1 text-[11px] text-[#6B7280]">
          {loading ? 'Searching…' : `${total} machine${total === 1 ? '' : 's'}`}
        </div>

        {error ? (
          <div className="rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] p-3 text-sm text-[#C4433A]">
            {error}
          </div>
        ) : loading && grouped.length === 0 ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-16 animate-pulse rounded-xl border border-[#E4E0D6] bg-white"
              />
            ))}
          </div>
        ) : grouped.length === 0 ? (
          <div className="rounded-xl border border-[#E4E0D6] bg-white p-4 text-center text-sm text-[#6B7280]">
            No machines match.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {grouped.map((m) => {
              const token = MACHINE_DAY_STATUS_TOKENS[m.dayStatus];
              const Icon = STATUS_ICONS[m.dayStatus] ?? Activity;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setOpenCode(m.code)}
                  className="flex items-center gap-3 rounded-xl border border-[#E4E0D6] bg-white p-3 text-left transition active:scale-[0.99] hover:border-[#0F8B8D]"
                  style={{ minHeight: TOUCH_TARGET_PX + 8 }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: token.bg, color: token.fg }}
                  >
                    <Icon size={18} strokeWidth={2.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className={`${TYPE.code} font-semibold text-[#1C2B4D]`}>{m.code}</div>
                    <div className="truncate text-sm text-[#1C2B4D]">{m.name}</div>
                  </div>
                  <StatusBadge token={token} size="sm" />
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};

export default MachineFinder;
