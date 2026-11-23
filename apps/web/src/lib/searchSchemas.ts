// ============================================================================
// SEARCH PARAM SCHEMAS — zero-overhead, shared list-screen signature
// SP-PLASTECH ERP — frontend/src/lib/searchSchemas.ts
// ============================================================================
//
// Rule #5 (DX): every list screen shares ONE flat generic search signature so
// `tsc` never evaluates deep conditional generics on every route edit. Plain
// interfaces + fast parser functions — no per-route Zod schemas.
//
// Usage in a route config:
//   import { baseTableSearchSchema } from '@/lib/searchSchemas';
//   export const Route = createFileRoute('/inventory/stock-ledger')({
//     validateSearch: baseTableSearchSchema,
//   });
//
// Usage with extra filters:
//   const validate = createListSearchValidator((raw) => ({
//     warehouseId: typeof raw.warehouseId === 'string' ? raw.warehouseId : undefined,
//   }));

/** The single flat search signature shared by all list screens. */
export interface BaseTableSearch {
  page: number;
  pageSize: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  q?: string;
}

function toPositiveInt(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Fast parser for the base list-screen search params. Never throws; always
 * returns a fully-populated `BaseTableSearch`.
 */
export function baseTableSearchSchema(raw: Record<string, unknown>): BaseTableSearch {
  const sortOrder =
    raw.sortOrder === 'desc' ? 'desc' : raw.sortOrder === 'asc' ? 'asc' : undefined;
  return {
    page: toPositiveInt(raw.page, 1),
    pageSize: toPositiveInt(raw.pageSize, 25),
    sortBy: typeof raw.sortBy === 'string' ? raw.sortBy : undefined,
    sortOrder,
    q: typeof raw.q === 'string' ? raw.q : undefined,
  };
}

/**
 * Builds a validator that extends the base signature with screen-specific
 * filters, keeping the shared flat shape so `tsc` stays fast.
 */
export function createListSearchValidator<TExtra extends Record<string, unknown>>(
  parseExtra: (raw: Record<string, unknown>) => TExtra,
): (raw: Record<string, unknown>) => BaseTableSearch & TExtra {
  return (raw: Record<string, unknown>): BaseTableSearch & TExtra => ({
    ...baseTableSearchSchema(raw),
    ...parseExtra(raw),
  });
}
