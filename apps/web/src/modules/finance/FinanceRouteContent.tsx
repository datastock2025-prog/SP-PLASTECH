// ============================================================================
// FINANCE ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Finance module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Finance screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { FinanceViews } from './screens/FinanceViews';

export interface FinanceRouteContentProps {
  /** The view to render (e.g. 'financeDash', 'chartOfAccounts', 'journalEntries'). */
  view: string;
  /** Route params (e.g. { code, id, page, pageSize, sortBy, sortOrder, q }). */
  params?: Record<string, any>;
}

/**
 * Views owned by the Finance module. MUST stay in sync with the module's screen
 * dispatcher (`FinanceViews`). Any view NOT in this set is treated as a
 * cross-module jump and delegated to the legacy handler.
 */
const FINANCE_VIEWS = new Set<string>([
  'financeDash',
  'chartOfAccounts',
  'accountDetail',
  'journalEntries',
  'journalEntryDetail',
  'apInvoices',
  'arInvoices',
  'invoiceDetail',
  'costCenters',
  'fixedAssets',
  'taxCompliance',
  'financeReportsHub',
  'finReports',
  'financialStatements',
  'financeSettings',
]);

const ROUTE_PATH = '/finance';

export const FinanceRouteContent: React.FC<FinanceRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: FINANCE_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <FinanceViews
        view={v}
        accounts={[]}
        journalEntries={[]}
        costCenters={[]}
        invoices={[]}
        customers={[]}
        purchaseOrders={[]}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateAccount={() => {}}
        onCreateAccount={() => {}}
        onCreateJE={() => {}}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
