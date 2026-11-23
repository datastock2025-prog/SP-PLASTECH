import React from 'react';

import type { RouteObject } from '../../shared/types/route';
import { LoginScreen as LoginScreenImpl } from './screens/LoginScreen';

export const AdminViews = React.lazy(() => import('./screens/AdminViews').then((m) => ({ default: m.AdminViews })));
// LoginScreen is imported EAGERLY (not React.lazy). It is the first screen every
// unauthenticated visitor sees, so code-splitting it only adds a network round-trip
// and â€” because the app shell keeps resolving other lazy chunks â€” causes the lazy
// boundary to re-suspend and REMOUNT the form, wiping the user's typed username and
// password mid-entry (observed: the username field reset to "" between fill and submit,
// so the form's `required` validation blocked submission and no sign-in request fired).
// A stable, eagerly-loaded login form is the correct production behaviour.
export const LoginScreen = LoginScreenImpl;
export const UserProfilePreferencesView = React.lazy(() =>
  import('./screens/UserProfilePreferencesView').then((m) => ({ default: m.UserProfilePreferencesView }))
);

export const identityRoutes: RouteObject[] = [
  {
    path: '/login',
    element: React.createElement(LoginScreen),
  },
  {
    path: '/admin/*',
    element: React.createElement(AdminViews),
  },
  {
    path: '/profile',
    element: React.createElement(UserProfilePreferencesView),
  },
];
