// ============================================================================
// PRODUCTION SCHEDULING CONTROL TOWER — routes
// apps/web/src/modules/production-scheduling/routes.tsx
//
// The module exposes lazy screens + a route array (same shape as every other
// module, §1G Rule #6). The showcase route is dev-only.
//
// Phase 2 routes:
//   /production-scheduling/kiosk          — QR scan → machine-bound kiosk (no login)
//   /production-scheduling/kiosk/:token   — deep-link from a scanned QR
//   /production-scheduling/_showcase      — design-system proof page (dev)
//
// Phase 3 routes:
//   /production-scheduling/pulse          — Mobile Pulse Home (Screen 2, default landing)
//   /production-scheduling/machines       — Machine Finder + Detail (Screen 3)
// ============================================================================
import React from 'react';

import type { RouteObject } from '../../shared/types/route';

export const ProductionSchedulingViews = React.lazy(() =>
  import('./screens/ComponentShowcase').then((m) => ({ default: m.ComponentShowcase }))
);

export const KioskViews = React.lazy(() =>
  import('./screens/KioskScreen').then((m) => ({ default: m.KioskScreen }))
);

export const PulseHomeView = React.lazy(() =>
  import('./screens/PulseHome').then((m) => ({ default: m.PulseHome }))
);

export const MachineFinderView = React.lazy(() =>
  import('./screens/MachineFinder').then((m) => ({ default: m.MachineFinder }))
);

export const ShiftChecklistView = React.lazy(() =>
  import('./screens/ShiftChecklist').then((m) => ({ default: m.ShiftChecklist }))
);

export const StagingApprovalQueueView = React.lazy(() =>
  import('./screens/StagingApprovalQueue').then((m) => ({ default: m.StagingApprovalQueue }))
);

export const SalesDemandPoolView = React.lazy(() =>
  import('./screens/SalesDemandPool').then((m) => ({ default: m.SalesDemandPool }))
);

export const RmStoreView = React.lazy(() =>
  import('./screens/RmStore').then((m) => ({ default: m.RmStore }))
);

export const PlanningConvergenceView = React.lazy(() =>
  import('./screens/PlanningConvergence').then((m) => ({ default: m.PlanningConvergence }))
);

export const ControlTowerView = React.lazy(() =>
  import('./screens/ControlTower').then((m) => ({ default: m.ControlTower }))
);

export const BulkGridView = React.lazy(() =>
  import('./screens/BulkGrid').then((m) => ({ default: m.BulkGrid }))
);

export const IssueDetailView = React.lazy(() =>
  import('./screens/IssueDetail').then((m) => ({ default: m.IssueDetail }))
);

export const AdminQrView = React.lazy(() =>
  import('./screens/AdminQr').then((m) => ({ default: m.AdminQr }))
);

export const productionSchedulingRoutes: RouteObject[] = [
  {
    path: '/production-scheduling/pulse',
    element: React.createElement(PulseHomeView),
  },
  {
    path: '/production-scheduling/machines',
    element: React.createElement(MachineFinderView),
  },
  {
    path: '/production-scheduling/checklist',
    element: React.createElement(ShiftChecklistView),
  },
  {
    path: '/production-scheduling/staging',
    element: React.createElement(StagingApprovalQueueView),
  },
  {
    path: '/production-scheduling/orders',
    element: React.createElement(SalesDemandPoolView),
  },
  {
    path: '/production-scheduling/rm-store',
    element: React.createElement(RmStoreView),
  },
  {
    path: '/production-scheduling/planning',
    element: React.createElement(PlanningConvergenceView),
  },
  {
    path: '/production-scheduling/control-tower',
    element: React.createElement(ControlTowerView),
  },
  {
    path: '/production-scheduling/bulk-grid',
    element: React.createElement(BulkGridView),
  },
  {
    path: '/production-scheduling/issues/:issueId',
    element: React.createElement(IssueDetailView),
  },
  {
    path: '/production-scheduling/admin',
    element: React.createElement(AdminQrView),
  },
  {
    path: '/production-scheduling/kiosk',
    element: React.createElement(KioskViews),
  },
  {
    path: '/production-scheduling/kiosk/:token',
    element: React.createElement(KioskViews),
  },
  {
    path: '/production-scheduling/_showcase',
    element: React.createElement(ProductionSchedulingViews),
  },
];
