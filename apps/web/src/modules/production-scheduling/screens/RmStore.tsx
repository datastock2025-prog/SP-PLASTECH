// ============================================================================
// RmStore — Screen 6 (Raw-Material Store).
// apps/web/src/modules/production-scheduling/screens/RmStore.tsx
//
// The RM Store keeper's console. Three jobs:
//   1. TODAY: NEED vs HAVE — the day's BOM explosion vs on-hand stock, so the
//      keeper sees exactly which materials will run short BEFORE the shift.
//   2. MOVEMENTS — receive / issue / count. Every movement is an append-only
//      ledger row (Tier 1, idempotent, outbox MATERIAL_*), and the cached
//      `current_stock` projection updates in the same transaction.
//   3. SHORTAGE WIZARD — tap a short material → guided receive flow that
//      pre-fills the material and the gap quantity.
//
// Data: GET /materials/today (Tier 3), POST /materials/receive|issue|count
//       (Tier 1, idempotent).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  Package,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  pscApi,
  newIdempotencyKey,
  type MaterialTodayRow,
  type MaterialTxnResult,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { QtyStepper } from '../components/ui/QtyStepper';
import { TOUCH_TARGET_PX } from '../model/tokens';
import { todayIso } from './ProductionInputKiosk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface RmStoreProps {
  /** Optional pre-selected material (from a shortage deep-link). */
  initialMaterialId?: string;
}

type TxnMode = 'receive' | 'issue' | 'count';

const MODES: Array<{
  key: TxnMode;
  label: string;
  icon: React.ComponentType<{ size?: number }>;
  accent: string;
}> = [
  { key: 'receive', label: 'Receive', icon: ArrowDownToLine, accent: '#1F8A5F' },
  { key: 'issue', label: 'Issue', icon: ArrowUpFromLine, accent: '#E8622C' },
  { key: 'count', label: 'Count', icon: ClipboardCheck, accent: '#0F8B8D' },
];

// ---------------------------------------------------------------------------
// Movement form (receive / issue / count)
// ---------------------------------------------------------------------------
const MovementForm: React.FC<{
  mode: TxnMode;
  materials: MaterialTodayRow[];
  initialMaterialId?: string;
  onDone: (r: MaterialTxnResult, mode: TxnMode) => void;
  onClose: () => void;
}> = ({ mode, materials, initialMaterialId, onDone, onClose }) => {
  const [materialId, setMaterialId] = useState(initialMaterialId ?? '');
  const [qty, setQty] = useState(0);
  const [refDoc, setRefDoc] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(
    () => materials.find((m) => m.materialId === materialId) ?? null,
    [materials, materialId]
  );

  // For a count, pre-fill with the current on-hand so the keeper only edits
  // the delta. For receive/issue, start at 0.
  useEffect(() => {
    if (mode === 'count' && selected) setQty(selected.have);
    else setQty(0);
  }, [mode, selected]);

  const submit = useCallback(async () => {
    if (!materialId) {
      setError('Pick a material.');
      return;
    }
    if (mode !== 'count' && qty <= 0) {
      setError('Quantity must be greater than zero.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const key = newIdempotencyKey();
      let result: MaterialTxnResult;
      if (mode === 'receive') {
        result = await pscApi.receiveMaterial(
          { materialId, qty, refDoc: refDoc.trim() || null, note: note.trim() || null },
          key
        );
      } else if (mode === 'issue') {
        result = await pscApi.issueMaterial(
          { materialId, qty, refDoc: refDoc.trim() || null, note: note.trim() || null },
          key
        );
      } else {
        result = await pscApi.countMaterial(
          { materialId, countedQty: qty, refDoc: refDoc.trim() || null, note: note.trim() || null },
          key
        );
      }
      onDone(result, mode);
    } catch (e: any) {
      setError(e?.message ?? 'Movement failed.');
    } finally {
      setBusy(false);
    }
  }, [mode, materialId, qty, refDoc, note, onDone]);

  const modeDef = MODES.find((m) => m.key === mode)!;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[#E4E0D6] bg-white p-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-sm font-semibold text-[#14213D]">
          <modeDef.icon size={16} />
          {modeDef.label} material
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-[#6B7280]"
          aria-label="Close"
        >
          <X size={18} />
        </button>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-[#6B7280]">Material</span>
        <select
          value={materialId}
          onChange={(e) => setMaterialId(e.target.value)}
          className="rounded-xl border border-[#E4E0D6] bg-white px-3 py-2 text-sm outline-none focus:border-[#0F8B8D]"
          style={{ minHeight: TOUCH_TARGET_PX }}
        >
          <option value="">Select a material…</option>
          {materials.map((m) => (
            <option key={m.materialId} value={m.materialId}>
              {m.code} — {m.name} ({m.have} {m.unit})
            </option>
          ))}
        </select>
      </label>

      {selected ? (
        <div className="flex items-center justify-between rounded-xl bg-[#F6F4EF] px-3 py-2 text-[11px]">
          <span className="text-[#6B7280]">
            On hand: <strong className="text-[#14213D]">{selected.have}</strong> {selected.unit}
          </span>
          <span className="text-[#6B7280]">
            Needed today: <strong className="text-[#14213D]">{selected.needed}</strong>
          </span>
        </div>
      ) : null}

      <QtyStepper
        label={mode === 'count' ? 'Counted quantity' : 'Quantity'}
        value={qty}
        onChange={setQty}
        step={mode === 'count' ? 1 : 10}
        min={0}
        presets={mode === 'count' ? undefined : [10, 50, 100, 500]}
      />

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-[#6B7280]">Reference doc (optional)</span>
        <input
          value={refDoc}
          onChange={(e) => setRefDoc(e.target.value)}
          placeholder="GRN-2026-001 / WO-123"
          className="rounded-xl border border-[#E4E0D6] px-3 py-2 text-sm outline-none focus:border-[#0F8B8D]"
          style={{ minHeight: TOUCH_TARGET_PX }}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-[#6B7280]">Note (optional)</span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="rounded-xl border border-[#E4E0D6] px-3 py-2 text-sm outline-none focus:border-[#0F8B8D]"
          style={{ minHeight: TOUCH_TARGET_PX }}
        />
      </label>

      {error ? (
        <span className="rounded-lg bg-[#FBEAE8] px-3 py-2 text-[11px] text-[#C4433A]">
          {error}
        </span>
      ) : null}

      <button
        type="button"
        onClick={submit}
        disabled={busy}
        className="rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        style={{ minHeight: TOUCH_TARGET_PX, background: modeDef.accent }}
      >
        {busy ? 'Saving…' : `Confirm ${modeDef.label.toLowerCase()}`}
      </button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Today need-vs-have row
// ---------------------------------------------------------------------------
const TodayRow: React.FC<{
  row: MaterialTodayRow;
  onResolve: (materialId: string) => void;
}> = ({ row, onResolve }) => {
  const coverage = row.needed > 0 ? Math.min(100, Math.round((row.have / row.needed) * 100)) : 100;
  return (
    <div
      className={`flex flex-col gap-2 rounded-2xl border p-3 ${
        row.short ? 'border-[#F0C4BF] bg-[#FBEAE8]' : 'border-[#E4E0D6] bg-white'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold text-[#14213D]">
            {row.code} · {row.name}
          </span>
          <span className="text-[11px] text-[#6B7280]">
            need {row.needed} {row.unit} · have {row.have} {row.unit}
          </span>
        </div>
        {row.short ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#C4433A] px-2 py-0.5 text-[11px] font-semibold text-white">
            <AlertTriangle size={11} /> short {row.gap}
          </span>
        ) : row.belowMin ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#B9790A] px-2 py-0.5 text-[11px] font-semibold text-white">
            below min
          </span>
        ) : (
          <span className="shrink-0 rounded-full bg-[#E7F4EE] px-2 py-0.5 text-[11px] font-semibold text-[#1F8A5F]">
            ok
          </span>
        )}
      </div>
      <span className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1EFE9]">
        <span
          className="block h-full rounded-full transition-[width] duration-500"
          style={{
            width: `${coverage}%`,
            background: row.short ? '#C4433A' : row.belowMin ? '#B9790A' : '#1F8A5F',
          }}
        />
      </span>
      {row.short ? (
        <button
          type="button"
          onClick={() => onResolve(row.materialId)}
          className="self-start rounded-lg bg-[#C4433A] px-3 py-1.5 text-[11px] font-semibold text-white"
          style={{ minHeight: 36 }}
        >
          Receive {row.gap} {row.unit}
        </button>
      ) : null}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export const RmStore: React.FC<RmStoreProps> = ({ initialMaterialId }) => {
  const [rows, setRows] = useState<MaterialTodayRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<TxnMode | null>(null);
  const [wizardMaterialId, setWizardMaterialId] = useState<string | undefined>(initialMaterialId);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await pscApi.materialsToday(todayIso());
      setRows(data);
    } catch (e: any) {
      setError(e?.message ?? 'Could not load today’s materials.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  const shortCount = useMemo(() => rows.filter((r) => r.short).length, [rows]);

  const openWizard = useCallback((materialId: string) => {
    setWizardMaterialId(materialId);
    setMode('receive');
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="RM Store"
        subtitle={`${rows.length} materials · ${shortCount} short today`}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg p-2 text-[#6B7280]"
            aria-label="Refresh"
          >
            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />
      <OfflineBanner />

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 p-4 pb-24">
        {/* Movement action row */}
        <div className="flex gap-2">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => {
                setWizardMaterialId(undefined);
                setMode((cur) => (cur === m.key ? null : m.key));
              }}
              className={`flex flex-1 flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-semibold transition-colors ${
                mode === m.key
                  ? 'border-transparent text-white'
                  : 'border-[#E4E0D6] bg-white text-[#14213D]'
              }`}
              style={{
                minHeight: TOUCH_TARGET_PX,
                background: mode === m.key ? m.accent : undefined,
              }}
            >
              <m.icon size={18} />
              {m.label}
            </button>
          ))}
        </div>

        {mode ? (
          <MovementForm
            mode={mode}
            materials={rows}
            initialMaterialId={wizardMaterialId}
            onDone={(r, m) => {
              setMode(null);
              setWizardMaterialId(undefined);
              flash(
                `${m === 'count' ? 'Counted' : m === 'receive' ? 'Received' : 'Issued'} ${r.material.code}`
              );
              void load();
            }}
            onClose={() => {
              setMode(null);
              setWizardMaterialId(undefined);
            }}
          />
        ) : null}

        {/* Today need-vs-have */}
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
            Today · need vs have
          </span>
          {shortCount > 0 ? (
            <span className="text-[11px] font-semibold text-[#C4433A]">
              {shortCount} short
            </span>
          ) : null}
        </div>

        {loading && rows.length === 0 ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-20 animate-pulse rounded-2xl border border-[#E4E0D6] bg-white"
              />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-6 text-center">
            <AlertTriangle size={24} className="text-[#C4433A]" />
            <span className="text-sm text-[#6B7280]">{error}</span>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-lg bg-[#0F8B8D] px-4 py-2 text-xs font-semibold text-white"
            >
              Retry
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-8 text-center">
            <Package size={28} className="text-[#9CA3AF]" />
            <span className="text-sm text-[#6B7280]">
              No materials needed today. Nothing scheduled.
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((r) => (
              <TodayRow key={r.materialId} row={r} onResolve={openWizard} />
            ))}
          </div>
        )}
      </main>

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
          <span className="rounded-full bg-[#14213D] px-4 py-2 text-xs font-medium text-white shadow-lg">
            {toast}
          </span>
        </div>
      ) : null}
    </div>
  );
};
