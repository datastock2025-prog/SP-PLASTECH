// ============================================================================
// TANSTACK ROUTER â€” ROOT ROUTE TREE + ROUTER INSTANCE
// SP-PLASTECH ERP â€” frontend/src/routes/router.tsx
// ============================================================================
//
// MODULE-WISE ROLLOUT (strangler pattern)
// ---------------------------------------
// The app currently navigates via in-memory state (`useAppNavigation`) with a
// clean URL at `/`. That facade is preserved so all 300+ `onNavigate` call
// sites keep working untouched. Underneath, we introduce a real TanStack Router
// instance and migrate ONE module at a time.
//
// Module 1 = Master Data (itemList / itemDetail / bomList / bomDetail /
// machineList). These views get a real, typed, code-split route. Every other
// view still resolves through the legacy in-memory path until its module is
// migrated.
//
// Why this is faster than the legacy path:
//   * Route-level code splitting is native (lazy route components) â€” the chunk
//     for a view is fetched by the router, not by a hand-rolled registry.
//   * `defaultPreload: 'intent'` warms the route chunk on hover/focus, so the
//     click paints instantly (Rule #2: Pre-fetch on hover).
//   * `defaultPendingComponent` paints a layout-matching skeleton immediately
//     (Rule #1: Render First, Fetch Later).
//   * The router owns the URL, so deep links / refresh / back-forward are
//     first-class instead of being reconstructed from sessionStorage.
//
// IMPORTANT â€” no prop-wiring duplication:
// The migrated route renders the EXISTING <ViewRouter /> (which already owns
// all 20 MasterDataViews props + the real persistence sinks). The router only
// supplies the view + params derived from the URL. This keeps a single source
// of truth for prop wiring while the router owns routing/code-splitting.

import React, { lazy, Suspense } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import { ModuleLoadingFallback } from '../components/common/ModuleLoadingFallback';
import { parseTableSearch, type TableSearch } from './tableSearch';
import { registerRoutePreloader } from './preloadRoute';
import App from '../App';

// ---------------------------------------------------------------------------
// Â§1I Rule #21 (P0) â€” Tab-isolated error boundary
// ---------------------------------------------------------------------------
// TanStack Router's `defaultErrorComponent` catches an uncaught runtime error
// thrown while rendering a route and paints a fallback CARD instead of a white
// screen. Because the router only owns the content region (the app shell lives
// in <App />), a crash here is isolated to the routed content â€” the sidebar,
// header and every other open workspace tab stay functional.
//
// The card surfaces the correlation id (`requestId`) so a user can quote it to
// support, and offers two actions:
//   * "Retry Screen" â€” `reset()` re-renders the route (Rule #1: a real paint,
//     not a dead end).
//   * "Close Tab"    â€” clears the in-memory view state and returns to the
//     workspace home. (Rule #18's multi-tab store is not built yet, so this
//     falls back to a minimal "go home" behaviour until that lands.)
function RouteErrorFallback({ error, reset }: { error: Error; reset: () => void }) {
  // The backend error envelope carries `requestId`; surface it when present.
  const requestId =
    (error as any)?.requestId ||
    (error as any)?.cause?.requestId ||
    (error as any)?.details?.requestId ||
    null;

  const handleCloseTab = () => {
    try {
      sessionStorage.removeItem('sp_active_view');
      sessionStorage.removeItem('sp_active_params');
    } catch {
      /* ignore */
    }
    window.location.hash = '';
    window.location.reload();
  };

  return (
    <div className="min-h-[300px] flex items-center justify-center p-6 bg-gray-50/50 rounded-2xl border border-dashed border-gray-300 m-4">
      <div className="max-w-md w-full bg-white p-6 rounded-2xl border border-gray-200 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center mx-auto">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold text-gray-900">This screen hit an error</h3>
          <p className="text-xs text-gray-500 mt-1">
            The interruption was contained to this screen â€” your other open tabs are unaffected.
          </p>
          {error?.message && (
            <div className="mt-3 p-2 bg-gray-50 rounded-lg text-left font-mono text-[10px] text-gray-600 max-h-20 overflow-y-auto border border-gray-200">
              {error.message}
            </div>
          )}
          {requestId && (
            <p className="mt-2 text-[10px] text-gray-400 font-mono">Ref: {requestId}</p>
          )}
        </div>
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            onClick={reset}
            className="flex items-center gap-1.5 px-4 py-2 bg-[#14213D] hover:bg-[#1f335e] text-white text-xs font-semibold rounded-lg shadow-2xs transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry Screen
          </button>
          <button
            onClick={handleCloseTab}
            className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold rounded-lg transition-colors"
          >
            <X className="w-3.5 h-3.5 text-gray-500" /> Close Tab
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lazy route components (Rule #3: Route-Based Code Splitting)
// ---------------------------------------------------------------------------
// Each domain route mounts its OWN screen directly. The router fetches the
// chunk on intent/enter, so the click paints instantly.

// Row 11 strangler, Step 1 — Master Data mounts its OWN screen directly (no
// <RoutedContent> → <ViewRouter> → useAppNavigation hop). The URL is the single
// source of truth; the tab bar projects from the router location.
const MasterDataRouteContent = lazy(() =>
  import('../modules/masterdata/MasterDataRouteContent').then((m) => ({
    default: m.MasterDataRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Sales mounts its OWN screen directly (no
// <RoutedContent> → <ViewRouter> → useAppNavigation hop).
const SalesRouteContent = lazy(() =>
  import('../modules/sales/SalesRouteContent').then((m) => ({
    default: m.SalesRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Procurement mounts its OWN screen directly.
const ProcurementRouteContent = lazy(() =>
  import('../modules/procurement/ProcurementRouteContent').then((m) => ({
    default: m.ProcurementRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Warehouse mounts its OWN screen directly.
const WarehouseRouteContent = lazy(() =>
  import('../modules/warehouse/WarehouseRouteContent').then((m) => ({
    default: m.WarehouseRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Finance mounts its OWN screen directly.
const FinanceRouteContent = lazy(() =>
  import('../modules/finance/FinanceRouteContent').then((m) => ({
    default: m.FinanceRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Manufacturing mounts its OWN screen directly.
const ManufacturingRouteContent = lazy(() =>
  import('../modules/manufacturing/ManufacturingRouteContent').then((m) => ({
    default: m.ManufacturingRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Quality mounts its OWN screen directly.
const QualityRouteContent = lazy(() =>
  import('../modules/quality/QualityRouteContent').then((m) => ({
    default: m.QualityRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — MEP mounts its OWN screen directly.
const MepRouteContent = lazy(() =>
  import('../modules/mep/MepRouteContent').then((m) => ({
    default: m.MepRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — HR mounts its OWN screen directly.
const HrRouteContent = lazy(() =>
  import('../modules/hr/HrRouteContent').then((m) => ({
    default: m.HrRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — SCM mounts its OWN screen directly.
const ScmRouteContent = lazy(() =>
  import('../modules/planning/ScmRouteContent').then((m) => ({
    default: m.ScmRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — CRM mounts its OWN screen directly.
const CrmRouteContent = lazy(() =>
  import('../modules/crm/CrmRouteContent').then((m) => ({
    default: m.CrmRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Admin mounts its OWN screen directly.
const AdminRouteContent = lazy(() =>
  import('../modules/identity/AdminRouteContent').then((m) => ({
    default: m.AdminRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Analytics mounts its OWN screen directly.
const AnalyticsRouteContent = lazy(() =>
  import('../modules/analytics/AnalyticsRouteContent').then((m) => ({
    default: m.AnalyticsRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// Row 11 strangler, Step 1 — Engineering mounts its OWN screen directly.
const EngineeringRouteContent = lazy(() =>
  import('../modules/engineering/EngineeringRouteContent').then((m) => ({
    default: m.EngineeringRouteContent,
  })),
) as React.LazyExoticComponent<React.FC<{ view: string; params?: Record<string, any> }>>;

// ---------------------------------------------------------------------------
// Root route
// ---------------------------------------------------------------------------
// Row 11 completion — the app shell now lives INSIDE the router. The root route
// renders <App /> (the shell: sidebar + header + <Outlet />), and every domain
// is a real child route. This is the single navigation spine: the URL is the
// one source of truth, so there is no second in-memory nav engine to race it.
//
// Boot is synchronous: the root route has NO loader/beforeLoad, so TanStack
// Router resolves the initial match on the first frame — the shell paints
// immediately, exactly as before, with zero added latency.
const rootRoute = createRootRoute({
  component: App,
  // Any path the router does not own renders NOTHING (the shell's <Outlet />
  // stays empty) instead of TanStack Router's default "Not Found" paragraph.
  notFoundComponent: () => null,
  // Â§1I Rule #21 (P0): a crash in the routed content paints this card instead of
  // a white screen, and is isolated to the content region (the shell + other
  // tabs stay alive). `reset` re-renders the route.
  errorComponent: ({ error, reset }) => (
    <RouteErrorFallback error={error as Error} reset={reset} />
  ),
});

// ---------------------------------------------------------------------------
// Index route (path: '/')
// ---------------------------------------------------------------------------
// The app boots at `/`. The shell (<App />) renders the sidebar + header and an
// empty content region until a module is selected; the index route therefore
// renders nothing. Every domain route (e.g. /masterdata) renders its own
// content into the shell's <Outlet />.
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => null,
});

// ---------------------------------------------------------------------------
// Master Data route (Module 1)
// ---------------------------------------------------------------------------
// A single parameterised route covers the whole module. The `view` search
// param selects the sub-screen (itemList / itemDetail / bomList / bomDetail /
// machineList), matching the existing `MasterDataViews` dispatcher contract.
//
// `validateSearch` keeps the param typed and defaults to `itemList`, so a bare
// `/masterdata` deep link lands on the item list.
interface MasterDataSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const masterDataRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/masterdata',
  validateSearch: (search: Record<string, unknown>): MasterDataSearch => ({
    view: typeof search.view === 'string' ? search.view : 'itemList',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: MasterDataRouteComponent,
});

function MasterDataRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = masterDataRoute.useSearch();
  // Row 11 strangler, Step 1 — mount the module's OWN screen directly. No
  // <RoutedContent> → <ViewRouter> → useAppNavigation hop: the URL is the single
  // source of truth and the tab bar projects from the router location.
  return (
    <MasterDataRouteContent
      view={view ?? 'itemList'}
      params={{ code, id, page, pageSize, sortBy, sortOrder, q }}
    />
  );
}

// ---------------------------------------------------------------------------
// Sales route (Module 2)
// ---------------------------------------------------------------------------
// Same parameterised pattern as Master Data. The `view` search param selects
// the sub-screen (soList / soDetail / customerList / quoteList / salesDash /
// deliveryChallans / creditControl / contractList / salesReportsHub / â€¦),
// matching the existing `SalesViews` dispatcher contract.
//
// `validateSearch` keeps the param typed and defaults to `soList`, so a bare
// `/sales` deep link lands on the sales order list.
interface SalesSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const salesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sales',
  validateSearch: (search: Record<string, unknown>): SalesSearch => ({
    view: typeof search.view === 'string' ? search.view : 'soList',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: SalesRouteComponent,
});

function SalesRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = salesRoute.useSearch();
  // Row 11 strangler, Step 1 — mount the Sales module's OWN screen directly.
  // No <RoutedContent> → <ViewRouter> → useAppNavigation hop; the URL is the
  // single source of truth and the tab bar projects from the router location.
  return (
    <SalesRouteContent
      view={view ?? 'soList'}
      params={{ code, id, page, pageSize, sortBy, sortOrder, q }}
    />
  );
}

// ---------------------------------------------------------------------------
// Procurement route (Module 3)
// ---------------------------------------------------------------------------
// Same parameterised pattern as Master Data / Sales. The `view` search param
// selects the sub-screen (poList / supplierList / purchaseReqList / rfqList /
// grnList / procurementDash / poApprovals / purchaseReportsHub / â€¦), matching
// the existing `ProcurementViews` dispatcher contract.
//
// `validateSearch` keeps the param typed and defaults to `poList`, so a bare
// `/procurement` deep link lands on the purchase order list.
interface ProcurementSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const procurementRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/procurement',
  validateSearch: (search: Record<string, unknown>): ProcurementSearch => ({
    view: typeof search.view === 'string' ? search.view : 'poList',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: ProcurementRouteComponent,
});

function ProcurementRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = procurementRoute.useSearch();
  // Row 11 strangler, Step 1 — mount the Procurement module's OWN screen
  // directly. No <RoutedContent> → <ViewRouter> → useAppNavigation hop.
  return (
    <ProcurementRouteContent
      view={view ?? 'poList'}
      params={{ code, id, page, pageSize, sortBy, sortOrder, q }}
    />
  );
}

// ---------------------------------------------------------------------------
// /warehouse â€” Module 4 (Warehouse)
// ---------------------------------------------------------------------------
// Mirrors the procurement route: a single parameterised route that carries the
// active warehouse view + optional record params, delegating to the existing
// `WarehouseViews` dispatcher contract.
//
// `validateSearch` keeps the param typed and defaults to `invDash`, so a bare
// `/warehouse` deep link lands on the inventory dashboard.
interface WarehouseSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const warehouseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/warehouse',
  validateSearch: (search: Record<string, unknown>): WarehouseSearch => ({
    view: typeof search.view === 'string' ? search.view : 'invDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: WarehouseRouteComponent,
});

function WarehouseRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = warehouseRoute.useSearch();
  // Row 11 strangler, Step 1 — mount the Warehouse module's OWN screen
  // directly. No <RoutedContent> → <ViewRouter> → useAppNavigation hop.
  return (
    <WarehouseRouteContent
      view={view ?? 'invDash'}
      params={{ code, id, page, pageSize, sortBy, sortOrder, q }}
    />
  );
}

// ---------------------------------------------------------------------------
// /finance â€” Module 5 (Finance)
// ---------------------------------------------------------------------------
// Mirrors the warehouse route: a single parameterised route that carries the
// active finance view + optional record params, delegating to the existing
// `FinanceViews` dispatcher contract.
//
// `validateSearch` keeps the param typed and defaults to `financeDash`, so a
// bare `/finance` deep link lands on the finance dashboard.
interface FinanceSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const financeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/finance',
  validateSearch: (search: Record<string, unknown>): FinanceSearch => ({
    view: typeof search.view === 'string' ? search.view : 'financeDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: FinanceRouteComponent,
});

function FinanceRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = financeRoute.useSearch();
  // Row 11 strangler, Step 1 — mount the Finance module's OWN screen directly.
  // No <RoutedContent> → <ViewRouter> → useAppNavigation hop.
  return (
    <FinanceRouteContent
      view={view ?? 'financeDash'}
      params={{ code, id, page, pageSize, sortBy, sortOrder, q }}
    />
  );
}

// ---------------------------------------------------------------------------
// /manufacturing â€” Module 6 (Manufacturing)
// ---------------------------------------------------------------------------
// Mirrors the finance route: a single parameterised route that carries the
// active manufacturing view + optional record params, delegating to the
// existing `ManufacturingViews` dispatcher contract.
//
// `validateSearch` keeps the param typed and defaults to `mfgDash`, so a bare
// `/manufacturing` deep link lands on the manufacturing command center.
interface ManufacturingSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const manufacturingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/manufacturing',
  validateSearch: (search: Record<string, unknown>): ManufacturingSearch => ({
    view: typeof search.view === 'string' ? search.view : 'mfgDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: ManufacturingRouteComponent,
});

function ManufacturingRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = manufacturingRoute.useSearch();
  // Row 11 strangler, Step 1 — mount the Manufacturing module's OWN screen
  // directly. No <RoutedContent> → <ViewRouter> → useAppNavigation hop.
  return (
    <ManufacturingRouteContent
      view={view ?? 'mfgDash'}
      params={{ code, id, page, pageSize, sortBy, sortOrder, q }}
    />
  );
}

// ---------------------------------------------------------------------------
// Module 7 routes â€” Quality / MEP / HR / SCM / CRM / Admin / Analytics
// ---------------------------------------------------------------------------
// Each domain gets ONE parameterised route that carries the active view +
// optional record params, delegating to the existing <ViewRouter /> dispatcher
// (which already owns the domain membership checks + prop wiring). This mirrors
// the manufacturing route exactly: the router owns the URL + code-splitting,
// the ViewRouter owns the screen dispatch. `validateSearch` defaults each
// domain to its command-center view so a bare deep link lands somewhere useful.

interface QualitySearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const qualityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/quality',
  validateSearch: (search: Record<string, unknown>): QualitySearch => ({
    view: typeof search.view === 'string' ? search.view : 'qualityDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: QualityRouteComponent,
});

function QualityRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = qualityRoute.useSearch();
  return <QualityRouteContent view={view ?? 'qualityDash'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface MepSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const mepRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mep',
  validateSearch: (search: Record<string, unknown>): MepSearch => ({
    view: typeof search.view === 'string' ? search.view : 'maintenanceDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: MepRouteComponent,
});

function MepRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = mepRoute.useSearch();
  return <MepRouteContent view={view ?? 'maintenanceDash'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface HrSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const hrRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/hr',
  validateSearch: (search: Record<string, unknown>): HrSearch => ({
    view: typeof search.view === 'string' ? search.view : 'hrCommandCenter',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: HrRouteComponent,
});

function HrRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = hrRoute.useSearch();
  return <HrRouteContent view={view ?? 'hrCommandCenter'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface ScmSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const scmRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scm',
  validateSearch: (search: Record<string, unknown>): ScmSearch => ({
    view: typeof search.view === 'string' ? search.view : 'scmControlTower',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: ScmRouteComponent,
});

function ScmRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = scmRoute.useSearch();
  return <ScmRouteContent view={view ?? 'scmControlTower'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface CrmSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const crmRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/crm',
  validateSearch: (search: Record<string, unknown>): CrmSearch => ({
    view: typeof search.view === 'string' ? search.view : 'crmAccounts',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: CrmRouteComponent,
});

function CrmRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = crmRoute.useSearch();
  return <CrmRouteContent view={view ?? 'crmAccounts'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface AdminSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  validateSearch: (search: Record<string, unknown>): AdminSearch => ({
    view: typeof search.view === 'string' ? search.view : 'adminDashboard',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: AdminRouteComponent,
});

function AdminRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = adminRoute.useSearch();
  return <AdminRouteContent view={view ?? 'adminDashboard'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface AnalyticsSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const analyticsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/analytics',
  validateSearch: (search: Record<string, unknown>): AnalyticsSearch => ({
    view: typeof search.view === 'string' ? search.view : 'analyticsDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: AnalyticsRouteComponent,
});

function AnalyticsRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = analyticsRoute.useSearch();
  return <AnalyticsRouteContent view={view ?? 'analyticsDash'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

interface EngineeringSearch extends TableSearch {
  view?: string;
  code?: string;
  id?: string;
}

const engineeringRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/engineering',
  validateSearch: (search: Record<string, unknown>): EngineeringSearch => ({
    view: typeof search.view === 'string' ? search.view : 'bomDash',
    code: typeof search.code === 'string' ? search.code : undefined,
    id: typeof search.id === 'string' ? search.id : undefined,
    ...parseTableSearch(search),
  }),
  component: EngineeringRouteComponent,
});

function EngineeringRouteComponent() {
  const { view, code, id, page, pageSize, sortBy, sortOrder, q } = engineeringRoute.useSearch();
  return <EngineeringRouteContent view={view ?? 'bomDash'} params={{ code, id, page, pageSize, sortBy, sortOrder, q }} />;
}

// ---------------------------------------------------------------------------
// Route tree + router instance
// ---------------------------------------------------------------------------
const routeTree = rootRoute.addChildren([
  indexRoute,
  masterDataRoute,
  salesRoute,
  procurementRoute,
  warehouseRoute,
  financeRoute,
  manufacturingRoute,
  qualityRoute,
  mepRoute,
  hrRoute,
  scmRoute,
  crmRoute,
  adminRoute,
  analyticsRoute,
  engineeringRoute,
]);

// TanStack Router v1 types `createRouter` to require `strictNullChecks: true`.
// This repo is not null-clean (enabling it globally surfaces hundreds of
// pre-existing errors across HR / manufacturing / warehouse / services), so we
// satisfy the compile-time guard at this single boundary instead of turning on
// global strictness. Runtime behaviour is identical. See
// plans/TANSTACK_ROUTER_MIGRATION_PLAN.md Â§6.
export const router = createRouter({
  routeTree,
  // Rule #2: warm the route chunk + loader on hover/focus intent.
  defaultPreload: 'intent',
  // Rule #1: paint a skeleton while the route chunk/loader resolves.
  defaultPendingComponent: () => <ModuleLoadingFallback moduleName="Loading" />,
  // Keep preload fresh so a hover always re-warms the latest chunk.
  defaultPreloadStaleTime: 0,
} as unknown as Parameters<typeof createRouter>[0]);

// CIRC-002: wire hover-warming into the router WITHOUT preloadRoute importing
// this module (which would recreate the App -> ... -> preloadRoute -> router
// cycle). The dependency points router -> preloadRoute, never back.
registerRoutePreloader((to) => {
  void router.preloadRoute({ to } as any).catch(() => {
    /* hover preload must never surface an error */
  });
});

// Register the router type for full type-safety across the app.
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
