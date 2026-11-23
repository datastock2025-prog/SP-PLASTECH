// ============================================================================
// GOLDEN RULE #2 — PRE-FETCH DATA ON HOVER (REACT QUERY CACHE WARMING)
//
// A single source of truth mapping a `currentView` to the query(ies) that
// screen needs on first paint. `<PrefetchLink>` (and the sidebar nav) call
// `prefetchView(queryClient, view)` on `onMouseEnter` / `onFocus`, which fires
// the background fetch immediately so the data is already in the cache by the
// time the user completes the ~200ms click interaction.
//
// Design notes:
//  - Prefetchers are LAZY: the heavy module (masterdata/engineering/warehouse)
//    is imported dynamically inside the prefetch fn, so hovering a nav item
//    never pulls a module chunk into the initial bundle.
//  - `staleTime` is set generously (>= 60s) so data warmed on hover is NOT
//    considered expired by the time the click lands.
//  - Prefetch failures are swallowed — a hover must never surface an error
//    toast or block navigation.
// ============================================================================

import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../shared/queryKeys';

/** A prefetch task: a query key + a fetcher that receives the live client. */
export interface PrefetchTask {
  key: readonly unknown[];
  fetcher: (queryClient: QueryClient) => Promise<unknown>;
  /** Cache freshness window for the warmed entry. Default 60s. */
  staleTime?: number;
}

/** Resolves the list of prefetch tasks for a given view. */
export type PrefetchResolver = () => PrefetchTask[];

const DEFAULT_PREFETCH_STALE_TIME = 60 * 1000; // 60s — survives a hover->click

// ---------------------------------------------------------------------------
// Per-view prefetch resolvers. Each returns the queries the target screen reads
// on its first frame. Kept intentionally small: only the FIRST-PAINT data.
// ---------------------------------------------------------------------------

const MASTERDATA_VIEWS = new Set(['itemList', 'itemDetail', 'machineList', 'items']);
const CUSTOMER_VIEWS = new Set(['customerList', 'customers']);
const WAREHOUSE_TRANSFER_VIEWS = new Set(['stockTransfer', 'stockTransfers', 'transferDashboard']);

const PREFETCH_RESOLVERS: Record<string, PrefetchResolver> = {
  // Master Data — items workspace (rows + KPI stats in one BFF round-trip).
  // The boot-gate prefetch already warms the default page; this is a no-op when
  // the cache is fresh, and a warm-up when it is not.
  ...Object.fromEntries(
    [...MASTERDATA_VIEWS].map((view) => [
      view,
      (): PrefetchTask[] => [
        {
          key: ['masterData', 'paginatedItems'],
          fetcher: async (queryClient) => {
            const mod = await import('../modules/masterdata/api/useMasterData');
            return mod.fetchItemsWorkspacePage(queryClient, {
              page: 1,
              limit: mod.DEFAULT_ITEM_PAGE_SIZE,
              search: '',
              category: '',
              itemType: '',
              status: '',
              approval: '',
              plant: '',
              sortBy: mod.DEFAULT_ITEM_SORT_FIELD,
              sortOrder: mod.DEFAULT_ITEM_SORT_ORDER,
            });
          },
        },
      ],
    ]),
  ),

  // Sales — customers list
  ...Object.fromEntries(
    [...CUSTOMER_VIEWS].map((view) => [
      view,
      (): PrefetchTask[] => [
        {
          key: queryKeys.sales.customers(),
          fetcher: async () => {
            const mod = await import('../modules/masterdata/api/useMasterData');
            return mod.fetchCustomersList();
          },
        },
      ],
    ]),
  ),

  // Warehouse — stock transfer list (the screen this task is about)
  ...Object.fromEntries(
    [...WAREHOUSE_TRANSFER_VIEWS].map((view) => [
      view,
      (): PrefetchTask[] => [
        {
          key: queryKeys.warehouse.stockTransferList(),
          fetcher: async () => {
            const { apiClient } = await import('@/src/shared/api/http');
            const res = await apiClient.get('/api/v1/warehouse/stock-transfers');
            return res.data || [];
          },
        },
      ],
    ]),
  ),
};

/**
 * Returns the prefetch tasks for a view, or an empty array when the view has
 * no registered warm-up (most views — they render fast enough already).
 */
export function getPrefetchTasks(view: string | null | undefined): PrefetchTask[] {
  if (!view) return [];
  const resolver = PREFETCH_RESOLVERS[view];
  if (!resolver) return [];
  try {
    return resolver();
  } catch {
    return [];
  }
}

/**
 * Warms the React Query cache for a view. Safe to call repeatedly (React Query
 * dedupes in-flight requests and skips fresh cache entries). Never throws.
 */
export function prefetchView(queryClient: QueryClient, view: string | null | undefined): void {
  const tasks = getPrefetchTasks(view);
  for (const task of tasks) {
    void queryClient
      .prefetchQuery({
        queryKey: task.key,
        queryFn: () => task.fetcher(queryClient),
        staleTime: task.staleTime ?? DEFAULT_PREFETCH_STALE_TIME,
      })
      .catch(() => {
        /* hover prefetch must never surface an error */
      });
  }
}

export default prefetchView;
