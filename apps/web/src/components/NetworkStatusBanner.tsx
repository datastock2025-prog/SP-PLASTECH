// ============================================================================
// §1I Rule #22 (P1) — Global network status banner
// ============================================================================
// Listens to the browser `online` / `offline` events and alerts the user
// immediately on disconnect, so they know why a save appears to hang (the
// offline-first QueryClient is queueing the request, not dropping it).
//
// RISK MITIGATION: with `networkMode: 'offlineFirst'`, a query whose fetch is
// PAUSED (e.g. a flaky connection that has not yet fired the `offline` event)
// silently serves cached data. To avoid showing stale data with no cue, this
// banner also watches TanStack Query's paused-fetch count and shows a
// "showing cached data" notice whenever any query is paused.
//
// Platform-agnostic: uses only the standard `navigator.onLine` + window events
// and TanStack Query's public `useIsFetching` / `useQueryClient` hooks.

import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi, CloudOff } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

export const NetworkStatusBanner: React.FC = () => {
  const [online, setOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  // Briefly show a "back online" confirmation after reconnecting.
  const [justReconnected, setJustReconnected] = useState(false);

  // Count queries whose fetch is paused (offlineFirst queueing). We subscribe to
  // the query cache and only re-render when the paused COUNT changes — a full
  // `getAll().filter()` on every fetch-state change would re-render this banner
  // on every in-flight request across the whole app.
  const queryClient = useQueryClient();
  const { data: pausedCount = 0 } = useQuery({
    queryKey: ['network-status', 'paused-count'],
    queryFn: () =>
      queryClient
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.fetchStatus === 'paused').length,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  useEffect(() => {
    const recompute = () => {
      const next = queryClient
        .getQueryCache()
        .getAll()
        .filter((q) => q.state.fetchStatus === 'paused').length;
      queryClient.setQueryData<number>(['network-status', 'paused-count'], (prev) =>
        prev === next ? prev : next,
      );
    };
    recompute();
    return queryClient.getQueryCache().subscribe(recompute);
  }, [queryClient]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOnline = () => {
      setOnline(true);
      setJustReconnected(true);
      const t = setTimeout(() => setJustReconnected(false), 3000);
      return () => clearTimeout(t);
    };
    const handleOffline = () => {
      setOnline(false);
      setJustReconnected(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Offline takes priority; otherwise surface paused fetches (stale-data cue).
  const showPaused = online && !justReconnected && pausedCount > 0;
  if (online && !justReconnected && !showPaused) return null;

  const tone = !online ? 'bg-amber-600' : showPaused ? 'bg-slate-600' : 'bg-emerald-600';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-0 left-0 right-0 z-[60] flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-semibold text-white ${tone}`}
    >
      {!online ? (
        <>
          <WifiOff className="w-3.5 h-3.5" /> You are offline. Changes will sync when the connection returns.
        </>
      ) : showPaused ? (
        <>
          <CloudOff className="w-3.5 h-3.5" /> Showing cached data — reconnecting…
        </>
      ) : (
        <>
          <Wifi className="w-3.5 h-3.5" /> Back online — syncing your changes.
        </>
      )}
    </div>
  );
};

export default NetworkStatusBanner;
