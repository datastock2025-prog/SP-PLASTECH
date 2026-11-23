// ============================================================================
// TABLE SEARCH — URL-driven table state (§1G Rule #18)
// SP-PLASTECH ERP — frontend/src/routes/tableSearch.ts
// ============================================================================
//
// The URL is the single source of truth for list state: pagination, search
// filter and sorting live in typed `validateSearch` params, NOT local
// `useState`. A refresh or a shared link restores the exact list state.
//
// One flat generic signature (Rule #5) shared by every module route, so the
// 13 routes do not each re-declare the same five fields.

export interface TableSearch {
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  q?: string;
}

/** Coerce a raw search value to a positive integer, else undefined. */
function toInt(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

/**
 * Parse the table-state slice out of a raw search record. Unknown / malformed
 * values are dropped so a hand-edited URL cannot inject a bad page or order.
 */
export function parseTableSearch(search: Record<string, unknown>): TableSearch {
  return {
    page: toInt(search.page),
    pageSize: toInt(search.pageSize),
    sortBy: typeof search.sortBy === 'string' ? search.sortBy : undefined,
    sortOrder: search.sortOrder === 'asc' || search.sortOrder === 'desc' ? search.sortOrder : undefined,
    q: typeof search.q === 'string' ? search.q : undefined,
  };
}
