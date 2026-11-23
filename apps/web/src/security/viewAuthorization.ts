// ============================================================================
// RBAC VIEW AUTHORIZATION GUARD
// SP-PLASTECH ERP — frontend/src/security/viewAuthorization.ts
// ============================================================================

import { AuthUser } from '../types';
import { getSubjectForView } from '../modules/identity/ability';
import { workspaceRbacService, normalizeRoleKey } from '../services/workspaceRbacService';

const UNIVERSAL_VIEWS = new Set([
  'home', 'tasks', 'approvals', 'notifications', 'savedViews',
  'recentRecords', 'architectureGuide', 'aiPromptBuilder', 'promptBuilder',
  'aiAssistant', 'myProfile', 'userProfile', 'profilePreferences',
  'userPreferences', 'analyticsDash', 'financeReportsHub',
  'salesReportsHub', 'purchaseReportsHub', 'productionReportsHub', 'prdReportsHub', 'reportsHub',
]);

const DETAIL_TO_PARENT_MAP: Record<string, string> = {
  itemDetail: 'itemList',
  bomDetail: 'bomList',
  woDetail: 'woList',
  soDetail: 'soList',
  soWizard: 'soList',
  poDetail: 'poList',
  prDetail: 'purchaseReqList',
  ncrDetail: 'ncrList',
  customerDetail: 'customerList',
  supplierDetail: 'supplierList',
  quoteDetail: 'quoteList',
  jeDetail: 'jeList',
  accountDetail: 'coaList',
  machineDetail: 'machineList',
  capaDetail: 'capaList',
  coaDetail: 'qcoaList',
  qcoaDetail: 'qcoaList',
  inspectionPlanDetail: 'inspectionPlanList',
  inspectionDetail: 'inspectionPlanList',
  storeQcCheck: 'wipStoreQc',
  wipQcInspection: 'wipStoreQc',
  quarantineHold: 'quarantine',
  qualityHolds: 'qualityDash',
  rmaDetail: 'rmaList',
};

export function isViewAuthorized(
  userAbility: any,
  currentUser: AuthUser | null,
  view: string
): boolean {
  if (userAbility?.can?.('manage', 'all')) return true;
  if (UNIVERSAL_VIEWS.has(view)) return true;

  const req = getSubjectForView(view);
  if (req && !userAbility?.can?.(req.action, req.subject)) {
    return false;
  }

  const canonicalRole = currentUser ? normalizeRoleKey(currentUser.role || currentUser.roleType) : 'admin';
  if (canonicalRole === 'admin') return true;

  if (workspaceRbacService.isScreenVisible(canonicalRole, view)) return true;

  const parentView = DETAIL_TO_PARENT_MAP[view];
  if (parentView && workspaceRbacService.isScreenVisible(canonicalRole, parentView)) {
    return true;
  }
  return false;
}

