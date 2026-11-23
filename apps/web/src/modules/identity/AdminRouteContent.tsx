// ============================================================================
// AdminRouteContent — Row 11 strangler, Step 1
// ----------------------------------------------------------------------------
// Mounts the Admin module's OWN screen directly, dropping the legacy
// <RoutedContent> -> <ViewRouter> -> useAppNavigation hop. The tab store is a
// projection of the router location, so once this component owns the route the
// Admin screens appear as tabs without any in-memory navigation state.
// Shared body lives in useModuleRouteContent (B4-008 consolidation).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { AdminViews } from './routes';

// Canonical + alias Admin view ids (mirrors the switch in AdminViews.tsx).
const ADMIN_VIEWS = new Set<string>([
  'adminGlobalSearchConfig',
  'adminMultiContextSecurity',
  'adminMultiContextRbac',
  'adminRbacSecurity',
  'adminUserGroups',
  'adminApprovalWorkflowConfig',
  'adminWorkflowsConfig',
  'adminCompanySettings',
  'adminOrganizationSettings',
  'adminPlantSettings',
  'adminBranchSettings',
  'adminPlantBranches',
  'adminPlants',
  'adminWarehouseLocations',
  'adminLocationCodes',
  'adminMachines',
  'adminWorkCenters',
  'adminMachineSettings',
  'adminMachineWorkCenters',
  'adminShifts',
  'adminCalendarSettings',
  'adminShiftCalendar',
  'adminReasonCodes',
  'adminReasonCodeSetup',
  'adminMasterData',
  'adminMasterDataManagement',
  'adminTransportMaster',
  'adminTransporters',
  'adminTransporterMaster',
  'adminDocumentSettings',
  'adminDocumentManagement',
  'adminLoginSecurityAudit',
  'adminSecurityAudit',
  'adminIntegrationsConfig',
  'adminIntegrationManagement',
  'adminDataImportExport',
  'adminImportExportCenter',
  'adminBackupRetentionPrivacy',
  'adminDataPrivacy',
  'adminLicense',
  'adminSubscriptionSettings',
  'adminDashboard',
  'adminUsers',
  'adminRoles',
  'adminWorkspaceRbac',
  'adminWorkspaceVisibility',
  'adminNumbering',
  'adminNumberSequences',
  'adminWorkflows',
  'adminSecurity',
  'adminAuditLogs',
  'adminIntegrations',
  'adminBackups',
  'adminNotifications',
  'adminNotificationRules',
  'adminCustomFields',
  'adminSystemParameters',
  'adminQuickActionsConfig',
]);

const ROUTE_PATH = '/admin';

export interface AdminRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

export const AdminRouteContent: React.FC<AdminRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: ADMIN_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <AdminViews currentView={v} viewParams={p} onNavigate={onNavigate} showToast={() => {}} />
    ),
  });
