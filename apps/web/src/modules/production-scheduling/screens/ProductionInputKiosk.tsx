// ============================================================================
// PRODUCTION INPUT KIOSK — the operator's production entry (NO LOGIN)
// apps/web/src/modules/production-scheduling/screens/ProductionInputKiosk.tsx
//
// The operator reached this screen by scanning the machine's QR code, so the
// MACHINE is already known (bound in QrKioskEntry). Here they:
//   1. pick the ITEM from a dropdown that is filtered to what THIS machine can
//      produce (BOM-based, via GET /machines/:id/items),
//   2. enter produced qty (glove-friendly stepper),
//   3. enter rejection qty + reason,
//   4. enter downtime minutes + reason (optional),
//   5. submit — one tap. The entry is written to the PENDING STAGING QUEUE
//      (§3.1) with a stable Idempotency-Key and fanned out via the
//      transactional outbox (§1P.3 / §1P.5). It NEVER touches the live ledger
//      — a supervisor must approve it first (the Golden Rule).
//
// Offline-first (§1I Rule #22): if the network is down the entry is queued in
// IndexedDB with its original key and replayed on reconnect.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  PackageX,
  RefreshCw,
  LogOut,
  CloudUpload,
} from 'lucide-react';
import { pscApi, newIdempotencyKey, type ProductRow, type StagingSubmitInput } from '../api/pscApi';
import { draftStore, type IssueDraft } from '../model/draftStore';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { QtyStepper } from '../components/ui/QtyStepper';
import { TYPE, TOUCH_TARGET_PX } from '../model/tokens';
import type { KioskBinding } from './QrKioskEntry';

// ---------------------------------------------------------------------------
// Shift helper — the current shift from the wall clock (A/B/C)
// ---------------------------------------------------------------------------
export function currentShift(d = new Date()): string {
  const h = d.getHours();
  if (h >= 6 && h < 14) return 'A';
  if (h >= 14 && h < 22) return 'B';
  return 'C';
}

export function todayIso(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Operator name — there is NO login, so the operator identifies by name.
// Persisted in localStorage so it is typed once and reused across shifts.
// ---------------------------------------------------------------------------
const OPERATOR_KEY = 'psc.kiosk.operator';

export function readOperatorName(): string {
  try {
    return localStorage.getItem(OPERATOR_KEY) || '';
  } catch {
    return '';
  }
}

export function writeOperatorName(name: string): void {
  try {
    localStorage.setItem(OPERATOR_KEY, name.trim());
  } catch {
    /* storage unavailable — the in-memory value still works this session */
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export interface ProductionInputKioskProps {
  binding: KioskBinding;
  /** Leave the kiosk (unbind the machine). */
  onExit: () => void;
}

type SubmitState = 'idle' | 'submitting' | 'done' | 'queued' | 'error';

export const ProductionInputKiosk: React.FC<ProductionInputKioskProps> = ({ binding, onExit }) => {
  const [items, setItems] = useState<ProductRow[]>([]);
  const [loadingItems, setLoadingItems] = useState(true);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const [operatorName, setOperatorName] = useState(() => readOperatorName());
  const [productId, setProductId] = useState('');
  const [producedQty, setProducedQty] = useState(0);
  const [rejectedQty, setRejectedQty] = useState(0);
  const [rejectionReason, setRejectionReason] = useState('');
  const [downtimeMinutes, setDowntimeMinutes] = useState(0);
  const [downtimeReason, setDowntimeReason] = useState('');
  const [note, setNote] = useState('');

  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [queuedCount, setQueuedCount] = useState(0);

  const date = useMemo(() => todayIso(), []);
  const shift = useMemo(() => currentShift(), []);

  // Stable idempotency key for THIS entry — regenerated only after a success.
  const [idemKey, setIdemKey] = useState(() => newIdempotencyKey());

  // -------------------------------------------------------------------------
  // Load the machine-scoped item dropdown (BOM-filtered)
  // -------------------------------------------------------------------------
  const loadItems = useCallback(async () => {
    setLoadingItems(true);
    setItemsError(null);
    try {
      const rows = await pscApi.machineItems(binding.machineId);
      setItems(rows);
      if (rows.length === 1) setProductId(rows[0].id);
    } catch (e: any) {
      setItemsError(e?.message || 'Could not load items for this machine.');
    } finally {
      setLoadingItems(false);
    }
  }, [binding.machineId]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  // -------------------------------------------------------------------------
  // Online/offline + queued count
  // -------------------------------------------------------------------------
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

  const refreshQueued = useCallback(async () => {
    setQueuedCount(await draftStore.queuedCount());
  }, []);

  useEffect(() => {
    void refreshQueued();
  }, [refreshQueued]);

  // -------------------------------------------------------------------------
  // Build the payload
  // -------------------------------------------------------------------------
  const buildPayload = useCallback(
    (): StagingSubmitInput => ({
      machineId: binding.machineId,
      productId: productId || null,
      date,
      shift,
      goodQty: producedQty,
      rejectedQty,
      operatorName: operatorName.trim(),
      // The staging queue stores the core qty; the operator's extra context
      // (downtime, reasons, note) rides along in deviceMeta so nothing is lost
      // and the supervisor sees the full picture when reviewing.
      deviceMeta: {
        downtimeMinutes,
        downtimeReason: downtimeReason.trim() || null,
        rejectionReason: rejectionReason.trim() || null,
        note: note.trim() || null,
      },
    }),
    [
      binding.machineId,
      productId,
      date,
      shift,
      operatorName,
      producedQty,
      rejectedQty,
      downtimeMinutes,
      downtimeReason,
      rejectionReason,
      note,
    ]
  );

  const canSubmit =
    !!productId &&
    operatorName.trim().length > 0 &&
    producedQty >= 0 &&
    (downtimeMinutes === 0 || downtimeReason.trim().length > 0) &&
    submitState !== 'submitting';

  // -------------------------------------------------------------------------
  // Submit — online writes directly; offline queues with the SAME key
  // -------------------------------------------------------------------------
  const submit = useCallback(async () => {
    if (!canSubmit) return;
    setSubmitState('submitting');
    setMessage(null);
    // Remember the operator for the next entry (no login on the shop floor).
    writeOperatorName(operatorName);
    const payload = buildPayload();

    if (!online) {
      // Queue offline with the stable key (§1P.5 + §1I Rule #22).
      const draft: IssueDraft = {
        localId: idemKey,
        idempotencyKey: idemKey,
        input: payload as any,
        createdAt: new Date().toISOString(),
        state: 'queued',
      };
      await draftStore.put(draft);
      await refreshQueued();
      setSubmitState('queued');
      setMessage('Saved on this device — it will sync automatically when you are back online.');
      return;
    }

    try {
      await pscApi.submitStaging(payload, idemKey);
      setSubmitState('done');
      setMessage('Sent for supervisor approval.');
      // Reset for the next entry with a fresh key.
      setProducedQty(0);
      setRejectedQty(0);
      setRejectionReason('');
      setDowntimeMinutes(0);
      setDowntimeReason('');
      setNote('');
      setIdemKey(newIdempotencyKey());
    } catch (e: any) {
      setSubmitState('error');
      setMessage(e?.message || 'Could not save. Check the connection and try again.');
    }
  }, [canSubmit, buildPayload, online, idemKey, refreshQueued, operatorName]);

  // -------------------------------------------------------------------------
  // Replay queued entries when we come back online
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    (async () => {
      const queued = await draftStore.queued();
      for (const d of queued) {
        if (cancelled) return;
        try {
          await pscApi.submitStaging(d.input as any, d.idempotencyKey);
          await draftStore.remove(d.localId);
        } catch {
          // Leave it queued; try again on the next reconnect.
          break;
        }
      }
      if (!cancelled) await refreshQueued();
    })();
    return () => {
      cancelled = true;
    };
  }, [online, refreshQueued]);

  const busy = submitState === 'submitting';

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title={binding.code}
        subtitle={
          operatorName.trim()
            ? `${binding.name} · Shift ${shift} · ${operatorName.trim()}`
            : `${binding.name} · Shift ${shift}`
        }
        actions={
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit kiosk"
            className="flex items-center justify-center rounded-lg text-[#6B7280] active:scale-95"
            style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
          >
            <LogOut size={20} strokeWidth={2.5} />
          </button>
        }
      />

      {!online ? <OfflineBanner pendingCount={queuedCount} /> : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4 pb-28">
        {/* Operator name — no login, so the operator identifies by name */}
        <section className="flex flex-col gap-1.5">
          <label htmlFor="psc-operator" className="text-sm font-semibold text-[#1C2B4D]">
            Operator name
          </label>
          <input
            id="psc-operator"
            value={operatorName}
            onChange={(e) => setOperatorName(e.target.value)}
            placeholder="Your name"
            autoComplete="name"
            className="rounded-xl border border-[#E4E0D6] bg-white px-3 text-base text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
            style={{ height: TOUCH_TARGET_PX }}
          />
        </section>

        {/* Item dropdown — machine-scoped (BOM-filtered) */}
        <section className="flex flex-col gap-1.5">
          <label htmlFor="psc-item" className="text-sm font-semibold text-[#1C2B4D]">
            Item
          </label>
          {loadingItems ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-3 py-3 text-sm text-[#6B7280]">
              <Loader2 className="animate-spin" size={16} /> Loading items for {binding.code}…
            </div>
          ) : itemsError ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F0B7B1] bg-[#FBE1DE] px-3 py-2 text-sm text-[#C4433A]">
              <span>{itemsError}</span>
              <button
                type="button"
                onClick={() => void loadItems()}
                className="flex items-center gap-1 font-semibold"
              >
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#EBD49A] bg-[#FBF0D6] px-3 py-2 text-sm text-[#B9790A]">
              <PackageX size={16} /> No items are configured for this machine.
            </div>
          ) : (
            <select
              id="psc-item"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="rounded-xl border border-[#E4E0D6] bg-white px-3 text-base text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
              style={{ height: TOUCH_TARGET_PX }}
            >
              <option value="">Select an item…</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.sku} — {it.name}
                </option>
              ))}
            </select>
          )}
        </section>

        {/* Produced qty */}
        <section className="rounded-2xl border border-[#E4E0D6] bg-white p-3">
          <QtyStepper
            label="Produced (good)"
            value={producedQty}
            onChange={setProducedQty}
            step={10}
            presets={[10, 50, 100, 500]}
            disabled={busy}
          />
        </section>

        {/* Rejection */}
        <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-3">
          <QtyStepper
            label="Rejected"
            value={rejectedQty}
            onChange={setRejectedQty}
            step={1}
            presets={[1, 5, 10]}
            disabled={busy}
          />
          {rejectedQty > 0 ? (
            <input
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Rejection reason (e.g. flash, short shot)"
              className="rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
              style={{ height: TOUCH_TARGET_PX }}
            />
          ) : null}
        </section>

        {/* Downtime */}
        <section className="flex flex-col gap-2 rounded-2xl border border-[#E4E0D6] bg-white p-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#1C2B4D]">
            <Wrench size={16} strokeWidth={2.5} /> Downtime (minutes)
          </div>
          <QtyStepper
            label="Downtime minutes"
            value={downtimeMinutes}
            onChange={setDowntimeMinutes}
            step={5}
            presets={[5, 15, 30, 60]}
            disabled={busy}
          />
          {downtimeMinutes > 0 ? (
            <input
              value={downtimeReason}
              onChange={(e) => setDowntimeReason(e.target.value)}
              placeholder="Downtime reason (required)"
              className="rounded-xl border border-[#E4E0D6] bg-white px-3 text-sm text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
              style={{ height: TOUCH_TARGET_PX }}
            />
          ) : null}
        </section>

        {/* Optional note */}
        <section className="flex flex-col gap-1.5">
          <label htmlFor="psc-note" className="text-sm font-semibold text-[#1C2B4D]">
            Note (optional)
          </label>
          <textarea
            id="psc-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="rounded-xl border border-[#E4E0D6] bg-white px-3 py-2 text-sm text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
          />
        </section>

        {/* Feedback */}
        {message ? (
          <div
            role="status"
            className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${
              submitState === 'error'
                ? 'border-[#F0B7B1] bg-[#FBE1DE] text-[#C4433A]'
                : submitState === 'queued'
                  ? 'border-[#EBD49A] bg-[#FBF0D6] text-[#B9790A]'
                  : 'border-[#A9DCC3] bg-[#DCF3E7] text-[#1F8A5F]'
            }`}
          >
            {submitState === 'error' ? (
              <AlertTriangle size={18} strokeWidth={2.5} className="mt-0.5 shrink-0" />
            ) : submitState === 'queued' ? (
              <CloudUpload size={18} strokeWidth={2.5} className="mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 size={18} strokeWidth={2.5} className="mt-0.5 shrink-0" />
            )}
            <span>{message}</span>
          </div>
        ) : null}
      </main>

      {/* Sticky submit — one tap, thumb-reachable */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E0D6] bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto w-full max-w-md">
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F8B8D] font-semibold text-white active:scale-[0.99] disabled:opacity-50"
            style={{ height: TOUCH_TARGET_PX }}
          >
            {busy ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle2 size={20} strokeWidth={2.5} />}
            {busy ? 'Saving…' : online ? 'Save production' : 'Save offline'}
          </button>
          <p className={`mt-1 text-center ${TYPE.meta}`}>
            {binding.code} · {date} · Shift {shift}
          </p>
        </div>
      </div>
    </div>
  );
};

export default ProductionInputKiosk;
