// ============================================================================
// ROUTER-NATIVE ROUTE PRELOAD (Row 11 completion)
// SP-PLASTECH ERP — frontend/src/routes/preloadRoute.ts
// ============================================================================
//
// GOLDEN RULE #2 — PRE-FETCH ON HOVER (chunk warming).
//
// Before Row 11 completion, hover-warming of a module's JS chunk went through
// the legacy `moduleChunks.ts` registry (a hand-maintained view -> import()
// map that had to stay in sync with `ViewRouter`'s `React.lazy` call sites).
//
// Now that the router owns code-splitting (each domain route is a `React.lazy`
// in `router.tsx`), the router itself is the single source of truth for the
// chunk. `router.preloadRoute` warms the EXACT lazy chunk the route will render
// — no duplicate registry, no drift.
//
// This helper maps a `currentView` to its route path (via the canonical
// `VIEW_TO_PATH_MAP` + a prefix fallback) and asks the router to preload it.
// It is idempotent and never throws (a hover must never surface an error).
// ============================================================================

import { VIEW_TO_PATH_MAP } from './viewMapping';

// View-prefix -> route path. Mirrors the domain membership checks in
// `router.tsx` so a view like `bomList` (no exact entry) still resolves to the
// `/masterdata` route whose lazy chunk renders it.
const PREFIX_TO_PATH: Array<[string, string]> = [
  ['item', '/masterdata'],
  ['machine', '/masterdata'],
  ['bom', '/masterdata'],
  ['recipe', '/masterdata'],
  ['ecr', '/masterdata'],
  ['eco', '/masterdata'],
  ['so', '/sales'],
  ['sales', '/sales'],
  ['quotation', '/sales'],
  ['customer', '/sales'],
  ['dispatch', '/sales'],
  ['delivery', '/sales'],
  ['gatePass', '/sales'],
  ['ewb', '/sales'],
  ['eInvoice', '/sales'],
  ['purchase', '/procurement'],
  ['supplier', '/procurement'],
  ['rfq', '/procurement'],
  ['grn', '/procurement'],
  ['vendor', '/procurement'],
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
  ['wo', '/manufacturing'],
  ['workOrder', '/manufacturing'],
  ['prod', '/manufacturing'],
  ['material', '/manufacturing'],
  ['shopFloor', '/manufacturing'],
  ['telemetry', '/manufacturing'],
  ['scrap', '/manufacturing'],
  ['downtime', '/manufacturing'],
  ['ebr', '/manufacturing'],
  ['genealogy', '/manufacturing'],
  ['mold', '/manufacturing'],
  ['changeover', '/manufacturing'],
  ['oee', '/manufacturing'],
  ['quality', '/quality'],
  ['inspection', '/quality'],
  ['ncr', '/quality'],
  ['capa', '/quality'],
  ['spc', '/quality'],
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
  ['engineering', '/engineering'],
];

/** Resolves the route path that renders a given view. */
export function resolveRoutePathForView(view: string): string {
  if (VIEW_TO_PATH_MAP[view]) return VIEW_TO_PATH_MAP[view];
  for (const [prefix, path] of PREFIX_TO_PATH) {
    if (view.startsWith(prefix)) return path;
  }
  return '/';
}

/**
 * CIRC-002: dependency inversion. This module must NOT import `router.tsx`
 * (that created the cycle App -> AppLayout -> core -> Sidebar -> preloadRoute
 * -> router -> App). Instead the router REGISTERS its own preloader here at
 * module scope, so the dependency points router -> preloadRoute, never back.
 */
type RoutePreloader = (to: string) => void;
let registeredPreloader: RoutePreloader | null = null;

/** Called once by `router.tsx` to wire `router.preloadRoute` into hover-warming. */
export function registerRoutePreloader(fn: RoutePreloader): void {
  registeredPreloader = fn;
}

/**
 * Warms the router's lazy chunk for the route that renders `view`.
 * Idempotent (the router dedupes in-flight preloads) and never throws.
 * A no-op until `router.tsx` has registered its preloader.
 */
export function preloadRouteForView(view: string | null | undefined): void {
  if (!view || !registeredPreloader) return;
  try {
    registeredPreloader(resolveRoutePathForView(view));
  } catch {
    /* hover preload must never surface an error */
  }
}

export default preloadRouteForView;
