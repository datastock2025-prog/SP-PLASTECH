// ============================================================================
// ROW 11 STRANGLER — MEP ROUTE CONTENT
// SP-Plastech ERP — frontend/src/modules/mep/MepRouteContent.tsx
// ----------------------------------------------------------------------------
// Direct-mount component for the MEP domain. Replaces the legacy
// <RoutedContent> -> ViewRouter -> useAppNavigation hop with a single
// module-owned component. Shared body lives in useModuleRouteContent (B4-008).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { MepViews } from './index';

export interface MepRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

// Views owned by the MEP domain. Navigation to any of these stays inside the
// module (router.navigate); everything else falls through to the global nav.
const MEP_VIEWS = new Set<string>([
  'mepDash',
  'mepMechanical',
  'mepElectrical',
  'mepPlumbing',
  'mepHvac',
  'mepWorkOrders',
]);

const ROUTE_PATH = '/mep';

export const MepRouteContent: React.FC<MepRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: MEP_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <MepViews currentView={v} viewParams={p} onNavigate={onNavigate} showToast={() => {}} />
    ),
  });
