// ============================================================================
// BulkGrid — Screen 9 (Bulk Grid). The planner's power tool.
// apps/web/src/modules/production-scheduling/screens/BulkGrid.tsx
//
// Where the mobile screens are for the floor and the Control Tower is for the
// eye, this is for the keyboard: a dense, editable, virtualized table of every
// machine's plan for a shift. A planner can retype planned quantities across
// dozens of rows in seconds, then commit them in one bulk action.
//
// Why virtualized (§5 mandate): "Virtualize ALL long lists
// (@tanstack/react-virtual) — 200 machines must never mean 200 DOM nodes."
// Only the ~20 visible rows exist in the DOM at any time.
//
// Keyboard model (planner muscle-memory):
//   ↑ / ↓        move the active row
//   Enter        edit the active row's planned qty
//   Esc          cancel the edit
//   Tab          commit the edit and move down
//   Space        toggle the row's selection (for bulk actions)
//   Ctrl/⌘ + A   select all visible rows
//
// Data: GET /analytics/planned-vs-actual (Tier 3) — the same projection the
// analytics screen reads, so the grid and the report can never disagree.
// Commit: POST /planning/generate (Tier 2, idempotent) — the grid is a fast
// front-end for the same convergence engine the Planning screen uses.
// ============================================================================
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Layers,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';
import {
  pscApi,
  newIdempotencyKey,
  type PlannedVsActualRow,
} from '../api/pscApi';
import { TopBar, OfflineBanner } from '../components/ui/AppShell';
import { TOUCH_TARGET_PX, formatQty, pct } from '../model/tokens';
import { currentShift, todayIso } from './ProductionInputKiosk';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export interface BulkGridProps {
  /** Open a machine's detail (Screen 3). */
  onOpenMachine?: (code: string) => void;
}

const SHIFTS = ['A', 'B', 'C'];

/** A row plus the planner's in-flight edit state. */
interface GridRow extends PlannedVsActualRow {
  /** The value the planner has typed but not yet committed. */
  draft: string;
  /** True when `draft` differs from the server value. */
  dirty: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function toGridRow(r: PlannedVsActualRow): GridRow {
  return { ...r, draft: String(r.plannedQty ?? ''), dirty: false };
}

/** Parse a typed quantity; returns null when it is not a valid non-negative number. */
function parseQty(raw: string): number | null {
  const t = raw.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------
export const BulkGrid: React.FC<BulkGridProps> = ({ onOpenMachine }) => {
  const [date, setDate] = useState<string>(todayIso());
  const [shift, setShift] = useState<string>(currentShift());
  const [rows, setRows] = useState<GridRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Keyboard / selection state.
  const [activeIdx, setActiveIdx] = useState(0);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // -------------------------------------------------------------------------
  // Load
  // -------------------------------------------------------------------------
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pscApi.analyticsPlannedVsActual(date, shift);
      setRows((res.rows ?? []).map(toGridRow));
      setSelected(new Set());
      setActiveIdx(0);
      setEditingIdx(null);
    } catch (e: any) {
      setError(e?.message ?? 'Failed to load the grid');
    } finally {
      setLoading(false);
    }
  }, [date, shift]);

  useEffect(() => {
    void load();
  }, [load]);

  // -------------------------------------------------------------------------
  // Virtualizer — only the visible window is in the DOM.
  // -------------------------------------------------------------------------
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 44,
    overscan: 8,
  });

  // -------------------------------------------------------------------------
  // Derived
  // -------------------------------------------------------------------------
  const dirtyCount = useMemo(() => rows.filter((r) => r.dirty).length, [rows]);
  const selectedCount = selected.size;
  const allVisibleSelected = useMemo(
    () => rows.length > 0 && rows.every((r) => selected.has(r.machineId)),
    [rows, selected]
  );

  const flash = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  // -------------------------------------------------------------------------
  // Edit operations
  // -------------------------------------------------------------------------
  const setDraft = useCallback((idx: number, value: string) => {
    setRows((prev) => {
      const next = prev.slice();
      const row = next[idx];
      if (!row) return prev;
      next[idx] = { ...row, draft: value, dirty: value.trim() !== String(row.plannedQty ?? '') };
      return next;
    });
  }, []);

  const commitEdit = useCallback(() => {
    setEditingIdx(null);
  }, []);

  const cancelEdit = useCallback(() => {
    setRows((prev) => {
      const next = prev.slice();
      const row = next[editingIdx ?? -1];
      if (row) next[editingIdx as number] = { ...row, draft: String(row.plannedQty ?? ''), dirty: false };
      return next;
    });
    setEditingIdx(null);
  }, [editingIdx]);

  const toggleSelect = useCallback((machineId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(machineId)) next.delete(machineId);
      else next.add(machineId);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelected((prev) => {
      if (rows.length > 0 && rows.every((r) => prev.has(r.machineId))) return new Set();
      return new Set(rows.map((r) => r.machineId));
    });
  }, [rows]);

  // -------------------------------------------------------------------------
  // Keyboard navigation
  // -------------------------------------------------------------------------
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (editingIdx !== null) {
        if (e.key === 'Escape') {
          e.preventDefault();
          cancelEdit();
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          commitEdit();
          setActiveIdx((i) => Math.min(i + 1, rows.length - 1));
        }
        return;
      }

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          setActiveIdx((i) => Math.min(i + 1, rows.length - 1));
          break;
        case 'ArrowUp':
          e.preventDefault();
          setActiveIdx((i) => Math.max(i - 1, 0));
          break;
        case 'Enter':
          e.preventDefault();
          if (rows[activeIdx]) setEditingIdx(activeIdx);
          break;
        case ' ':
          e.preventDefault();
          if (rows[activeIdx]) toggleSelect(rows[activeIdx].machineId);
          break;
        case 'a':
        case 'A':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            toggleSelectAll();
          }
          break;
        default:
          break;
      }
    },
    [editingIdx, activeIdx, rows, cancelEdit, commitEdit, toggleSelect, toggleSelectAll]
  );

  // Keep the active row scrolled into view.
  useEffect(() => {
    if (rows.length > 0) virtualizer.scrollToIndex(activeIdx, { align: 'auto' });
  }, [activeIdx, rows.length, virtualizer]);

  // Focus the input as soon as a row enters edit mode.
  useEffect(() => {
    if (editingIdx !== null) inputRef.current?.focus();
  }, [editingIdx]);

  // -------------------------------------------------------------------------
  // Bulk actions
  // -------------------------------------------------------------------------
  /** Apply a value to every selected row (or every row when none selected). */
  const applyToSelection = useCallback(
    (value: string) => {
      setRows((prev) =>
        prev.map((r) => {
          const inScope = selectedCount === 0 || selected.has(r.machineId);
          if (!inScope) return r;
          return { ...r, draft: value, dirty: value.trim() !== String(r.plannedQty ?? '') };
        })
      );
    },
    [selected, selectedCount]
  );

  /** Commit the edited plan through the convergence engine (Tier 2, idempotent). */
  const commit = useCallback(async () => {
    const changed = rows.filter((r) => r.dirty);
    if (changed.length === 0) {
      flash('Nothing to save.');
      return;
    }
    // Validate every dirty row before we send anything.
    for (const r of changed) {
      if (parseQty(r.draft) === null) {
        setError(`"${r.draft}" is not a valid quantity for ${r.code}.`);
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      const res = await pscApi.planningBulkUpdate(
        {
          date,
          shift,
          rows: changed.map((r) => ({
            machineId: r.machineId,
            plannedQty: parseQty(r.draft) as number,
          })),
        },
        newIdempotencyKey()
      );
      flash(
        `Saved ${res.updated + res.inserted} row${res.updated + res.inserted === 1 ? '' : 's'}.`
      );
      await load();
    } catch (e: any) {
      setError(e?.message ?? 'Failed to save the plan');
    } finally {
      setSaving(false);
    }
  }, [rows, date, shift, flash, load]);

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="flex min-h-screen flex-col bg-[#F6F4EF]">
      <TopBar
        title="Bulk Grid"
        subtitle={`${date} · Shift ${shift} · ${rows.length} machines`}
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E0D6] bg-white text-[#1C2B4D] active:scale-95 transition"
              aria-label="Refresh"
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={() => void commit()}
              disabled={saving || dirtyCount === 0}
              className="flex h-9 items-center gap-1.5 rounded-full bg-[#0F8B8D] px-3 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-40"
            >
              <Save size={14} /> Save{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
            </button>
          </div>
        }
      />

      <OfflineBanner />

      {/* Toolbar — date / shift / bulk actions */}
      <div className="sticky top-0 z-30 border-b border-[#E4E0D6] bg-[#F6F4EF]/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3">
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

          <div className="mx-1 h-6 w-px bg-[#E4E0D6]" />

          {/* Bulk actions */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#6B7280]">
              {selectedCount > 0 ? `${selectedCount} selected` : 'Bulk'}
            </span>
            <button
              type="button"
              onClick={() => applyToSelection('0')}
              className="rounded-lg border border-[#E4E0D6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C2B4D] active:scale-95 transition"
            >
              Zero
            </button>
            <button
              type="button"
              onClick={() => {
                const v = window.prompt('Set planned qty for the selection:');
                if (v !== null) applyToSelection(v);
              }}
              className="rounded-lg border border-[#E4E0D6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C2B4D] active:scale-95 transition"
            >
              Set…
            </button>
            <button
              type="button"
              onClick={toggleSelectAll}
              className="rounded-lg border border-[#E4E0D6] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F8B8D] active:scale-95 transition"
            >
              {allVisibleSelected ? 'Clear' : 'Select all'}
            </button>
          </div>

          <div className="ml-auto flex items-center gap-2 text-xs text-[#6B7280]">
            <Layers size={14} />
            <span>
              ↑↓ move · Enter edit · Space select · ⌘/Ctrl+A all
            </span>
          </div>
        </div>
      </div>

      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 p-4">
        {error ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#EBD49A] bg-[#FBF0D6]/50 p-3 text-sm text-[#8A5A00]">
            <AlertTriangle size={16} /> {error}
          </div>
        ) : null}

        {/* Header row */}
        <div className="grid grid-cols-[40px_1fr_120px_120px_120px_90px] items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="flex h-5 w-5 items-center justify-center rounded border border-[#DAD6CC] bg-white"
            aria-label="Select all"
          >
            {allVisibleSelected ? <Check size={12} className="text-[#0F8B8D]" /> : null}
          </button>
          <span>Machine</span>
          <span className="text-right">Planned</span>
          <span className="text-right">Produced</span>
          <span className="text-right">Rejected</span>
          <span className="text-right">%</span>
        </div>

        {/* Virtualized body */}
        {loading && rows.length === 0 ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded-xl bg-[#F1EFE9]" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#E4E0D6] bg-white p-4 text-sm text-[#1F8A5F]">
            <CheckCircle2 size={16} /> No machines scheduled for this shift.
          </div>
        ) : (
          <div
            ref={scrollRef}
            tabIndex={0}
            onKeyDown={onKeyDown}
            className="relative max-h-[calc(100vh-260px)] overflow-auto rounded-xl border border-[#E4E0D6] bg-white outline-none focus:ring-2 focus:ring-[#0F8B8D]/30"
          >
            <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((vi) => {
                const row = rows[vi.index];
                if (!row) return null;
                const isActive = vi.index === activeIdx;
                const isEditing = vi.index === editingIdx;
                const isSelected = selected.has(row.machineId);
                const p = pct(row.producedQty, row.plannedQty);
                return (
                  <div
                    key={row.machineId}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: vi.size,
                      transform: `translateY(${vi.start}px)`,
                    }}
                    className={`grid grid-cols-[40px_1fr_120px_120px_120px_90px] items-center gap-2 border-b border-[#F1EFE9] px-3 text-sm ${
                      isActive ? 'bg-[#DCF0EF]/60' : isSelected ? 'bg-[#F6F4EF]' : 'bg-white'
                    }`}
                    onClick={() => setActiveIdx(vi.index)}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(row.machineId);
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded border border-[#DAD6CC] bg-white"
                      aria-label={`Select ${row.code}`}
                    >
                      {isSelected ? <Check size={12} className="text-[#0F8B8D]" /> : null}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenMachine?.(row.code);
                      }}
                      className="flex min-w-0 flex-col items-start text-left"
                    >
                      <span className="truncate font-semibold text-[#1C2B4D]">{row.code}</span>
                      <span className="truncate text-[11px] text-[#6B7280]">{row.name}</span>
                    </button>

                    {/* Planned — editable */}
                    <div className="flex justify-end">
                      {isEditing ? (
                        <input
                          ref={inputRef}
                          type="number"
                          min={0}
                          value={row.draft}
                          onChange={(e) => setDraft(vi.index, e.target.value)}
                          onBlur={commitEdit}
                          className="w-[100px] rounded-lg border border-[#0F8B8D] bg-white px-2 py-1 text-right text-sm text-[#1C2B4D] outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveIdx(vi.index);
                            setEditingIdx(vi.index);
                          }}
                          className={`w-[100px] rounded-lg px-2 py-1 text-right tabular-nums transition ${
                            row.dirty
                              ? 'bg-[#FBF0D6] font-semibold text-[#8A5A00]'
                              : 'text-[#1C2B4D] hover:bg-[#F6F4EF]'
                          }`}
                        >
                          {row.draft || '—'}
                        </button>
                      )}
                    </div>

                    <span className="text-right tabular-nums text-[#1C2B4D]">
                      {formatQty(row.producedQty)}
                    </span>
                    <span className="text-right tabular-nums text-[#6B7280]">
                      {formatQty(row.rejectedQty)}
                    </span>
                    <span
                      className={`text-right tabular-nums font-semibold ${
                        p >= 100 ? 'text-[#1F8A5F]' : p >= 60 ? 'text-[#B9790A]' : 'text-[#C4433A]'
                      }`}
                    >
                      {p}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer summary */}
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
          <span>{rows.length} machines</span>
          <span>·</span>
          <span>{dirtyCount} unsaved</span>
          <span>·</span>
          <span>{selectedCount} selected</span>
          {dirtyCount > 0 ? (
            <button
              type="button"
              onClick={() => void commit()}
              disabled={saving}
              className="ml-auto flex items-center gap-1.5 rounded-lg bg-[#0F8B8D] px-3 py-1.5 text-xs font-semibold text-white active:scale-95 transition disabled:opacity-40"
            >
              <Save size={14} /> {saving ? 'Saving…' : 'Save changes'}
            </button>
          ) : null}
        </div>
      </main>

      {toast ? (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#14213D] px-4 py-2 text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      ) : null}
    </div>
  );
};

export default BulkGrid;
