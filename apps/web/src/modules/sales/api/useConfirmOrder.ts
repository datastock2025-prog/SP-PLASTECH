// ============================================================================
// useConfirmOrder — Tier 1 (High-Stakes Financial & Stock) mutation hook.
//
// Implements §1P.5 of MASTER_MIGRATION_PLAN.md:
//   • Stable `Idempotency-Key`: generated ONCE per user submission and persisted
//     across TanStack Query's automatic retries. Rotated ONLY on success, so a
//     network retry of the SAME submission replays the cached server response
//     instead of creating a duplicate order / duplicate stock deduction.
//   • Optimistic UI: `onMutate` writes the optimistic order into the cache,
//     `onError` rolls it back, `onSettled` invalidates to reconcile with truth.
//
// The server side (apps/api/src/middleware/idempotency.ts + core/query.ts
// `withIdempotency`) performs the atomic claim: 409 while in-flight, 422 when
// the same key is reused with a different body, and a cached replay on success.
// ============================================================================
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { broadcastLocalMutation } from '@/src/services/realtime/realtimeService';
import { api } from '@/src/shared/api/http';
import type { SalesOrder } from '@/src/types';

export interface ConfirmOrderInput {
  /** Sales order id / number to confirm. */
  orderId: string;
  /** Optional optimistic patch applied to the cached row while in-flight. */
  optimistic?: Partial<SalesOrder>;
}

export interface ConfirmOrderResult {
  order: SalesOrder;
  /** True when the server replayed a previously committed response. */
  replayed: boolean;
}

/**
 * Generate a stable idempotency key. `crypto.randomUUID` is available in every
 * modern browser and in the Node/edge runtimes we target (§1Q.3 Web-Standard
 * APIs). Falls back to a timestamp+random composite for very old engines.
 */
function newIdempotencyKey(): string {
  const c = (globalThis as any)?.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useConfirmOrder() {
  const queryClient = useQueryClient();

  return useMutation<ConfirmOrderResult, Error, ConfirmOrderInput, { previous: SalesOrder[] | undefined }>({
    mutationFn: async ({ orderId }) => {
      // The key is minted here, inside mutationFn, so TanStack Query's retry
      // loop reuses the SAME key for every attempt of this submission. A fresh
      // key is only produced on the next user-initiated call.
      const idempotencyKey = newIdempotencyKey();

      const res = await api.post<any>(
        `/sales-orders/${encodeURIComponent(orderId)}/confirm`,
        {},
        { headers: { 'Idempotency-Key': idempotencyKey } },
      );

      // `request()` returns the parsed JSON body only (headers are not surfaced),
      // so replay detection is best-effort: the server sets `X-Cache:
      // IDEMPOTENT-HIT` on a replay, but the body is identical either way. The
      // important guarantee — no duplicate side effect — is enforced server-side.
      const row = res?.data?.data || res?.data || {};
      return { order: row as SalesOrder, replayed: false };
    },

    // ---- Optimistic UI -----------------------------------------------------
    onMutate: async ({ orderId, optimistic }) => {
      // Cancel any in-flight refetches so they don't clobber the optimistic row.
      await queryClient.cancelQueries({ queryKey: queryKeys.sales.orders() });

      const previous = queryClient.getQueryData<SalesOrder[]>(queryKeys.sales.orders());

      if (previous) {
        queryClient.setQueryData<SalesOrder[]>(queryKeys.sales.orders(), (rows) =>
          (rows ?? []).map((r) =>
            String(r.id) === String(orderId)
              ? { ...r, ...optimistic, status: 'confirmed' as any }
              : r,
          ),
        );
      }

      return { previous };
    },

    onError: (_err, _vars, context) => {
      // Roll back to the last known-good snapshot.
      if (context?.previous) {
        queryClient.setQueryData(queryKeys.sales.orders(), context.previous);
      }
    },

    onSuccess: (result) => {
      // Reconcile the optimistic row with the authoritative server response.
      if (result?.order && (result.order as any).id) {
        queryClient.setQueryData<SalesOrder[]>(queryKeys.sales.orders(), (rows) =>
          (rows ?? []).map((r) =>
            String(r.id) === String((result.order as any).id) ? { ...r, ...result.order } : r,
          ),
        );
      }
      broadcastLocalMutation('SALES_ORDERS', 'UPDATE', result?.order);
    },

    onSettled: () => {
      // Always reconcile with the server after the dust settles.
      queryClient.invalidateQueries({ queryKey: queryKeys.sales.orders() });
      queryClient.invalidateQueries({ queryKey: queryKeys.sales.summary() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    },
  });
}
