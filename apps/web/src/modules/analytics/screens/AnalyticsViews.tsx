import React from 'react';
import {
  BarChart3,
  PieChart,
  ShieldAlert,
  Boxes,
  Truck,
  Leaf,
  Wrench,
  FileCode,
  FileSpreadsheet,
  Sparkles,
  Factory,
} from 'lucide-react';

// Cross-module report hubs are imported through each module's PUBLIC API (index.ts), never its internals.
const FinanceReportsHubView = React.lazy(() => import('../../finance').then((m) => ({ default: m.FinanceReportsHubView })));
const SalesReportsHubView = React.lazy(() => import('../../sales').then((m) => ({ default: m.SalesReportsHubView })));
const PurchaseReportsHubView = React.lazy(() => import('../../procurement').then((m) => ({ default: m.PurchaseReportsHubView })));
const ProductionReportsHubView = React.lazy(() => import('../../manufacturing').then((m) => ({ default: m.ProductionReportsHubView })));
const ModernAnalyticsDashboard = React.lazy(() => import('../components/ModernAnalyticsDashboard').then((m) => ({ default: m.ModernAnalyticsDashboard })));
const OeeAnalyticsView = React.lazy(() => import('../components/OeeAnalyticsView').then((m) => ({ default: m.OeeAnalyticsView })));
const QualityDefectReportsView = React.lazy(() => import('../components/QualityDefectReportsView').then((m) => ({ default: m.QualityDefectReportsView })));
const InventoryAgingView = React.lazy(() => import('../components/InventoryAgingView').then((m) => ({ default: m.InventoryAgingView })));
const ScmPerformanceView = React.lazy(() => import('../components/ScmPerformanceView').then((m) => ({ default: m.ScmPerformanceView })));
const EsgSustainabilityView = React.lazy(() => import('../components/EsgSustainabilityView').then((m) => ({ default: m.EsgSustainabilityView })));
const MaintenanceMtbfView = React.lazy(() => import('../components/MaintenanceMtbfView').then((m) => ({ default: m.MaintenanceMtbfView })));
const CustomDocumentBuilder = React.lazy(() => import('../components/CustomDocumentBuilder').then((m) => ({ default: m.CustomDocumentBuilder })));
const DocumentHubView = React.lazy(() => import('../../document-hub').then((m) => ({ default: m.DocumentHubView })));


interface AnalyticsViewsProps {
  currentView: string;
  viewParams?: any;
  onNavigate: (view: string, params?: any) => void;
  showToast: (message: string) => void;
}

export const AnalyticsViews: React.FC<AnalyticsViewsProps> = ({
  currentView,
  viewParams: _viewParams,
  onNavigate,
  showToast,
}) => {
  // TanStack Query SSOT (Rule 1 & Rule 3)



  const analyticsNavTabs = [
    { id: 'analyticsDash', label: 'Executive Dashboard', icon: BarChart3 },
    { id: 'documentHub', label: 'Document Hub & Reports', icon: FileSpreadsheet },
    { id: 'financeReportsHub', label: 'Finance Reports (56)', icon: FileSpreadsheet },
    { id: 'salesReportsHub', label: 'Sales Reports (27)', icon: Truck },
    { id: 'purchaseReportsHub', label: 'Purchase Reports (18)', icon: Boxes },
    { id: 'productionReportsHub', label: 'Production Reports (15)', icon: Factory },
    { id: 'oeeDash', label: 'OEE & Loss Pareto', icon: PieChart },
    { id: 'qualityReports', label: 'Quality & PPM', icon: ShieldAlert },
    { id: 'scmInventoryAging', label: 'Inventory Aging & SLOB', icon: Boxes },
    { id: 'scmReports', label: 'SCM & OTIF', icon: Truck },
    { id: 'scmSustainability', label: 'ESG & Carbon', icon: Leaf },
    { id: 'maintenanceReports', label: 'MTBF & MTTR', icon: Wrench },
    { id: 'customDocBuilder', label: 'Document Builder', icon: FileCode },
  ];

  return (
    <div className="space-y-4">
      {/* Top Module Navigation Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-sm flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
          <div className="flex items-center gap-2 pr-3 border-r border-slate-200 text-teal-800 font-bold text-xs uppercase tracking-wider">
            <Sparkles className="w-4 h-4 text-teal-600 animate-pulse" />
            <span>Document Intelligence</span>
          </div>

          {analyticsNavTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = currentView === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onNavigate(tab.id)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  isActive
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-500'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main View Container */}
      <div>
        {currentView === 'documentHub' && (
          <DocumentHubView onNavigate={onNavigate} showToast={showToast} />
        )}

        {currentView === 'analyticsDash' && (
          <ModernAnalyticsDashboard onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'oeeDash' && (
          <OeeAnalyticsView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'qualityReports' && (
          <QualityDefectReportsView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'scmInventoryAging' && (
          <InventoryAgingView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'scmReports' && (
          <ScmPerformanceView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSustainability' && (
          <EsgSustainabilityView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'maintenanceReports' && (
          <MaintenanceMtbfView onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'customDocBuilder' && (
          <CustomDocumentBuilder onNavigate={onNavigate} showToast={showToast} />
        )}
        {currentView === 'financeReportsHub' && (
          <FinanceReportsHubView onNavigate={onNavigate} />
        )}
        {currentView === 'salesReportsHub' && (
          <SalesReportsHubView onNavigate={onNavigate} />
        )}
        {currentView === 'purchaseReportsHub' && (
          <PurchaseReportsHubView onNavigate={onNavigate} />
        )}
        {currentView === 'productionReportsHub' && (
          <ProductionReportsHubView onNavigate={onNavigate} showToast={showToast} />
        )}
      </div>
    </div>
  );
};

export default AnalyticsViews;
