// ============================================================================
// §1I Rule #22 (P1) — Form draft persistence
// ============================================================================
// Persists unsaved ERP form inputs across Wi-Fi drops or accidental refreshes.
// Backed by `localStorage` (synchronous, survives reload, no extra dependency).
//
// Namespacing (Rule #18): the storage key is prefixed with the active workspace
// tab id when one is present, so two tabs editing the same form do not clobber
// each other's drafts. Falls back to a route-scoped key when no tab id exists.
//
// Lifecycle:
//   * On mount, the hook restores any saved draft and calls `onRestore` with it.
//   * On every `values` change (debounced), the draft is written to storage.
//   * `clearDraft()` removes the draft — call it in the mutation's `onSuccess`
//     so a saved record does not leave a stale draft behind.

import { useCallback, useEffect, useRef, useState } from 'react';

const DRAFT_PREFIX = 'sp_form_draft:';
const WRITE_DEBOUNCE_MS = 400;

/** Resolve the active tab id (Rule #18 multi-tab store) if one is present. */
function activeTabId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    return sessionStorage.getItem('sp_active_tab') || 'default';
  } catch {
    return 'default';
  }
}

function storageKey(formKey: string): string {
  return `${DRAFT_PREFIX}${activeTabId()}:${formKey}`;
}

export interface UseFormDraftPersistenceOptions<T> {
  /** Restore a previously saved draft (called once on mount when one exists). */
  onRestore?: (draft: T) => void;
  /** Disable persistence entirely (e.g. read-only forms). */
  enabled?: boolean;
}

export interface UseFormDraftPersistenceResult {
  /** Remove the persisted draft. Call on successful mutation. */
  clearDraft: () => void;
  /** True when a draft was restored on mount. */
  restored: boolean;
}

export function useFormDraftPersistence<T>(
  formKey: string,
  values: T,
  options: UseFormDraftPersistenceOptions<T> = {},
): UseFormDraftPersistenceResult {
  const { onRestore, enabled = true } = options;
  const [restored, setRestored] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Keep the latest onRestore without re-running the restore effect.
  const onRestoreRef = useRef(onRestore);
  onRestoreRef.current = onRestore;

  // Restore once on mount.
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(storageKey(formKey));
      if (raw) {
        const draft = JSON.parse(raw) as T;
        onRestoreRef.current?.(draft);
        setRestored(true);
      }
    } catch {
      /* corrupt draft — ignore and start fresh */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, enabled]);

  // Persist on change (debounced).
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      try {
        localStorage.setItem(storageKey(formKey), JSON.stringify(values));
      } catch {
        /* quota exceeded / private mode — ignore */
      }
    }, WRITE_DEBOUNCE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [formKey, values, enabled]);

  const clearDraft = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem(storageKey(formKey));
    } catch {
      /* ignore */
    }
    setRestored(false);
  }, [formKey]);

  return { clearDraft, restored };
}

export default useFormDraftPersistence;
