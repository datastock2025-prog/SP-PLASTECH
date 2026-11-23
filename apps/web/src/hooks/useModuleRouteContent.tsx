// ============================================================================
// useModuleRouteContent — Row 11 strangler, shared factory (B4-008)
// ----------------------------------------------------------------------------
// Every module's `*RouteContent.tsx` was a ~100-line copy of the same logic:
// bootstrap -> ability -> tab-store sync -> cross-module fallback nav -> auth
// gate -> mount the module's own screen. This hook is the single source of that
// logic; each module file is now a thin config call (Ponytail: one place, not 14).
// ============================================================================
import React from 'react';
import { useLocation, useNavigate } from '@tanstack/react-router';

import { useBootstrap } from '../modules/identity/useIdentity';
import { buildAbilityFromRules } from '../modules/identity/ability';
import { mapMeToAuthUser } from '../modules/identity/mapMe';
import { useRouterNavigation } from './useRouterNavigation';
import { isViewAuthorized } from '../security/viewAuthorization';
import { useTabStore } from '../shared/stores/tabStore';

export interface ModuleRouteContentConfig {
  /** View ids owned by this module (in-module jumps stay on this route). */
  views: ReadonlySet<string>;
  /** The module's single parameterised route path, e.g. `/analytics`. */
  routePath: string;
  /** Renders the module's own screen for the active view. */
  render: (
    view: string,
    params: Record<string, any> | undefined,
    onNavigate: ModuleNavigate,
    currentUser: ReturnType<typeof mapMeToAuthUser> | null,
  ) => React.ReactNode;
}

export type ModuleNavigate = (
  nextView: string,
  param?: any,
  isNavTraversing?: boolean | string,
) => void;

/**
 * Shared body for every `*RouteContent` component. Returns the element to render
 * (the module screen, or the permission-denied notice).
 */
export function useModuleRouteContent(
  view: string,
  params: Record<string, any> | undefined,
  config: ModuleRouteContentConfig,
): React.ReactNode {
  const bootstrapQuery = useBootstrap();
  const me = bootstrapQuery.data?.me ?? null;
  const currentUser = React.useMemo(
    () => (me && !me.mustChangePassword ? mapMeToAuthUser(me) : null),
    [me],
  );
  const ability = React.useMemo(() => buildAbilityFromRules(me?.abilityRules), [me?.abilityRules]);

  // Fallback navigation ONLY for cross-module jumps (views outside this module).
  const nav = useRouterNavigation();
  // CIRC-003: use the router's `useNavigate()` hook instead of importing the
  // `router` singleton. Importing the singleton created a cycle
  // (router -> *RouteContent -> this hook -> router); the hook is the correct
  // React-idiomatic way to navigate and breaks the edge.
  const navigate = useNavigate();

  const location = useLocation();
  const syncFromLocation = useTabStore((s) => s.syncFromLocation);
  React.useEffect(() => {
    syncFromLocation(location.pathname, location.searchStr, view);
  }, [location.pathname, location.searchStr, view, syncFromLocation]);

  const { views, routePath, render } = config;
  const handleNavigate = React.useCallback<ModuleNavigate>(
    (nextView, param, isNavTraversing) => {
      if (views.has(nextView)) {
        const code = typeof param === 'string' ? param : param?.code;
        const id = typeof param === 'string' ? param : param?.id;
        void navigate({ to: routePath, search: { view: nextView, code, id } } as any);
        return;
      }
      nav.handleNavigate(nextView, param, Boolean(isNavTraversing));
    },
    [nav, navigate, views, routePath],
  );

  const isAuthorized = React.useMemo(
    () => isViewAuthorized(ability, currentUser, view),
    [ability, currentUser, view],
  );

  if (!isAuthorized) {
    return (
      <div className="p-8 text-center text-sm text-[#6B6B6B]">
        You do not have permission to view this screen.
      </div>
    );
  }

  return render(view, params, handleNavigate, currentUser);
}
