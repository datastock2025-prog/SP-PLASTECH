// ============================================================================
// ROOT ORCHESTRATOR LAYER
// SP-PLASTECH ERP — frontend/src/App.tsx (< 100 lines)
// ============================================================================

import React, { useMemo } from 'react';
import { Outlet } from '@tanstack/react-router';
import { AppLayout } from './layouts/AppLayout';
import { AuthLayout } from './shared/layouts/AuthLayout';
import { RequireAuth, AuthContext } from './shared/components/RequireAuth';
import { LoginScreen } from './modules/auth';
import { getBreadcrumbs } from './data/breadcrumbMap';
import { useBootstrap, useLogout, useSelectContext } from './modules/identity/useIdentity';
import { mapMeToAuthUser } from './modules/identity/mapMe';
import { useRouterNavigation } from './hooks/useRouterNavigation';
import { useIdlePreload } from './hooks/useIdlePreload';
import { useAppVersionCheck } from './hooks/useAppVersionCheck';
import { useModuleDataPrefetch } from './hooks/useModuleDataPrefetch';
import { UIProvider } from './shared/context/UIContext';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { NetworkStatusBanner } from './components/NetworkStatusBanner';
import { AuthUser } from './types';

export const App: React.FC = () => {
  // BFF bootstrap: one round-trip hydrates me + preferences + plants + security
  // policy and seeds every downstream cache. Replaces the separate useMe() probe
  // so the shell no longer fires 4-5 boot requests.
  const bootstrapQuery = useBootstrap();
  const logoutMutation = useLogout();
  const selectContextMutation = useSelectContext();
  const me = bootstrapQuery.data?.me ?? null;

  // No boot gate. The app paints immediately: the login screen while the
  // session probe (`/me`) is in flight, or the app shell once the user is
  // known. We never hold a blank frame — a slow or unreachable backend must
  // never leave the user staring at a white screen. The probe, module chunk
  // and data all resolve in the background and the UI updates in place.
  const currentUser = useMemo<AuthUser | null>(
    () => (me && !me.mustChangePassword ? mapMeToAuthUser(me) : null),
    [me],
  );

  // Row 11 completion — the TanStack Router location is the single source of
  // truth. `useRouterNavigation` mirrors the legacy hook's shape but derives the
  // active view from the URL and navigates via `router.navigate`, so the shell
  // needs no changes and there is no second in-memory nav spine to race it.
  const nav = useRouterNavigation();

  // Data warm-up: the module chunk alone is not enough — the Item Master screen
  // also needs its catalog data (rows + KPI summary) before it can render the
  // final screen. We prefetch the default first-page query (which hydrates both
  // the grid rows and the KPI stats cache in one BFF round-trip) as soon as the
  // user is known, so the grid paints with data on its first frame instead of
  // showing a skeleton and then repainting.
  useModuleDataPrefetch(currentUser ? nav.currentView : null, currentUser);

  useIdlePreload(currentUser);
  useAppVersionCheck();

  const handlePlantChange = (plantId: string) => {
    if (!currentUser || !me) return;
    selectContextMutation.mutate({ plantId, shift: me.activeShift ?? 'General' });
  };

  const handleLogout = () => logoutMutation.mutate(undefined, { onSettled: () => window.location.reload() });

  // Unauthenticated screen paint — the login screen renders immediately while
  // the session probe is still in flight. No blank frame, no gate.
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
            {/* Row 11 completion — the matched child route renders here. The
                router owns the content region; the shell (sidebar/header) is
                this component. No <ViewRouter> hop, no in-memory nav spine. */}
            <Outlet />
          </AppLayout>
          {/* §1H Layer 3 (P2): live open-tab update notification. */}
          <AppUpdateBanner />
          {/* §1I Rule #22 (P1): global online/offline status banner. */}
          <NetworkStatusBanner />
        </UIProvider>
      </RequireAuth>
    </AuthContext.Provider>
  );
};

export default App;
