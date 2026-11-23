// ============================================================================
// Shared route-shape type (Phase 11 — react-router-dom retired)
// ============================================================================
//
// `react-router-dom` was removed in Phase 11 (§1K Rule #31). The per-module
// `modules/*/routes.tsx` files still export `xxxRoutes` arrays for type/back-compat,
// but those arrays are re-exported by each module's `index.ts` and never mounted
// into any router. This is the single shared shape they annotate against, so the
// 16 files cannot drift apart.
//
// If a module is ever actually mounted into TanStack Router, widen this type to
// the router's own `RouteObject` (or migrate the array to `createRoute` calls)
// rather than re-declaring a local interface.

import type React from 'react';

export interface RouteObject {
  path?: string;
  element?: React.ReactNode;
  children?: RouteObject[];
}
