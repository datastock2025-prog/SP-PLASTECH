// ============================================================================
// QUALITY ROUTE CONTENT — Row 11 strangler, Step 1 (per-module).
// ============================================================================
// Mounts the Quality module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Quality screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { QualityViews } from './screens/QualityViews';

export interface QualityRouteContentProps {
  /** The view to render (e.g. 'qualityDash', 'ncrList', 'capaList'). */
  view: string;
  /** Route params (e.g. { code, id, page, pageSize, sortBy, sortOrder, q }). */
  params?: Record<string, any>;
}

/**
 * Views owned by the Quality module. MUST stay in sync with the module's screen
 * dispatcher (`QualityViews`). Any view NOT in this set is treated as a
 * cross-module jump and delegated to the legacy handler.
 */
const QUALITY_VIEWS = new Set<string>([
  'qualityDash',
  'inspectionPlans',
  'inspectionPlanDetail',
  'qcInspection',
  'ncrList',
  'ncrDetail',
  'capaList',
  'capaDetail',
  'coaList',
  'coaDetail',
  'wipInventory',
  'qualityReports',
  'qualitySettings',
]);

const ROUTE_PATH = '/quality';

export const QualityRouteContent: React.FC<QualityRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: QUALITY_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <QualityViews
        view={v}
        inspectionPlans={[]}
        ncrs={[]}
        capas={[]}
        coas={[]}
        items={[]}
        workOrders={[]}
        selectedId={p?.id}
        onNavigate={onNavigate}
        onUpdateNCR={() => {}}
        onCreateNCR={() => {}}
        onUpdateCAPA={() => {}}
        onCreateCAPA={() => {}}
        onUpdateCOA={() => {}}
        onCreateCOA={() => {}}
        openDrawer={() => {}}
        closeDrawer={() => {}}
        openConfirm={() => {}}
        showToast={() => {}}
      />
    ),
  });
