// ============================================================================
// ROW 11 STRANGLER — HR ROUTE CONTENT
// SP-Plastech ERP — frontend/src/modules/hr/HrRouteContent.tsx
// ----------------------------------------------------------------------------
// Direct-mount component for the HR domain. Replaces the legacy
// <RoutedContent> -> ViewRouter -> useAppNavigation hop with a single
// module-owned component. Shared body lives in useModuleRouteContent (B4-008).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { HrViews } from './routes';

export interface HrRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

// Views owned by the HR domain. Navigation to any of these stays inside the
// module (router.navigate); everything else falls through to the global nav.
const HR_VIEWS = new Set<string>([
  'hrCommandCenter',
  'hrOrgStructure',
  'hrEmployeeList',
  'hrEmployeeDetail',
  'hrOnboarding',
  'hrAttendance',
  'hrShiftRoster',
  'hrLeaveOvertime',
  'hrSkillsTraining',
  'hrSafetyPpe',
  'hrPayroll',
  'hrCompliance',
  'hrReports',
]);

const ROUTE_PATH = '/hr';

export const HrRouteContent: React.FC<HrRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: HR_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <HrViews currentView={v} viewParams={p} onNavigate={onNavigate} showToast={() => {}} />
    ),
  });
