// ============================================================================
// AdminQr — Screen 11 (Admin & QR Printing).
// apps/web/src/modules/production-scheduling/screens/AdminQr.tsx
//
// The one place the shop floor's physical layer is configured:
//   • Machines  — create / edit / soft-delete the 200-machine master, including
//                 the capacity-ceiling parameters (§3.2) the entry guard reads.
//   • Groups    — create machine groups (cells / lines) for the finder + heat map.
//   • QR Stickers — render each machine's kiosk QR and print a sticker sheet.
//
// The QR encodes the kiosk URL (`/kiosk?qr=<token>`) the operator scans. There
// is NO login: the token IS the machine binding. Rendering uses the `qrcode`
// library (already a dependency); printing uses the browser's native print
// dialog against a dedicated sticker sheet — the enterprise-standard for label
// stock, and it keeps the bundle free of a PDF engine.
//
// Data: GET/POST/PATCH/DELETE /admin/machines (Tier 1/3), GET/POST /admin/groups
//       (Tier 1/3), GET /admin/qr-stickers (Tier 3).
// ============================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Boxes,
  Check,
  Layers,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  pscApi,
  newIdempotencyKey,
  type AdminMachineRow,
  type AdminMachineInput,
  type AdminGroupRow,
  type QrStickerRow,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { TOUCH_TARGET_PX } from '../model/tokens';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface AdminQrProps {
  /** Back to the control tower / home. */
  onBack?: () => void;
}

type Tab = 'machines' | 'groups' | 'stickers';

const TABS: Array<{ key: Tab; label: string; icon: React.ElementType }> = [
  { key: 'machines', label: 'Machines', icon: Boxes },
  { key: 'groups', label: 'Groups', icon: Layers },
  { key: 'stickers', label: 'QR Stickers', icon: QrCode },
];

// ---------------------------------------------------------------------------
// QR rendering — lazy-load `qrcode` so it never blocks first paint.
// ---------------------------------------------------------------------------
async function renderQrDataUrl(text: string, size = 220): Promise<string> {
  const mod: any = await import('qrcode');
  const QR = mod?.default ?? mod;
  return QR.toDataURL(text, {
    width: size,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#14213D', light: '#FFFFFF' },
  });
}

/** A single QR image that renders itself once the lib resolves. */
const QrImage: React.FC<{ text: string; size?: number; className?: string }> = ({
  text,
  size = 220,
  className = '',
}) => {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    renderQrDataUrl(text, size)
      .then((d) => {
        if (alive) setSrc(d);
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [text, size]);

  if (!src) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg bg-[#F6F4EF] text-[#6B7280] ${className}`}
        style={{ width: size, height: size }}
      >
        <QrCode size={28} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt="Machine kiosk QR"
      width={size}
      height={size}
      className={`rounded-lg bg-white ${className}`}
    />
  );
};

// ---------------------------------------------------------------------------
// Machine editor (inline form)
// ---------------------------------------------------------------------------
interface MachineFormState {
  code: string;
  name: string;
  groupId: string;
  capacityPerShift: string;
  cycleTimeSeconds: string;
  activeCavities: string;
  capacityBufferPct: string;
  shiftDurationMinutes: string;
  minElapsedMinutes: string;
}

const EMPTY_FORM: MachineFormState = {
  code: '',
  name: '',
  groupId: '',
  capacityPerShift: '0',
  cycleTimeSeconds: '',
  activeCavities: '',
  capacityBufferPct: '10',
  shiftDurationMinutes: '480',
  minElapsedMinutes: '15',
};

function toForm(m: AdminMachineRow): MachineFormState {
  return {
    code: m.code,
    name: m.name,
    groupId: m.groupId ?? '',
    capacityPerShift: String(m.capacityPerShift ?? 0),
    cycleTimeSeconds: m.cycleTimeSeconds == null ? '' : String(m.cycleTimeSeconds),
    activeCavities: m.activeCavities == null ? '' : String(m.activeCavities),
    capacityBufferPct: String(m.capacityBufferPct ?? 10),
    shiftDurationMinutes: String(m.shiftDurationMinutes ?? 480),
    minElapsedMinutes: String(m.minElapsedMinutes ?? 15),
  };
}

function numOrNull(s: string): number | null {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function toInput(f: MachineFormState): AdminMachineInput {
  return {
    code: f.code.trim(),
    name: f.name.trim(),
    groupId: f.groupId.trim() === '' ? null : f.groupId.trim(),
    capacityPerShift: numOrNull(f.capacityPerShift) ?? 0,
    cycleTimeSeconds: numOrNull(f.cycleTimeSeconds),
    activeCavities: numOrNull(f.activeCavities),
    capacityBufferPct: numOrNull(f.capacityBufferPct) ?? 10,
    shiftDurationMinutes: numOrNull(f.shiftDurationMinutes) ?? 480,
    minElapsedMinutes: numOrNull(f.minElapsedMinutes) ?? 15,
  };
}

const Field: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  hint?: string;
}> = ({ label, value, onChange, type = 'text', placeholder, hint }) => (
  <label className="flex flex-col gap-1">
    <span className="text-[11px] font-medium text-[#6B7280]">{label}</span>
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-[#E4E0D6] bg-white px-3 py-2 text-sm text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
      style={{ minHeight: TOUCH_TARGET_PX }}
    />
    {hint ? <span className="text-[10px] text-[#9CA3AF]">{hint}</span> : null}
  </label>
);

const MachineEditor: React.FC<{
  initial: MachineFormState;
  groups: AdminGroupRow[];
  editing: boolean;
  busy: boolean;
  onCancel: () => void;
  onSave: (f: MachineFormState) => void;
}> = ({ initial, groups, editing, busy, onCancel, onSave }) => {
  const [f, setF] = useState<MachineFormState>(initial);
  const set = (k: keyof MachineFormState) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const valid = f.code.trim() !== '' && f.name.trim() !== '';

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-[#0F8B8D] bg-white p-3">
      <div className="text-sm font-semibold text-[#1C2B4D]">
        {editing ? 'Edit machine' : 'New machine'}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Code" value={f.code} onChange={set('code')} placeholder="MC-101" />
        <Field label="Name" value={f.name} onChange={set('name')} placeholder="Injection 101" />
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[11px] font-medium text-[#6B7280]">Group</span>
        <select
          value={f.groupId}
          onChange={(e) => set('groupId')(e.target.value)}
          className="rounded-lg border border-[#E4E0D6] bg-white px-3 py-2 text-sm text-[#1C2B4D] outline-none focus:border-[#0F8B8D]"
          style={{ minHeight: TOUCH_TARGET_PX }}
        >
          <option value="">— none —</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <Field
          label="Capacity / shift"
          value={f.capacityPerShift}
          onChange={set('capacityPerShift')}
          type="number"
        />
        <Field
          label="Cycle time (s)"
          value={f.cycleTimeSeconds}
          onChange={set('cycleTimeSeconds')}
          type="number"
          hint="Per part, per cavity"
        />
        <Field
          label="Active cavities"
          value={f.activeCavities}
          onChange={set('activeCavities')}
          type="number"
        />
        <Field
          label="Buffer %"
          value={f.capacityBufferPct}
          onChange={set('capacityBufferPct')}
          type="number"
        />
        <Field
          label="Shift minutes"
          value={f.shiftDurationMinutes}
          onChange={set('shiftDurationMinutes')}
          type="number"
        />
        <Field
          label="Min elapsed (m)"
          value={f.minElapsedMinutes}
          onChange={set('minElapsedMinutes')}
          type="number"
        />
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!valid || busy}
          onClick={() => onSave(f)}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F8B8D] px-3 py-2 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-40"
          style={{ minHeight: TOUCH_TARGET_PX }}
        >
          <Check size={16} /> {busy ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E0D6] px-3 py-2 text-sm font-medium text-[#1C2B4D] active:scale-[0.98]"
          style={{ minHeight: TOUCH_TARGET_PX }}
        >
          <X size={16} /> Cancel
        </button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export const AdminQr: React.FC<AdminQrProps> = ({ onBack }) => {
  const [tab, setTab] = useState<Tab>('machines');
  const [machines, setMachines] = useState<AdminMachineRow[]>([]);
  const [groups, setGroups] = useState<AdminGroupRow[]>([]);
  const [stickers, setStickers] = useState<QrStickerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // machine editor
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  // group form
  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [m, g] = await Promise.all([pscApi.adminMachines(), pscApi.adminGroups()]);
      setMachines(m);
      setGroups(g);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [load]);

  // Load stickers lazily the first time the tab is opened.
  useEffect(() => {
    if (tab !== 'stickers' || stickers.length > 0) return;
    let alive = true;
    pscApi
      .adminQrStickers()
      .then((rows) => {
        if (alive) setStickers(rows);
      })
      .catch((e: any) => {
        if (alive) setError(e?.message ?? 'Failed to load QR stickers.');
      });
    return () => {
      alive = false;
    };
  }, [tab, stickers.length]);

  const groupName = useMemo(() => {
    const map = new Map(groups.map((g) => [g.id, g.name]));
    return (id: string | null) => (id ? map.get(id) ?? '—' : '—');
  }, [groups]);

  // ---- machine actions ----
  const saveMachine = useCallback(
    async (f: MachineFormState) => {
      setBusy(true);
      try {
        if (editingId) {
          await pscApi.adminUpdateMachine(editingId, toInput(f), newIdempotencyKey());
          flash('Machine updated.');
        } else {
          await pscApi.adminCreateMachine(toInput(f), newIdempotencyKey());
          flash('Machine created.');
        }
        setEditingId(null);
        setShowNew(false);
        await load();
      } catch (e: any) {
        flash(e?.message ?? 'Save failed.');
      } finally {
        setBusy(false);
      }
    },
    [editingId, flash, load]
  );

  const deleteMachine = useCallback(
    async (m: AdminMachineRow) => {
      if (!window.confirm(`Soft-delete ${m.code} — ${m.name}?`)) return;
      setBusy(true);
      try {
        await pscApi.adminDeleteMachine(m.id, newIdempotencyKey());
        flash('Machine removed.');
        await load();
      } catch (e: any) {
        flash(e?.message ?? 'Delete failed.');
      } finally {
        setBusy(false);
      }
    },
    [flash, load]
  );

  // ---- group actions ----
  const createGroup = useCallback(async () => {
    if (gName.trim() === '') return;
    setBusy(true);
    try {
      await pscApi.adminCreateGroup(
        { name: gName.trim(), description: gDesc.trim() || null },
        newIdempotencyKey()
      );
      setGName('');
      setGDesc('');
      flash('Group created.');
      await load();
    } catch (e: any) {
      flash(e?.message ?? 'Create failed.');
    } finally {
      setBusy(false);
    }
  }, [gName, gDesc, flash, load]);

  // ---- QR printing ----
  const printStickers = useCallback(async () => {
    if (stickers.length === 0) return;
    // Render every QR up-front, then open a print window with a sticker sheet.
    const rendered = await Promise.all(
      stickers.map(async (s) => ({ s, img: await renderQrDataUrl(s.url, 240) }))
    );
    const cells = rendered
      .map(
        ({ s, img }) => `
        <div class="sticker">
          <img src="${img}" alt="${s.code}" />
          <div class="code">${s.code}</div>
          <div class="name">${s.name}</div>
          <div class="hint">Scan to open kiosk</div>
        </div>`
      )
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8" />
      <title>Machine QR stickers</title>
      <style>
        * { box-sizing: border-box; }
        body { margin: 0; font-family: system-ui, sans-serif; }
        .sheet { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; padding: 8px; }
        .sticker { border: 1px dashed #999; border-radius: 8px; padding: 10px; text-align: center; page-break-inside: avoid; }
        .sticker img { width: 100%; max-width: 200px; height: auto; }
        .code { font-weight: 700; font-size: 14px; margin-top: 4px; color: #14213D; }
        .name { font-size: 11px; color: #444; }
        .hint { font-size: 9px; color: #888; margin-top: 2px; }
        @media print { .sheet { gap: 6px; } }
      </style></head><body><div class="sheet">${cells}</div>
      <script>window.onload = function(){ window.print(); };</script>
      </body></html>`;
    const w = window.open('', '_blank');
    if (!w) {
      flash('Allow pop-ups to print stickers.');
      return;
    }
    w.document.write(html);
    w.document.close();
  }, [stickers, flash]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Admin & QR"
        subtitle="Machines · groups · kiosk stickers"
        onBack={onBack}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh"
            className="flex items-center justify-center rounded-lg text-[#1C2B4D] active:scale-95"
            style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
          >
            <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />
      <OfflineBanner />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 p-4 pb-24">
        {/* Tabs */}
        <div className="flex gap-1 rounded-xl border border-[#E4E0D6] bg-white p-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition ${
                  active ? 'bg-[#0F8B8D] text-white' : 'text-[#1C2B4D]'
                }`}
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                <Icon size={15} /> {t.label}
              </button>
            );
          })}
        </div>

        {error ? (
          <div className="rounded-xl border border-[#C4433A] bg-[#FDF2F1] p-3 text-sm text-[#C4433A]">
            {error}
          </div>
        ) : null}

        {/* ---- Machines ---- */}
        {tab === 'machines' ? (
          <section className="flex flex-col gap-2">
            {!showNew && !editingId ? (
              <button
                type="button"
                onClick={() => setShowNew(true)}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0F8B8D] bg-white px-3 py-2 text-sm font-semibold text-[#0F8B8D] active:scale-[0.99]"
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                <Plus size={16} /> New machine
              </button>
            ) : null}

            {showNew ? (
              <MachineEditor
                initial={EMPTY_FORM}
                groups={groups}
                editing={false}
                busy={busy}
                onCancel={() => setShowNew(false)}
                onSave={saveMachine}
              />
            ) : null}

            {loading && machines.length === 0 ? (
              <div className="flex flex-col gap-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded-xl bg-white" />
                ))}
              </div>
            ) : machines.length === 0 ? (
              <div className="rounded-xl border border-[#E4E0D6] bg-white p-6 text-center text-sm text-[#6B7280]">
                No machines yet. Create the first one.
              </div>
            ) : (
              machines.map((m) =>
                editingId === m.id ? (
                  <MachineEditor
                    key={m.id}
                    initial={toForm(m)}
                    groups={groups}
                    editing
                    busy={busy}
                    onCancel={() => setEditingId(null)}
                    onSave={saveMachine}
                  />
                ) : (
                  <div
                    key={m.id}
                    className="flex items-center gap-3 rounded-xl border border-[#E4E0D6] bg-white p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[#1C2B4D]">
                          {m.code}
                        </span>
                        <span className="truncate text-sm text-[#6B7280]">{m.name}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#9CA3AF]">
                        <span>{groupName(m.groupId)}</span>
                        <span>cap {m.capacityPerShift}/shift</span>
                        {m.cycleTimeSeconds != null ? <span>{m.cycleTimeSeconds}s</span> : null}
                        {m.activeCavities != null ? <span>{m.activeCavities} cav</span> : null}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNew(false);
                        setEditingId(m.id);
                      }}
                      aria-label={`Edit ${m.code}`}
                      className="flex items-center justify-center rounded-lg text-[#0F8B8D] active:scale-95"
                      style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
                    >
                      <Pencil size={17} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteMachine(m)}
                      aria-label={`Delete ${m.code}`}
                      className="flex items-center justify-center rounded-lg text-[#C4433A] active:scale-95"
                      style={{ width: TOUCH_TARGET_PX, height: TOUCH_TARGET_PX }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                )
              )
            )}
          </section>
        ) : null}

        {/* ---- Groups ---- */}
        {tab === 'groups' ? (
          <section className="flex flex-col gap-2">
            <div className="flex flex-col gap-2 rounded-xl border border-[#E4E0D6] bg-white p-3">
              <div className="text-sm font-semibold text-[#1C2B4D]">New group</div>
              <Field label="Name" value={gName} onChange={setGName} placeholder="Line A" />
              <Field
                label="Description"
                value={gDesc}
                onChange={setGDesc}
                placeholder="Optional"
              />
              <button
                type="button"
                disabled={gName.trim() === '' || busy}
                onClick={() => void createGroup()}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#0F8B8D] px-3 py-2 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-40"
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                <Plus size={16} /> {busy ? 'Creating…' : 'Create group'}
              </button>
            </div>

            {groups.length === 0 ? (
              <div className="rounded-xl border border-[#E4E0D6] bg-white p-6 text-center text-sm text-[#6B7280]">
                No groups yet.
              </div>
            ) : (
              groups.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center gap-3 rounded-xl border border-[#E4E0D6] bg-white p-3"
                >
                  <Layers size={18} className="text-[#0F8B8D]" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[#1C2B4D]">{g.name}</div>
                    {g.description ? (
                      <div className="truncate text-[11px] text-[#9CA3AF]">{g.description}</div>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </section>
        ) : null}

        {/* ---- QR Stickers ---- */}
        {tab === 'stickers' ? (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm text-[#6B7280]">
                {stickers.length} sticker{stickers.length === 1 ? '' : 's'} · scan opens the kiosk
              </div>
              <button
                type="button"
                disabled={stickers.length === 0}
                onClick={() => void printStickers()}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#14213D] px-3 py-2 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-40"
                style={{ minHeight: TOUCH_TARGET_PX }}
              >
                <Printer size={16} /> Print sheet
              </button>
            </div>

            {stickers.length === 0 ? (
              <div className="rounded-xl border border-[#E4E0D6] bg-white p-6 text-center text-sm text-[#6B7280]">
                No machines with a QR token yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {stickers.map((s) => (
                  <div
                    key={s.machineId}
                    className="flex flex-col items-center gap-1 rounded-xl border border-[#E4E0D6] bg-white p-3"
                  >
                    <QrImage text={s.url} size={140} />
                    <div className="font-mono text-xs font-semibold text-[#1C2B4D]">{s.code}</div>
                    <div className="truncate text-[11px] text-[#6B7280]">{s.name}</div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </main>

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
          <div className="rounded-full bg-[#14213D] px-4 py-2 text-sm font-medium text-white shadow-lg">
            {toast}
          </div>
        </div>
      ) : null}
    </div>
  );
};
