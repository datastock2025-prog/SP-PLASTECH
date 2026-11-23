// ============================================================================
// MANUFACTURING ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Manufacturing module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Manufacturing screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { ManufacturingViews } from './screens/ManufacturingViews';

export interface ManufacturingRouteContentProps {
  /** The view to render (e.g. 'mfgDash', 'workOrderList', 'mrpRun'). */
  view: string;
  /** Route params (e.g. { code, id, page, pageSize, sortBy, sortOrder, q }). */
  params?: Record<string, any>;
}

/**
 * Views owned by the Manufacturing module. MUST stay in sync with the module's
 * screen dispatcher (`ManufacturingViews`). Any view NOT in this set is treated
 * as a cross-module jump and delegated to the legacy handler.
 */
const MANUFACTURING_VIEWS = new Set<string>([
  'mfgDash',
  'workOrderList',
  'workOrderDetail',
  'workOrderWizard',
  'mrpRun',
  'mrpSuggestions',
  'productionEntry',
  'productionSchedule',
  'shopFloor',
  'molds',
  'downtime',
  'maintenanceSchedule',
  'breakdownTickets',
  'mfgReports',
  'mfgSettings',
]);

const ROUTE_PATH = '/manufacturing';

export const ManufacturingRouteContent: React.FC<ManufacturingRouteContentProps> = ({
  view,
  params,
}) =>
  useModuleRouteContent(view, params, {
    views: MANUFACTURING_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate, currentUser) => (
      <ManufacturingViews
        view={v}
        viewParams={p}
        workOrders={[]}
        items={[]}
        machines={[]}
        boms={[]}
        stockTxns={[]}
        currentUser={currentUser}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateWO={() => {}}
        onCreateWO={() => {}}
        onDeleteWO={() => {}}
        onIssueMaterial={() => {}}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
