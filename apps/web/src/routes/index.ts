// ============================================================================
// ROUTES BARREL
// SP-PLASTECH ERP — frontend/src/routes/index.ts
// ============================================================================
//
// Row 11 completion: the legacy `ViewRouter` re-export was removed. The router
// (`router.tsx`) is now the single navigation spine; each domain route mounts
// its own `*RouteContent` directly.
// ============================================================================

export { router } from './router';
export { resolveViewFromLocation, VIEW_TO_PATH_MAP } from './viewMapping';
export { preloadRouteForView, resolveRoutePathForView } from './preloadRoute';
