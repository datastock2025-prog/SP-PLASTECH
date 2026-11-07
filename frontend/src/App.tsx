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
  // `isLoading` covers the cold case (no cached session). `isFetching` covers the
  // warm case: `useMe` seeds `initialData` from the cached session, so on a
  // refresh with a stale cache `isLoading` is already false while a background
  // refetch is in flight — holding on `isFetching` prevents the cached shell from
  // painting and then being replaced by the refetched result.
  const probePending = meQuery.isLoading || (meQuery.isFetching && !meQuery.isFetchedAfterMount);
  const showBootLoader = useDelayedFlag(probePending, 400);

  const userAbility = useMemo(() => buildAbilityFromRules(me?.abilityRules), [me?.abilityRules]);
  const currentUser = useMemo<AuthUser | null>(
    () => (me && !me.mustChangePassword ? mapMeToAuthUser(me) : null),
    [me],
  );

  const nav = useAppNavigation();

  useIdlePreload(currentUser);
  useAppVersionCheck();

  const handlePlantChange = (plantId: string) => {
    if (!currentUser || !me) return;
    selectContextMutation.mutate({ plantId, shift: me.activeShift ?? 'General' });
  };

  const handleLogout = () => logoutMutation.mutate(undefined, { onSettled: () => window.location.reload() });

  // Boot gate: hold the first paint until the session probe settles. This is the
  // ONLY place that decides between the app shell and the login screen, so the
  // decision is made exactly once per refresh (no intermediate screen).
  if (probePending) {
    // Fast probes resolve before the grace period and never show a loader.
    if (!showBootLoader) return <div className="min-h-screen w-full bg-[#020617]" />;
    return (
      <div className="min-h-screen w-full bg-[#020617] flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-600 border-t-slate-200" />
      </div>
    );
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
