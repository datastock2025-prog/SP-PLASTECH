import React, { Suspense } from 'react';
import { AuthUser } from '../types';
import { HomePage } from '../pages/Home';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { UnauthorizedScreen } from '../components/common/UnauthorizedScreen';
import { ModuleLoadingFallback } from '../components/common/ModuleLoadingFallback';
import { useUI } from '../shared/context/UIContext';

// Workspace & Utility Lazy Loaded Views
const PromptBuilder = React.lazy(() => import('../shared/components/PromptBuilder').then((m) => ({ default: m.PromptBuilder })));
const UserProfilePreferencesView = React.lazy(() => import('../components/profile/UserProfilePreferencesView').then((m) => ({ default: m.UserProfilePreferencesView })));
const WorkspaceTasksView = React.lazy(() => import('../modules/workspace/components/WorkspaceHomeTools').then((m) => ({ default: m.WorkspaceTasksView })));
const WorkspaceApprovalsView = React.lazy(() => import('../modules/workspace/components/WorkspaceHomeTools').then((m) => ({ default: m.WorkspaceApprovalsView })));
const WorkspaceNotificationsView = React.lazy(() => import('../modules/workspace/components/WorkspaceHomeTools').then((m) => ({ default: m.WorkspaceNotificationsView })));
const WorkspaceSavedViewsView = React.lazy(() => import('../modules/workspace/components/WorkspaceHomeTools').then((m) => ({ default: m.WorkspaceSavedViewsView })));
const WorkspaceRecentRecordsView = React.lazy(() => import('../modules/workspace/components/WorkspaceHomeTools').then((m) => ({ default: m.WorkspaceRecentRecordsView })));

// Domain-driven Lazy Loaded Views
const MasterDataViews = React.lazy(() => import('../modules/masterdata/screens/MasterDataViews').then((m) => ({ default: m.MasterDataViews })));
const EngineeringViews = React.lazy(() => import('../modules/engineering/screens/EngineeringViews').then((m) => ({ default: m.EngineeringViews })));
const ManufacturingViews = React.lazy(() => import('../modules/manufacturing/screens/ManufacturingViews').then((m) => ({ default: m.ManufacturingViews })));
const ProcurementViews = React.lazy(() => import('../modules/procurement/screens/ProcurementViews').then((m) => ({ default: m.ProcurementViews })));
const WarehouseViews = React.lazy(() => import('../modules/warehouse/screens/WarehouseViews').then((m) => ({ default: m.WarehouseViews })));
const SalesViews = React.lazy(() => import('../modules/sales/screens/SalesViews').then((m) => ({ default: m.SalesViews })));
const FinanceViews = React.lazy(() => import('../modules/finance/screens/FinanceViews').then((m) => ({ default: m.FinanceViews })));
const QualityViews = React.lazy(() => import('../modules/quality/screens/QualityViews').then((m) => ({ default: m.QualityViews })));
const MepViews = React.lazy(() => import('../modules/maintenance/screens/MaintenanceViews').then((m) => ({ default: m.MaintenanceViews })));
const HrViews = React.lazy(() => import('../modules/hr/screens/HrViews').then((m) => ({ default: m.HrViews })));
const ScmViews = React.lazy(() => import('../modules/planning/screens/PlanningViews').then((m) => ({ default: m.ScmViews })));
const CrmViews = React.lazy(() => import('../modules/crm/screens/CrmViews').then((m) => ({ default: m.CrmViews })));
const AdminViews = React.lazy(() => import('../modules/identity/screens/AdminViews').then((m) => ({ default: m.AdminViews })));
const AnalyticsViews = React.lazy(() => import('../modules/analytics/screens/AnalyticsViews').then((m) => ({ default: m.AnalyticsViews })));
const ReactArchitectureGuide = React.lazy(() => import('../components/ReactArchitectureGuide').then((m) => ({ default: m.ReactArchitectureGuide })));

export interface ViewRouterProps {
  currentView: string;
  viewParams: any;
  currentUser: AuthUser | null;
  onNavigate: (view: string, param?: any, isNavTraversing?: boolean | string) => void;
  onSwitchUser?: () => void;
  openDrawer?: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer?: () => void;
  openConfirm?: (title: string, message: string, onConfirm: () => void) => void;
  showToast?: (msg: string) => void;
  isAuthorized?: boolean;
}

export const ViewRouter: React.FC<ViewRouterProps> = ({
  currentView,
  viewParams,
  currentUser,
  onNavigate,
  onSwitchUser,
  openDrawer: propOpenDrawer,
  closeDrawer: propCloseDrawer,
  openConfirm: propOpenConfirm,
  showToast: propShowToast,
  isAuthorized = true,
}) => {
  const ui = useUI();
  const openDrawer = propOpenDrawer ?? ui.openDrawer;
  const closeDrawer = propCloseDrawer ?? ui.closeDrawer;
  const openConfirm = propOpenConfirm ?? ui.openConfirm;
  const showToast = propShowToast ?? ui.showToast;

  // Domain Group Membership Checks
  const isEngineering = [
    'engineeringDash', 'bomDash', 'bomList', 'bomDetail', 'bomBuilder', 'bomTree',
    'recipeFormula', 'ecrList', 'ecoList', 'bomCompare', 'bomVersions', 'whereUsed',
    'approvalWorkflow', 'bomImport', 'routingList',
  ].includes(currentView);

  const isMasterData = ['itemList', 'itemDetail', 'machineList', 'items'].includes(currentView);

  const isManufacturing = [
    'mfgDash', 'machineSchedule', 'woList', 'woDetail', 'jitBoard', 'prodEntryGrid',
    'shopFloor', 'changeover', 'scrapDowntime', 'genealogy', 'reportsHub', 'mfgSettings',
    'operatorHistory', 'materialIssuing', 'moldTooling', 'createWoGrid',
    'rgMaterialEntry', 'regrindMaterialEntry',
  ].includes(currentView);

  const isProcurement = [
    'procurementDash', 'procurementHub', 'procurement', 'procDashboard',
    'supplierList', 'suppliers', 'supplierDetail', 'supplierScorecard',
    'supplierScorecards', 'supplierRisk', 'supplierRiskCompliance', 'procRiskCompliance',
    'supplierContracts', 'contracts', 'supplierPriceList', 'supplierPriceLists',
    'purchaseReqList', 'prList', 'purchaseReqForm', 'prDetail', 'prCreate',
    'rfqList', 'rfqs', 'rfqCompare', 'rfqComparison', 'poList', 'pos',
    'poDetail', 'poPrint', 'poApprovals', 'procApprovals', 'procApprovalQueue',
    'grnList', 'goodsReceiptNotes', 'vendorInvoices', 'invoiceMatching',
    'vendorDebitNotes', 'procurementReportsHub', 'purchaseReportsHub', 'vendorScorecards',
  ].includes(currentView);

  const isWarehouse = [
    'invDash', 'stockList', 'binMap', 'putaway', 'picking', 'stockTransfer',
    'stockTransfers', 'transferDashboard', 'cycleCount', 'quarantine',
    'regrindScrap', 'subcontractList', 'subcontractDetail', 'scanner', 'labelPrint',
  ].includes(currentView);

  const isSales = [
    'salesDash', 'customerList', 'customerDetail', 'quoteList', 'quoteDetail',
    'soList', 'soDetail', 'shipmentList', 'customerPricing', 'rmaList', 'rmaDetail',
    'salesForecast', 'soDashboard', 'soWizard', 'monthlyPlanOrders', 'dailyQuickEntry',
    'monthlyReconciliation', 'deliverySchedule', 'deliveryChallans', 'createChallan',
    'gatePass', 'eWayBillMgmt', 'complianceDashboard', 'pricingMgmt', 'creditControl',
    'contractList', 'orderTracking', 'salesReportsHub',
  ].includes(currentView);

  const isFinance = [
    'financeDash', 'chartOfAccounts', 'journalEntries', 'jeDetail', 'arAging',
    'apAging', 'costingEngine', 'taxEngine', 'budgetList', 'finReports',
    'assetRegister', 'fixedAssets', 'financialStatements', 'taxWorkbench',
    'gstWorkbench', 'financeReportsHub', 'jeList', 'coaList',
  ].includes(currentView);

  const isQuality = [
    'qualityDash', 'inspectionList', 'inspectionDetail', 'qcExecution',
    'ncrList', 'ncrDetail', 'capaList', 'capaDetail', 'qcoaList', 'qcoaDetail', 'spcAnalysis',
  ].includes(currentView);

  const isMep = [
    'maintenanceDash', 'machineHealth', 'workOrderList', 'scheduleList',
    'toolingList', 'sparePartsList', 'breakdownReport',
  ].includes(currentView);

  const isHr = [
    'hrCommandCenter', 'hrOrgStructure', 'hrEmployeeList', 'hrEmployeeDetail',
    'hrOnboarding', 'hrAttendance', 'hrShiftRoster', 'hrLeaveOvertime',
    'hrSkillsTraining', 'hrSafetyPpe', 'hrPayroll', 'hrCompliance', 'hrReports',
  ].includes(currentView) || currentView.startsWith('hr');

  const isScm = (currentView.startsWith('scm') && !['scmInventoryAging', 'scmSustainability', 'scmReports'].includes(currentView)) || [
    'mrpRun', 'scmControlTower', 'scmDemandPlanning', 'scmSalesForecast', 'scmSOP',
    'scmInventoryPlanning', 'scmMRP', 'scmReplenishment', 'scmSupplierCollaboration',
    'scmInboundLogistics', 'scmOutboundLogistics', 'scmFreight', 'scmTrackTrace',
    'scmSupplierRisk', 'scmOrderTimeline', 'scmExceptions', 'scmSettings', 'scmRbac',
  ].includes(currentView);

  const isCrm = currentView.startsWith('crm');
  const isAdmin = currentView.startsWith('admin');
  const isAnalytics = [
    'analyticsDash', 'documentHub', 'oeeDash', 'qualityReports',
    'scmInventoryAging', 'scmReports', 'scmSustainability',
    'maintenanceReports', 'customDocBuilder',
  ].includes(currentView);

  if (!isAuthorized) {
    return (
      <UnauthorizedScreen
        currentView={currentView}
        currentUser={currentUser}
        onNavigate={onNavigate}
        onSwitchUser={onSwitchUser}
      />
    );
  }

  return (
    <ErrorBoundary key={currentView}>
      <Suspense fallback={<ModuleLoadingFallback moduleName={currentView} />}>
        {/* Workspace Root Home */}
        {currentView === 'home' && (
          <HomePage
            onNavigate={onNavigate}
            openArchitectureGuide={() => onNavigate('architectureGuide')}
            currentUser={currentUser}
          />
        )}

        {/* Workspace Common Views */}
        {currentView === 'tasks' && (
          <WorkspaceTasksView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'approvals' && (
          <WorkspaceApprovalsView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'notifications' && (
          <WorkspaceNotificationsView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'savedViews' && (
          <WorkspaceSavedViewsView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'recentRecords' && (
          <WorkspaceRecentRecordsView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'architectureGuide' && (
          <ReactArchitectureGuide />
        )}

        {(currentView === 'aiPromptBuilder' || currentView === 'promptBuilder' || currentView === 'aiAssistant') && (
          <div className="max-w-5xl mx-auto space-y-6 pb-12">
            <PromptBuilder
              onSubmitPrompt={(values) => {
                showToast(`AI Prompt compiled for ${(values?.domainContext || 'Context').toUpperCase()}!`);
              }}
            />
          </div>
        )}

        {(currentView === 'myProfile' || currentView === 'userProfile' || currentView === 'profilePreferences' || currentView === 'userPreferences') && (
          <UserProfilePreferencesView
            currentUser={currentUser}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}

        {/* Modular Domain Route Mounts */}
        {isEngineering && (
          <EngineeringViews
            view={currentView}
            items={[]}
            boms={[]}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateBom={() => {}}
            onDeleteBom={() => {}}
            onCreateBom={() => {}}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isMasterData && (
          <MasterDataViews
            view={currentView}
            items={[]}
            boms={[]}
            machines={[]}
            currentUser={currentUser}
            selectedCode={viewParams.code}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateItem={() => {}}
            onDeleteItem={() => {}}
            onCreateItem={() => {}}
            onUpdateBom={() => {}}
            onDeleteBom={() => {}}
            onCreateBom={() => {}}
            onUpdateMachine={() => {}}
            onDeleteMachine={() => {}}
            onCreateMachine={() => {}}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isManufacturing && (
          <ManufacturingViews
            view={currentView}
            viewParams={viewParams}
            workOrders={[]}
            items={[]}
            machines={[]}
            boms={[]}
            stockTxns={[]}
            currentUser={currentUser}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateWO={() => {}}
            onCreateWO={() => {}}
            onDeleteWO={() => {}}
            onIssueMaterial={(woId, itemCode, qty) => {
              showToast(`Issued ${qty} KG of ${itemCode} to ${woId}`);
            }}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isProcurement && (
          <ProcurementViews
            view={currentView}
            viewParams={viewParams}
            items={[]}
            currentUser={currentUser}
            onUpdateItem={() => {}}
            onNavigate={onNavigate}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isWarehouse && (
          <WarehouseViews
            view={currentView}
            items={[]}
            pos={[]}
            subcontracts={[]}
            stockTxns={[]}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateItem={() => {}}
            onUpdatePO={() => {}}
            onCreatePO={() => {}}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isSales && (
          <SalesViews
            view={currentView}
            sos={[]}
            quotes={[]}
            customers={[]}
            rmas={[]}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateSO={() => {}}
            onCreateSO={() => {}}
            onUpdateQuote={() => {}}
            onCreateQuote={() => {}}
            onUpdateRMA={() => {}}
            onCreateRMA={() => {}}
            onUpdateCustomer={() => {}}
            onCreateCustomer={() => {}}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isFinance && (
          <FinanceViews
            view={currentView}
            accounts={[]}
            journalEntries={[]}
            costCenters={[]}
            invoices={[]}
            customers={[]}
            purchaseOrders={[]}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateAccount={() => {}}
            onCreateAccount={() => {}}
            onCreateJE={() => {}}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isQuality && (
          <QualityViews
            view={currentView}
            inspectionPlans={[]}
            ncrs={[]}
            capas={[]}
            coas={[]}
            items={[]}
            workOrders={[]}
            selectedId={viewParams.id}
            onNavigate={onNavigate}
            onUpdateNCR={() => {}}
            onCreateNCR={() => {}}
            onUpdateCAPA={() => {}}
            onCreateCAPA={() => {}}
            onUpdateCOA={() => {}}
            onCreateCOA={() => {}}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
          />
        )}

        {isMep && (
          <MepViews
            currentView={currentView}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}

        {isHr && (
          <HrViews
            currentView={currentView}
            viewParams={viewParams}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}

        {isScm && (
          <ScmViews
            activeSubView={currentView}
            items={[]}
            boms={[]}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}

        {isCrm && (
          <CrmViews
            currentView={currentView}
            viewParams={viewParams}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}

        {isAdmin && (
          <AdminViews
            currentView={currentView}
            viewParams={viewParams}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}

        {isAnalytics && (
          <AnalyticsViews
            currentView={currentView}
            viewParams={viewParams}
            onNavigate={onNavigate}
            showToast={showToast}
          />
        )}
      </Suspense>
    </ErrorBoundary>
  );
};

export default ViewRouter;

