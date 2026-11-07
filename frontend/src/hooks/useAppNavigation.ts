// ============================================================================
// APP NAVIGATION HOOK (In-memory view state, History Stack, PopState)
// SP-PLASTECH ERP — frontend/src/hooks/useAppNavigation.ts
// ============================================================================

import { useState, useEffect, useCallback, useRef } from 'react';
import { NavHistoryEntry } from '../types';
import { getScreenTitle } from '../data/screenTitles';
import { resolveViewFromLocation } from '../routes/viewMapping';

const VIEW_STORAGE_KEY = 'sp_active_view';
const PARAMS_STORAGE_KEY = 'sp_active_params';

/**
 * Resolve the initial view + params from a SINGLE source of truth.
 *
 * The address bar is intentionally kept clean at `/` (no `/masterdata/items`
 * style paths). Navigation state therefore lives in sessionStorage, with a
 * one-time URL fallback for deep links. Previously the initial state was
 * resolved from three competing sources (URL → history.state → sessionStorage)
 * and the history stack was seeded from a *different* source again, so a
 * refresh could paint two different screens at once (boot race). Deriving
 * everything from one resolved value eliminates that divergence.
 */
function resolveInitialRoute(): { view: string; params: Record<string, any> } {
  if (typeof window === 'undefined') return { view: 'home', params: {} };

  // 1. Deep-link support: an explicit ?view= or a known path wins once.
  const fromUrl = resolveViewFromLocation(window.location.pathname, window.location.search);
  if (fromUrl && fromUrl !== 'home') {
    const urlParams = new URLSearchParams(window.location.search);
    const params: Record<string, string> = {};
    for (const [k, v] of urlParams.entries()) {
      if (k !== 'view') params[k] = v;
    }
    return { view: fromUrl, params };
  }

  // 2. Otherwise restore the last view from sessionStorage (single source).
  try {
    const storedView = window.sessionStorage.getItem(VIEW_STORAGE_KEY);
    if (storedView && storedView.trim()) {
      let params: Record<string, any> = {};
      const storedParams = window.sessionStorage.getItem(PARAMS_STORAGE_KEY);
      if (storedParams) {
        try {
          params = JSON.parse(storedParams);
        } catch {
          params = {};
        }
      }
      return { view: storedView.trim(), params };
    }
  } catch {}

  return { view: 'home', params: {} };
}

export function useAppNavigation() {
  // Resolve once at mount; both currentView and navHistory derive from it.
  const initialRoute = useRef(resolveInitialRoute()).current;

  const [currentView, setCurrentView] = useState<string>(initialRoute.view);
  const [viewParams, setViewParams] = useState<any>(initialRoute.params);

  // Keep the address bar clean at `/` — never expose internal view paths.
  const syncUrl = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== '/' || window.location.search) {
      window.history.replaceState(null, '', '/');
    }
  }, []);

  // Browser History Navigation Synchronization (back/forward button).
  // We keep our own in-memory stack, so popstate only needs to re-clean the URL.
  // `useAppNavigate` dispatches a synthetic popstate carrying { view, params };
  // honour it so programmatic navigation stays in sync.
  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      const state = e.state as { view?: string; params?: Record<string, any> } | null;
      if (state?.view) {
        setCurrentView(state.view);
        setViewParams(state.params || {});
        try {
          window.sessionStorage.setItem(VIEW_STORAGE_KEY, state.view);
          window.sessionStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(state.params || {}));
        } catch {}
      }
      syncUrl();
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [syncUrl]);

  // Initial URL cleanup + persist the resolved view as the single source.
  useEffect(() => {
    syncUrl();
    try {
      window.sessionStorage.setItem(VIEW_STORAGE_KEY, initialRoute.view);
      window.sessionStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(initialRoute.params));
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Navigation History Stack
  const [navHistory, setNavHistory] = useState<NavHistoryEntry[]>(() => [
    {
      view: initialRoute.view,
      params: initialRoute.params,
      title: getScreenTitle(initialRoute.view, initialRoute.params),
      timestamp: Date.now(),
    },
  ]);

  const [historyIndex, setHistoryIndex] = useState<number>(0);

  const handleNavigate = useCallback((view: string, param?: any, isNavTraversing?: boolean) => {
    let p = param || {};
    if (typeof param === 'string') {
      p = { code: param, id: param };
    }
    setCurrentView(view);
    setViewParams(p);

    try {
      window.sessionStorage.setItem(VIEW_STORAGE_KEY, view);
      window.sessionStorage.setItem(PARAMS_STORAGE_KEY, JSON.stringify(p));
    } catch {}

    // Keep the address bar at root; navigation state is in-memory + sessionStorage.
    syncUrl();

    if (!isNavTraversing) {
      const title = getScreenTitle(view, p);
      const newEntry: NavHistoryEntry = {
        view,
        params: p,
        title,
        timestamp: Date.now(),
      };
      setNavHistory((prev) => [...prev.slice(0, historyIndex + 1), newEntry].slice(-25));
      setHistoryIndex((prev) => Math.min(prev + 1, 24));
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [historyIndex, syncUrl]);

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < navHistory.length - 1;

  const handleGoBack = useCallback(() => {
    if (!canGoBack) return;
    const prevIdx = historyIndex - 1;
    const target = navHistory[prevIdx];
    if (target) {
      setHistoryIndex(prevIdx);
      handleNavigate(target.view, target.params, true);
    }
  }, [canGoBack, historyIndex, navHistory, handleNavigate]);

  const handleGoForward = useCallback(() => {
    if (!canGoForward) return;
    const nextIdx = historyIndex + 1;
    const target = navHistory[nextIdx];
    if (target) {
      setHistoryIndex(nextIdx);
      handleNavigate(target.view, target.params, true);
    }
  }, [canGoForward, historyIndex, navHistory, handleNavigate]);

  const handleJumpToHistoryIndex = useCallback((idx: number) => {
    if (idx >= 0 && idx < navHistory.length) {
      const target = navHistory[idx];
      if (target) {
        setHistoryIndex(idx);
        handleNavigate(target.view, target.params, true);
      }
    }
  }, [navHistory, handleNavigate]);

  return {
    currentView,
    viewParams,
    navHistory,
    historyIndex,
    canGoBack,
    canGoForward,
    handleNavigate,
    handleGoBack,
    handleGoForward,
    handleJumpToHistoryIndex,
  };
}
