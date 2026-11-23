// ============================================================================
// WAREHOUSE ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Warehouse module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Warehouse screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { WarehouseViews } from './screens/WarehouseViews';

export interface WarehouseRouteContentProps {
  /** The view to render (e.g. 'invDash', 'stockLedger', 'putaway'). */
  view: string;
  /** Route params (e.g. { code, id, page, pageSize, sortBy, sortOrder, q }). */
  params?: Record<string, any>;
}

/**
 * Views owned by the Warehouse module. MUST stay in sync with the module's
 * screen dispatcher (`WarehouseViews`). Any view NOT in this set is treated as
 * a cross-module jump and delegated to the legacy handler.
 */
const WAREHOUSE_VIEWS = new Set<string>([
  'invDash',
  'stockLedger',
  'stockList',
  'putaway',
  'pickPack',
  'cycleCount',
  'quarantine',
  'regrind',
  'subcontract',
  'stockTransfer',
  'warehouseLocations',
  'warehouseReports',
]);

const ROUTE_PATH = '/warehouse';

export const WarehouseRouteContent: React.FC<WarehouseRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: WAREHOUSE_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <WarehouseViews
        view={v}
        items={[]}
        pos={[]}
        subcontracts={[]}
        stockTxns={[]}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateItem={() => {}}
        onUpdatePO={() => {}}
        onCreatePO={() => {}}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
