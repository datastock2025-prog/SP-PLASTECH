// ============================================================================
// ROW 11 STRANGLER — CRM ROUTE CONTENT
// SP-Plastech ERP — frontend/src/modules/crm/CrmRouteContent.tsx
// ----------------------------------------------------------------------------
// Direct-mount component for the CRM domain. Replaces the legacy
// <RoutedContent> -> ViewRouter -> useAppNavigation hop with a single
// module-owned component. Shared body lives in useModuleRouteContent (B4-008).
// ============================================================================
import React from 'react';

import { useModuleRouteContent } from '../../hooks/useModuleRouteContent';
import { CrmViews } from './routes';

export interface CrmRouteContentProps {
  view: string;
  params?: Record<string, any>;
}

// Views owned by the CRM domain (canonical ids + accepted aliases). Navigation
// to any of these stays inside the module (router.navigate); everything else
// falls through to the global nav.
const CRM_VIEWS = new Set<string>([
  'crmDashboard',
  'crm',
  'crmLeadList',
  'crmLeads',
  'leads',
  'crmLeadDetail',
  'crmOpportunityPipeline',
  'crmOpportunities',
  'crmOpps',
  'opportunities',
  'crmOpportunityDetail',
  'crmAccountList',
  'crmAccounts',
  'accounts',
  'crmContactList',
  'crmContacts',
  'contacts',
  'crmActivityManagement',
  'crmActivities',
  'activities',
  'crmInquiryCosting',
  'crmCosting',
  'costing',
  'crmQuotationManagement',
  'crmQuotes',
  'crmSampleRequest',
  'crmSamples',
  'sampleRequests',
  'crmComplaintManagement',
  'crmFeedback',
  'crmComplaints',
  'claims',
  'crmDocumentCenter',
  'crmDocs',
  'crmCustomerSegmentation',
  'crmSegmentation',
  'crmAnalyticsReports',
  'crmAnalytics',
  'crmReports',
]);

const ROUTE_PATH = '/crm';

export const CrmRouteContent: React.FC<CrmRouteContentProps> = ({ view, params }) =>
  useModuleRouteContent(view, params, {
    views: CRM_VIEWS,
    routePath: ROUTE_PATH,
    render: (v, p, onNavigate) => (
      <CrmViews currentView={v} viewParams={p} onNavigate={onNavigate} showToast={() => {}} />
    ),
  });
