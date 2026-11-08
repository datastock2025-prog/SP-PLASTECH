import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  buildPaginatedItemsKey,
  fetchItemsWorkspacePage,
  DEFAULT_ITEM_PAGE_SIZE,
  DEFAULT_ITEM_SORT_FIELD,
  DEFAULT_ITEM_SORT_ORDER,
} from '../modules/masterdata/api/useMasterData';
import type { AuthUser } from '../types';

// Views whose first paint depends on a data query that must be warm before the
// shell paints. Without this, the shell paints with the Suspense skeleton and
// then the module repaints once the data arrives — the "app shell -> module"
// two-screen flash on a cold refresh.
const MASTERDATA_VIEWS = new Set(['itemList', 'itemDetail', 'machineList', 'items']);

/**
 * Mirrors `MasterDataViews`' `isSuperAdmin` derivation so the prefetch builds
 * the SAME `excludeRejected` value the screen's own query will use. If these
 * disagree the prefetch warms a different cache key and the screen refetches.
 */
function isSuperAdminUser(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return (
    user.roleType === 'admin' ||
    (user.role || '').toLowerCase().includes('admin') ||
    (user.role || '').toLowerCase().includes('director')
  );
}

/**
 * Warms the data the active view needs for its first paint and reports whether
 * it is ready.
 *
 * Why: the boot gate in App.tsx holds the first paint until the session probe
 * settles and the module chunk loads, but the Item Master screen still needs
 * its catalog data (rows + KPI summary) before it can render the final screen.
 * Without warming that data the shell paints the skeleton and then repaints
 * the real grid — a visible flash.
 *
 * Implementation: this hook runs the SAME `useQuery` the grid runs (same key,
 * same queryFn). That does two things at once:
 *   1. It warms the cache entry the grid will read (no second network call).
 *   2. It reports readiness REACTIVELY from the query's own status, so the gate
 *      only releases when the exact key the grid reads has `status === 'success'`.
 *      A `prefetchQuery` promise resolves before React Query has committed the
 *      cache entry, which let the gate release one frame early and paint the
 *      shell skeleton — the residual flash this replaces.
 *
 * The query key is built by the SAME helper `usePaginatedItems` uses, so the
 * prefetch can never warm a key the screen does not read.
 *
 * @param view        The active `currentView` (may be null before nav settles).
 * @param currentUser The signed-in user (drives `excludeRejected`).
 * @returns `true` when the active view's data is warm (or the view needs none).
 */
export function useModuleDataPrefetch(
  view: string | null | undefined,
  currentUser?: AuthUser | null,
): boolean {
  const queryClient = useQueryClient();
  const isMasterDataView = !!view && MASTERDATA_VIEWS.has(view);

  // Default first page — matches MasterDataViews' initial grid state exactly
  // (page size, sort field/direction, and role-derived excludeRejected).
  const params = {
    page: 1,
    limit: DEFAULT_ITEM_PAGE_SIZE,
    search: '',
    category: '',
    itemType: '',
    status: '',
    approval: '',
    plant: '',
    excludeRejected: !isSuperAdminUser(currentUser),
    sortBy: DEFAULT_ITEM_SORT_FIELD,
    sortOrder: DEFAULT_ITEM_SORT_ORDER,
  };

  const query = useQuery({
    queryKey: buildPaginatedItemsKey(params),
    queryFn: () => fetchItemsWorkspacePage(queryClient, params),
    enabled: isMasterDataView,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });

  // Non-master-data views need no data gate.
  if (!isMasterDataView) return true;

  // Ready only once the exact key the grid reads has resolved successfully.
  // On error we release the gate so the module's own query can surface the
  // error / retry instead of hanging on a blank screen forever.
  return query.isSuccess || query.isError;
}

export default useModuleDataPrefetch;
