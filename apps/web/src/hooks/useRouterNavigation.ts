// ============================================================================
// ROUTER NAVIGATION HOOK (Router-location source of truth)
// SP-PLASTECH ERP — frontend/src/hooks/useRouterNavigation.ts
// ============================================================================
//
// Row 11 completion — the TanStack Router location is now the SINGLE source of
// truth for the active view. This hook is a drop-in replacement for the legacy
// in-memory `useAppNavigation`: it returns the EXACT same shape, so `AppLayout`
// and the app shell need no changes, but it derives `currentView` / `viewParams`
// from the router location and navigates via `router.navigate`.
//
// Why: previously the app booted at `/` and drove navigation from an in-memory
// stack (`useAppNavigation`), with the router mounted alongside it only for
// migrated deep links. That dual spine meant the URL never reflected the active
// screen and the tab store had to be fed from two places. Now every screen is a
// real route, so the URL is the one identity — refresh, deep link, back/forward
// and the tab bar all project from the same location.

import { useCallback, useEffect, useMemo } from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { NavHistoryEntry } from '../types';
import { getScreenTitle } from '../data/screenTitles';
import { resolveViewFromLocation, VIEW_TO_PATH_MAP } from '../routes/viewMapping';
import { useTabStore } from '../shared/stores/tabStore';

/**
 * Resolve the owning route path for a target view.
 *
 * The router owns ONE parameterised route per domain (e.g. `/sales`), and the
 * `view` search param selects the sub-screen. `VIEW_TO_PATH_MAP` covers the
 * canonical views; for any other view we fall back to a prefix-based module
 * resolution so a cross-module jump still lands on the right route.
 */
const PREFIX_TO_PATH: Array<[string, string]> = [
  ['item', '/masterdata'],
  ['machine', '/masterdata'],
  ['bom', '/engineering'],
  ['recipe', '/engineering'],
  ['ecr', '/engineering'],
  ['eco', '/engineering'],
  ['routing', '/engineering'],
  ['whereUsed', '/engineering'],
  ['engineering', '/engineering'],
  ['so', '/sales'],
  ['sales', '/sales'],
  ['customer', '/sales'],
  ['quote', '/sales'],
  ['delivery', '/sales'],
  ['dispatch', '/sales'],
  ['challan', '/sales'],
  ['gatePass', '/sales'],
  ['ewb', '/sales'],
  ['eInvoice', '/sales'],
  ['compliance', '/sales'],
  ['contract', '/sales'],
  ['purchase', '/procurement'],
  ['supplier', '/procurement'],
  ['vendor', '/procurement'],
  ['rfq', '/procurement'],
  ['quotation', '/procurement'],
  ['grn', '/procurement'],
  ['approval', '/procurement'],
  ['mrp', '/procurement'],
  ['stock', '/warehouse'],
  ['warehouse', '/warehouse'],
  ['putaway', '/warehouse'],
  ['pick', '/warehouse'],
  ['cycleCount', '/warehouse'],
  ['quarantine', '/warehouse'],
  ['regrind', '/warehouse'],
  ['subcontract', '/warehouse'],
  ['barcode', '/warehouse'],
  ['label', '/warehouse'],
  ['finance', '/finance'],
  ['coa', '/finance'],
  ['je', '/finance'],
  ['payment', '/finance'],
  ['ar', '/finance'],
  ['invoice', '/finance'],
  ['cost', '/finance'],
  ['variance', '/finance'],
  ['period', '/finance'],
  ['fixedAsset', '/finance'],
  ['mfg', '/manufacturing'],
  ['machineSchedule', '/manufacturing'],
  ['planningBoard', '/manufacturing'],
  ['jit', '/manufacturing'],
  ['wo', '/manufacturing'],
  ['workOrder', '/manufacturing'],
  ['prod', '/manufacturing'],
  ['materialIssuing', '/manufacturing'],
  ['shopFloor', '/manufacturing'],
  ['kiosk', '/manufacturing'],
  ['telemetry', '/manufacturing'],
  ['scrap', '/manufacturing'],
  ['downtime', '/manufacturing'],
  ['ebr', '/manufacturing'],
  ['genealogy', '/manufacturing'],
  ['mold', '/manufacturing'],
  ['changeover', '/manufacturing'],
  ['oee', '/manufacturing'],
  ['qualityGate', '/manufacturing'],
  ['spc', '/manufacturing'],
  ['reportsHub', '/manufacturing'],
  ['operatorHistory', '/manufacturing'],
  ['wip', '/manufacturing'],
  ['quality', '/quality'],
  ['inspection', '/quality'],
  ['ncr', '/quality'],
  ['capa', '/quality'],
  ['calibration', '/quality'],
  ['docControl', '/quality'],
  ['mep', '/mep'],
  ['hr', '/hr'],
  ['scm', '/scm'],
  ['crm', '/crm'],
  ['lead', '/crm'],
  ['opportunit', '/crm'],
  ['account', '/crm'],
  ['contact', '/crm'],
  ['sample', '/crm'],
  ['claim', '/crm'],
  ['admin', '/admin'],
  ['analytics', '/analytics'],
  ['documentHub', '/analytics'],
  ['financeReports', '/analytics'],
  ['salesReports', '/analytics'],
  ['purchaseReports', '/analytics'],
  ['productionReports', '/analytics'],
  ['maintenanceReports', '/analytics'],
  ['customDoc', '/analytics'],
];

function resolvePathForView(view: string): string {
  if (VIEW_TO_PATH_MAP[view]) return VIEW_TO_PATH_MAP[view];
  for (const [prefix, path] of PREFIX_TO_PATH) {
    if (view.startsWith(prefix)) return path;
  }
  // Home / profile / architecture guide and any unknown view live at the root.
  return '/';
}

export interface RouterNavigation {
  currentView: string;
  viewParams: Record<string, any>;
  navHistory: NavHistoryEntry[];
  historyIndex: number;
  canGoBack: boolean;
  canGoForward: boolean;
  handleNavigate: (view: string, param?: any, isNavTraversing?: boolean) => void;
  handleGoBack: () => void;
  handleGoForward: () => void;
  handleJumpToHistoryIndex: (idx: number) => void;
}

export function useRouterNavigation(): RouterNavigation {
  const location = useLocation();
  const navigate = useNavigate();

  // Derive the active view + params from the router location — the single
  // source of truth. `resolveViewFromLocation` reads `?view=` first, then the
  // canonical path map, so both `/sales?view=soList` and `/sales` resolve.
  const currentView = useMemo(
    () => resolveViewFromLocation(location.pathname, location.searchStr),
    [location.pathname, location.searchStr],
  );

  const viewParams = useMemo<Record<string, any>>(() => {
    const params: Record<string, any> = {};
    const search = new URLSearchParams(location.searchStr);
    for (const [k, v] of search.entries()) {
      if (k !== 'view') params[k] = v;
    }
    return params;
  }, [location.searchStr]);

  // §1G Rule #18 — the tab bar projects from the router location alone.
  const syncFromLocation = useTabStore((s) => s.syncFromLocation);
  const label = useMemo(() => getScreenTitle(currentView, viewParams), [currentView, viewParams]);
  useEffect(() => {
    syncFromLocation(location.pathname, location.searchStr, label);
  }, [location.pathname, location.searchStr, label, syncFromLocation]);

  const handleNavigate = useCallback(
    (view: string, param?: any, _isNavTraversing?: boolean) => {
      const p = typeof param === 'string' ? { code: param, id: param } : param || {};
      const to = resolvePathForView(view);
      void navigate({
        to,
        search: { view, code: p.code, id: p.id } as any,
      } as any);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate],
  );

  // The router owns the browser history stack, so back/forward delegate to it.
  const handleGoBack = useCallback(() => {
    if (typeof window !== 'undefined') window.history.back();
  }, []);

  const handleGoForward = useCallback(() => {
    if (typeof window !== 'undefined') window.history.forward();
  }, []);

  const handleJumpToHistoryIndex = useCallback(
    (_idx: number) => {
      // The router's history is opaque; a jump is a no-op here. Kept for API
      // parity with the legacy hook so AppLayout needs no changes.
    },
    [],
  );

  return {
    currentView,
    viewParams,
    navHistory: [],
    historyIndex: 0,
    canGoBack: false,
    canGoForward: false,
    handleNavigate,
    handleGoBack,
    handleGoForward,
    handleJumpToHistoryIndex,
  };
}
