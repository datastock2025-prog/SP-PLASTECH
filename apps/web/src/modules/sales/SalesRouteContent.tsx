// ============================================================================
// SALES ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Sales module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Sales screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { SalesViews } from './screens/SalesViews';

export interface SalesRouteContentProps {
  /** The view to render (e.g. 'soList', 'soDetail', 'customerList', 'quoteList'). */
  view: string;
  /** Route params (e.g. { code, id, page, pageSize, sortBy, sortOrder, q }). */
  params?: Record<string, any>;
}

/**
 * Views owned by the Sales module. MUST stay in sync with the module's screen
 * dispatcher (`SalesViews`). Any view NOT in this set is treated as a
 * cross-module jump and delegated to the legacy handler.
 */
const SALES_VIEWS = new Set<string>([
  'salesDash',
  'soList',
  'soDetail',
  'soConfirm',
  'quoteList',
  'quoteDetail',
  'customerList',
  'customerDetail',
  'pricingMatrix',
  'deliverySchedule',
  'creditControl',
  'billingStatus',
  'rmaList',
  'orderTracking',
  'backordersForecasts',
  'contractList',
  'salesReportsHub',
  'dispatchDash',
  'deliveryChallans',
  'createChallan',
  'challanDetail',
  'gatePass',
  'ewayBill',
  'einvoice',
  'complianceExceptions',
  'soDashboard',
  'soWizard',
  'monthlyPlanOrders',
  'dailyQuickEntry',
  'monthlyDailyReconciliation',
]);

const ROUTE_PATH = '/sales';

export const SalesRouteContent: React.FC<SalesRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: SALES_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <SalesViews
        view={v}
        sos={[]}
        quotes={[]}
        customers={[]}
        rmas={[]}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateSO={() => {}}
        onCreateSO={() => {}}
        onUpdateQuote={() => {}}
        onCreateQuote={() => {}}
        onUpdateRMA={() => {}}
        onCreateRMA={() => {}}
        onUpdateCustomer={() => {}}
        onCreateCustomer={() => {}}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
