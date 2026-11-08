// ============================================================================
// ROOT ORCHESTRATOR LAYER
// SP-PLASTECH ERP — frontend/src/App.tsx (< 100 lines)
// ============================================================================

import React, { useMemo } from 'react';
import { AppLayout } from './layouts/AppLayout';
import { ViewRouter } from './routes/ViewRouter';
import { AuthLayout } from './shared/layouts/AuthLayout';
import { RequireAuth, AuthContext } from './shared/components/RequireAuth';
import { LoginScreen } from './modules/auth';
import { getBreadcrumbs } from './data/breadcrumbMap';
import { useMe, useLogout, useSelectContext } from './modules/identity/useIdentity';
import { buildAbilityFromRules } from './modules/identity/ability';
import { mapMeToAuthUser } from './modules/identity/mapMe';
import { useAppNavigation } from './hooks/useAppNavigation';
import { isViewAuthorized } from './security/viewAuthorization';
import { useIdlePreload } from './hooks/useIdlePreload';
import { useAppVersionCheck } from './hooks/useAppVersionCheck';
import { useDelayedFlag } from './hooks/useDelayedFlag';
import { useModulePreload } from './hooks/useModulePreload';
import { useModuleDataPrefetch } from './hooks/useModuleDataPrefetch';
import { UIProvider } from './shared/context/UIContext';
import { AuthUser } from './types';

export const App: React.FC = () => {
  const meQuery = useMe();
  const logoutMutation = useLogout();
  const selectContextMutation = useSelectContext();
  const me = meQuery.data ?? null;

  // Boot gate: the session probe (`/me`) is the single source of truth for
  // "who is signed in". Until it settles we must NOT paint the app shell or the
  // login screen, otherwise a refresh paints one screen (cached/optimistic) and
  // then repaints a second screen when the probe resolves — the "two screens"
  // flash. We only reveal a loader when the probe is genuinely slow, so a fast
  // response transitions straight from blank to the correct screen (no flash).
  //
  // We latch on the probe RESOLVING — `isSuccess || isError` — which is the
  // only signal that is true exactly once the query has a definitive outcome
  // (data or error). We deliberately do NOT use `isLoading` / `isFetched` /
  // `fetchStatus`: `useMe` seeds `initialData` from the cached session, and
  // TanStack Query treats a query with `initialData` as already "fetched"
  // (`isFetched === true`, `isLoading === false`) on the very first render,
  // with `fetchStatus === 'idle'` before the background refetch starts. Reading
  // those flags directly lets the LoginScreen paint for one frame before the
  // probe resolves (the "LOGIN -> APP_SHELL -> ITEM_MASTER" flash). A
  // `fetchStatus`-lifecycle latch is also unreliable: React can batch
  // `'fetching' -> 'idle'` into a single commit, so the effect never observes
  // `'fetching'` and the gate waits for the safety timeout. `isSuccess ||
  // isError` is monotonic and batch-safe.
  const probeSettled = meQuery.isSuccess || meQuery.isError;
  const probePending = !probeSettled;
  const showBootLoader = useDelayedFlag(probePending, 400);

  const userAbility = useMemo(() => buildAbilityFromRules(me?.abilityRules), [me?.abilityRules]);
  const currentUser = useMemo<AuthUser | null>(
    () => (me && !me.mustChangePassword ? mapMeToAuthUser(me) : null),
    [me],
  );

  const nav = useAppNavigation();

  // Module-chunk warm-up: `React.lazy` in ViewRouter suspends on a cold refresh
  // until the active module's chunk downloads. We kick the download off as soon
  // as the user is known so that, by the time the app paints, the chunk is
  // already in memory and the module can render synchronously — no Suspense
  // fallback, no "app shell -> module" flash. Views with no code-split chunk
  // resolve immediately. Guarded on `currentUser` so we never fire a dynamic
  // import before the session probe settles (which would race Vite's dev-server
  // dependency optimization and surface a transient import error).
  const moduleReady = useModulePreload(currentUser ? nav.currentView : null);

  // Data warm-up: the module chunk alone is not enough — the Item Master screen
  // also needs its catalog data (rows + KPI summary) before it can render the
  // final screen. We prefetch the default first-page query (which hydrates both
  // the grid rows and the KPI stats cache in one BFF round-trip) as soon as the
  // user is known, so the grid paints with data on its first frame instead of
  // showing a skeleton and then repainting.
  const moduleDataReady = useModuleDataPrefetch(currentUser ? nav.currentView : null, currentUser);

  useIdlePreload(currentUser);
  useAppVersionCheck();

  const handlePlantChange = (plantId: string) => {
    if (!currentUser || !me) return;
    selectContextMutation.mutate({ plantId, shift: me.activeShift ?? 'General' });
  };

  const handleLogout = () => logoutMutation.mutate(undefined, { onSettled: () => window.location.reload() });

  // Boot gate — network-aware, single paint.
  //
  // The session probe (`/me`) is the only true "is the app usable yet" signal.
  // While it is in flight we hold the first paint so a refresh never flashes an
  // intermediate screen. The active module's chunk + data are prefetched in
  // parallel (useModulePreload / useModuleDataPrefetch), so by the time the
  // probe settles the module can render synchronously with its data already in
  // the cache — the app paints ITEM_MASTER directly, with no EMPTY frame, no
  // null-loading frame and no APP_SHELL flash.
  //
  // The APP_SHELL is revealed ONLY when the network is genuinely slow: if the
  // probe has not settled after the grace window (`showBootLoader`), we show the
  // shell with a "network is low" notice so the user knows the delay is the
  // connection, not a hang. On a normal connection the probe settles inside the
  // grace window and the app paints directly.
  if (probePending) {
    if (!showBootLoader) return null;
    return (
      <div className="min-h-screen w-full bg-[#020617] flex flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-600 border-t-slate-200" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-200">Network is low — this may take a moment</p>
          <p className="text-xs text-slate-400">Still connecting to the server. Please wait…</p>
        </div>
      </div>
    );
  }

  // Module gate (authenticated only): the probe has settled and we know the user,
  // but the active module's chunk + data may still be resolving. We render
  // NOTHING here — not the app shell — so the first frame the user sees is the
  // final screen (ITEM_MASTER) with its data already in the cache. Rendering the
  // shell here would paint the AppLayout chrome + Suspense fallback and then
  // repaint the module, which is exactly the "app shell -> module" flash we are
  // eliminating. This wait is bounded by the chunk/data fetch, which started as
  // soon as the user was known, so on a normal connection it is imperceptible.
  if (currentUser && (!moduleReady || !moduleDataReady)) {
    return null;
  }

  // Unauthenticated screen paint (probe settled, no user)
  if (!currentUser) {
    return (
      <AuthLayout>
        <LoginScreen />
      </AuthLayout>
    );
  }

  return (
    <AuthContext.Provider value={{ currentUser, setCurrentUser: () => {} }}>
      <RequireAuth currentUser={currentUser}>
        <UIProvider>
          <AppLayout
            currentUser={currentUser}
            currentView={nav.currentView}
            onNavigate={nav.handleNavigate}
            openArchitectureGuide={() => nav.handleNavigate('architectureGuide')}
            onLogout={handleLogout}
            onSwitchUser={handleLogout}
            canGoBack={nav.canGoBack}
            canGoForward={nav.canGoForward}
            onGoBack={nav.handleGoBack}
            onGoForward={nav.handleGoForward}
            navHistory={nav.navHistory}
            historyIndex={nav.historyIndex}
            onJumpToHistoryIndex={nav.handleJumpToHistoryIndex}
            onPlantChange={handlePlantChange}
            breadcrumbs={getBreadcrumbs(nav.currentView, nav.viewParams)}
          >
            <ViewRouter
              currentView={nav.currentView}
              viewParams={nav.viewParams}
              currentUser={currentUser}
              onNavigate={nav.handleNavigate}
              onSwitchUser={handleLogout}
              isAuthorized={isViewAuthorized(userAbility, currentUser, nav.currentView)}
            />
          </AppLayout>
        </UIProvider>
      </RequireAuth>
    </AuthContext.Provider>
  );
};

export default App;
