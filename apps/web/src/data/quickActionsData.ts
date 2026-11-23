export interface QuickActionItem {
  id: string;
  name: string;
  module: string;
  category: 'Production' | 'Sales' | 'Procurement' | 'Warehouse' | 'Quality' | 'Maintenance' | 'HR' | 'Finance' | 'Admin' | 'General';
  description: string;
  iconName: string;
  shortcut?: string;
  openBehavior: 'Modal' | 'Drawer' | 'Full Page' | 'External Link';
  permissionRequired: string;
  isActive: boolean;
  isDefaultPinned: boolean;
  sortOrder: number;
  formType: 'workOrder' | 'purchaseReq' | 'maintenanceReq' | 'ncr' | 'downtime' | 'receiveGoods' | 'issueMaterial' | 'salesOrder' | 'inspection' | 'checkStock' | 'trackBatch' | 'custom';
  allowedRoles: string[];
}

// Rule #14 (Single Source of Truth): quick actions are configured by an admin
// and loaded from the live API. No fabricated defaults are shipped here — the
// array is kept empty for type/back-compat only.
export const INITIAL_QUICK_ACTIONS: QuickActionItem[] = [];

export interface QuickActionUsageAudit {
  id: string;
  actionId: string;
  actionName: string;
  module: string;
  userName: string;
  userRole: string;
  plantId: string;
  timestamp: string;
  durationSec: number;
  status: 'SUCCESS' | 'FAILED' | 'CANCELLED';
  triggerSource: 'Top bar' | 'Command palette' | 'Dashboard' | 'Module toolbar' | 'Mobile FAB';
  recordId?: string;
  notes?: string;
}

// Rule #14: usage audit logs come from the live audit trail, never a fixture.
export const SAMPLE_QA_AUDIT_LOGS: QuickActionUsageAudit[] = [];
