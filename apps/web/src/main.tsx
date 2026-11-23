import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { QueryProvider } from './shared/providers/QueryProvider';
import { SecurityErrorBoundary, AuthProvider, TenantProvider } from './security';
import { router } from './routes/router';
import { installChunkRecovery } from './shared/utils/versionCheck';
import './index.css';

// §1H Layer 3 (P2): install the loop-guarded stale-chunk recovery BEFORE the
// first render, so a tab left open across a deploy recovers instead of crashing.
installChunkRecovery();

// Row 11 completion — the TanStack Router is the SINGLE navigation spine. The
// app shell (<App />) is now the root route component (see router.tsx), so the
// router renders the whole app: shell + matched child route. There is no second
// in-memory nav engine mounted alongside it, so there is no boot race and the
// URL is the one source of truth. The router is mounted INSIDE the providers so
// the shell + every route read the same context (bootstrap query, auth, tenant).
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SecurityErrorBoundary>
      <QueryProvider>
        <AuthProvider>
          <TenantProvider>
            <RouterProvider router={router} />
          </TenantProvider>
        </AuthProvider>
      </QueryProvider>
    </SecurityErrorBoundary>
  </StrictMode>,
);
