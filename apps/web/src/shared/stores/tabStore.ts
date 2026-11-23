// ============================================================================
// TAB STORE — URL-synced multi-tab bar (§1G Rule #18)
// SP-PLASTECH ERP — frontend/src/shared/stores/tabStore.ts
// ============================================================================
//
// The URL is the single source of truth for the active workspace tab. Each open
// tab is keyed by its full location (`pathname + search`), so switching tabs
// updates the URL, a refresh restores the active screen + filters, and copying
// the URL opens that exact state for another user.
//
// The store is a thin projection of the router location: `syncFromLocation` is
// called on every navigation and reconciles the tab list. It holds no state the
// URL does not already carry.

import { create } from 'zustand';

export interface WorkspaceTab {
  /** Stable key = `pathname + search` (the full location). */
  key: string;
  /** Human label for the tab strip (e.g. 'Sales Orders'). */
  label: string;
  /** The pathname (e.g. '/sales'). */
  pathname: string;
  /** The raw search string (e.g. '?view=soList&page=2'). */
  search: string;
}

interface TabState {
  tabs: WorkspaceTab[];
  activeKey: string | null;
  /** Reconcile the tab list with the current router location. */
  syncFromLocation: (pathname: string, search: string, label: string) => void;
  /**
   * Reconcile the tab list from an in-memory view (un-migrated screens).
   *
   * Un-migrated screens keep the address bar pinned at `/`, so there is no
   * location to project from. The tab key is derived from the view + params
   * instead, which is the same identity the legacy nav engine uses. This keeps
   * every screen (migrated or not) visible in the tab strip — the boundary the
   * router-location projection alone could not cross.
   */
  syncFromView: (view: string, params: Record<string, any>, label: string) => void;
  /** Close a tab by key. Returns the key to activate next, or null. */
  closeTab: (key: string) => string | null;
}

const MAX_TABS = 8; // §1I Rule #23 — LRU cap.

/**
 * Reconcile the tab list with a location identity. Shared by both sync paths
 * (router location for migrated screens, in-memory view for un-migrated ones).
 */
function reconcile(
  state: TabState,
  key: string,
  label: string,
  pathname: string,
  search: string,
): Pick<TabState, 'tabs' | 'activeKey'> {
  const existing = state.tabs.find((t) => t.key === key);
  if (existing) {
    // Refresh the label (view may have changed) and mark active.
    const tabs = state.tabs.map((t) => (t.key === key ? { ...t, label } : t));
    return { tabs, activeKey: key };
  }
  const tab: WorkspaceTab = { key, label, pathname, search };
  // LRU: drop the oldest non-active tab when over the cap.
  let tabs = [...state.tabs, tab];
  if (tabs.length > MAX_TABS) {
    const victim = tabs.find((t) => t.key !== key);
    if (victim) tabs = tabs.filter((t) => t.key !== victim.key);
  }
  return { tabs, activeKey: key };
}

export const useTabStore = create<TabState>((set, get) => ({
  tabs: [],
  activeKey: null,

  syncFromLocation: (pathname, search, label) => {
    const key = `${pathname}${search}`;
    set((state) => reconcile(state, key, label, pathname, search));
  },

  syncFromView: (view, params, label) => {
    // Un-migrated screens have no URL; derive a stable key from view + params.
    const search = JSON.stringify(params ?? {});
    const key = `view:${view}:${search}`;
    set((state) => reconcile(state, key, label, `view:${view}`, search));
  },

  closeTab: (key) => {
    const { tabs, activeKey } = get();
    const idx = tabs.findIndex((t) => t.key === key);
    if (idx === -1) return activeKey;
    const next = tabs.filter((t) => t.key !== key);
    let nextActive = activeKey;
    if (activeKey === key) {
      const neighbour = next[idx] ?? next[idx - 1] ?? null;
      nextActive = neighbour ? neighbour.key : null;
    }
    set({ tabs: next, activeKey: nextActive });
    return nextActive;
  },
}));
