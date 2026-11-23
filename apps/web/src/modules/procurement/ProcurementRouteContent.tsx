// ============================================================================
// PROCUREMENT ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Procurement module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Procurement screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { ProcurementViews } from './screens/ProcurementViews';

export interface ProcurementRouteContentProps {
  /** The view to render (e.g. 'poList', 'supplierList', 'purchaseReqList'). */
  view: string;
  /** Route params (e.g. { code, id, page, pageSize, sortBy, sortOrder, q }). */
  params?: Record<string, any>;
}

/**
 * Views owned by the Procurement module. MUST stay in sync with the module's
 * screen dispatcher (`ProcurementViews`). Any view NOT in this set is treated
 * as a cross-module jump and delegated to the legacy handler.
 */
const PROCUREMENT_VIEWS = new Set<string>([
  'procurementDash',
  'poList',
  'poDetail',
  'poApprovals',
  'supplierList',
  'supplierDetail',
  'purchaseReqList',
  'purchaseReqDetail',
  'rfqList',
  'rfqDetail',
  'grnList',
  'grnDetail',
  'supplierInvoiceList',
  'mrpSuggestions',
  'purchaseReportsHub',
  'procurementReports',
  'procurementSettings',
]);

const ROUTE_PATH = '/procurement';

export const ProcurementRouteContent: React.FC<ProcurementRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: PROCUREMENT_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate, currentUser) => (
      <ProcurementViews
        view={v}
        viewParams={p}
        items={[]}
        currentUser={currentUser}
        onUpdateItem={() => {}}
        onNavigate={onNavigate}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
