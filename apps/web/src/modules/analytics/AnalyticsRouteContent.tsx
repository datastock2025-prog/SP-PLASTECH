// ============================================================================
// AnalyticsRouteContent — Row 11 strangler, Step 1
// ----------------------------------------------------------------------------
// Mounts the Analytics module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Analytics screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { AnalyticsViews } from './routes';

// Analytics view ids (mirrors the nav tabs + view switch in AnalyticsViews.tsx).
const ANALYTICS_VIEWS = new Set<string>([
  'analyticsDash',
  'documentHub',
  'financeReportsHub',
  'salesReportsHub',
  'purchaseReportsHub',
  'productionReportsHub',
  'oeeDash',
  'qualityReports',
  'scmInventoryAging',
  'scmReports',
  'scmSustainability',
  'maintenanceReports',
  'customDocBuilder',
]);

const ROUTE_PATH = '/analytics';

export interface AnalyticsRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

export const AnalyticsRouteContent: React.FC<AnalyticsRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: ANALYTICS_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <AnalyticsViews currentView={v} viewParams={p} onNavigate={onNavigate} showToast={() => {}} />
    ),
  });
