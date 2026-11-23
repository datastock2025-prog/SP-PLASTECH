// ============================================================================
// ROW 11 STRANGLER — SCM ROUTE CONTENT
// SP-Plastech ERP — frontend/src/modules/planning/ScmRouteContent.tsx
// ----------------------------------------------------------------------------
// Direct-mount component for the SCM (Supply Chain Planning) domain. Replaces
// the legacy <RoutedContent> -> ViewRouter -> useAppNavigation hop with a
// single module-owned component. Shared body lives in useModuleRouteContent
// (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { ScmViews } from './screens/PlanningViews';

export interface ScmRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

// Views owned by the SCM domain. Navigation to any of these stays inside the
// module (router.navigate); everything else falls through to the global nav.
const SCM_VIEWS = new Set<string>([
  'scmControlTower',
  'scmDemandPlanning',
  'scmSalesForecast',
  'scmSOP',
  'scmMRP',
  'scmInventoryPlanning',
  'scmReplenishment',
  'scmInventoryAging',
  'scmSupplierCollaboration',
  'scmSupplierRisk',
  'scmInboundLogistics',
  'scmOutboundLogistics',
  'scmFreight',
  'scmTrackTrace',
  'scmOrderTimeline',
  'scmExceptions',
  'scmSustainability',
  'scmReports',
  'scmSettings',
  'scmRbac',
]);

const ROUTE_PATH = '/scm';

export const ScmRouteContent: React.FC<ScmRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: SCM_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, _p, onNavigate) => (
      <ScmViews activeSubView={v} items={[]} boms={[]} onNavigate={onNavigate} showToast={() => {}} />
    ),
  });
