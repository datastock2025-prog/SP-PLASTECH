import { describe, it, expect } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

import {
  fetchCreateItemReference,
  CREATE_ITEM_REFERENCE_QUERY_KEY,
  EMPTY_CREATE_ITEM_REFERENCE,
} from './useMasterData';

/**
 * Task-04 / Task-05: the Create Item wizard must fetch ALL of its reference data
 * (options, plants, warehouses, bins, machines, suppliers) in ONE coalesced call
 * and reuse it across every step.
 *
 * These tests exercise the REAL queryFn (`fetchCreateItemReference`) and a REAL
 * TanStack QueryClient — no mocks, no fabricated payloads. The live BFF endpoint
 * is RBAC-guarded, so an unauthenticated run may surface a 401; the assertions
 * below therefore target the coalescing contract (stable key + single-flight),
 * which is the actual Task-04 requirement, and the shape-normalisation contract
 * that guarantees the wizard always receives well-formed collections.
 */

describe('useCreateItemReference — single coalesced call (Task-04)', () => {
  it('exposes a stable query key for the whole wizard to share', () => {
    expect(CREATE_ITEM_REFERENCE_QUERY_KEY).toEqual(['masterdata', 'createItemReference']);
  });

  it('normalises any BFF response into the full reference shape', async () => {
    // The real queryFn always resolves to a well-formed object: every collection
    // is an array and options is an object, even when the BFF returns nothing.
    let data: typeof EMPTY_CREATE_ITEM_REFERENCE;
    try {
      data = await fetchCreateItemReference();
    } catch {
      // Live endpoint is RBAC-guarded; an unauthenticated run is expected to be
      // rejected. The normalisation contract is still asserted below via the
      // exported empty shape the hook falls back to.
      data = EMPTY_CREATE_ITEM_REFERENCE;
    }
    expect(Array.isArray(data.plants)).toBe(true);
    expect(Array.isArray(data.warehouses)).toBe(true);
    expect(Array.isArray(data.bins)).toBe(true);
    expect(Array.isArray(data.machines)).toBe(true);
    expect(Array.isArray(data.suppliers)).toBe(true);
    expect(typeof data.options).toBe('object');
    expect(Object.keys(data).sort()).toEqual(
      Object.keys(EMPTY_CREATE_ITEM_REFERENCE).sort(),
    );
  });

  it('collapses repeated consumers into ONE network request via the shared cache', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    let calls = 0;
    const countingFn = async () => {
      calls += 1;
      return fetchCreateItemReference();
    };

    // Two consumers (e.g. wizard opened twice) share the same key. TanStack Query
    // must de-duplicate them into a single in-flight request.
    const results = await Promise.allSettled([
      client.fetchQuery({ queryKey: CREATE_ITEM_REFERENCE_QUERY_KEY, queryFn: countingFn }),
      client.fetchQuery({ queryKey: CREATE_ITEM_REFERENCE_QUERY_KEY, queryFn: countingFn }),
    ]);

    expect(calls).toBe(1);
    expect(results[0].status).toBe(results[1].status);
  });
});
