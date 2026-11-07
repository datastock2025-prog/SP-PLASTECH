import React, { useState } from 'react';
import {
  Compass,
  TrendingUp,
  Activity,
  Package,
  Layers,
  Building,
  Truck,
  Ship,
  MapPin,
  ShieldAlert,
  Clock,
  CheckCircle2,
  Leaf,
  FileSpreadsheet,
  Settings,
  Shield,
  Search,
  ChevronRight,
  Sliders,
  DollarSign,
  AlertTriangle,
  Menu,
} from 'lucide-react';

const ScmControlTowerView = React.lazy(() => import('../components/ScmControlTowerView').then((m) => ({ default: m.ScmControlTowerView })));
const ScmDemandPlanningView = React.lazy(() => import('../components/ScmDemandPlanningView').then((m) => ({ default: m.ScmDemandPlanningView })));
const ScmSalesForecastView = React.lazy(() => import('../components/ScmSalesForecastView').then((m) => ({ default: m.ScmSalesForecastView })));
const ScmSopView = React.lazy(() => import('../components/ScmSopView').then((m) => ({ default: m.ScmSopView })));
const ScmInventoryPlanningView = React.lazy(() => import('../components/ScmInventoryPlanningView').then((m) => ({ default: m.ScmInventoryPlanningView })));
const ScmMrpView = React.lazy(() => import('../components/ScmMrpView').then((m) => ({ default: m.ScmMrpView })));
const ScmReplenishmentView = React.lazy(() => import('../components/ScmReplenishmentView').then((m) => ({ default: m.ScmReplenishmentView })));
const ScmSupplierCollaborationView = React.lazy(() => import('../components/ScmSupplierCollaborationView').then((m) => ({ default: m.ScmSupplierCollaborationView })));
const ScmInboundLogisticsView = React.lazy(() => import('../components/ScmInboundLogisticsView').then((m) => ({ default: m.ScmInboundLogisticsView })));
const ScmOutboundLogisticsView = React.lazy(() => import('../components/ScmOutboundLogisticsView').then((m) => ({ default: m.ScmOutboundLogisticsView })));
const ScmFreightTransportView = React.lazy(() => import('../components/ScmFreightTransportView').then((m) => ({ default: m.ScmFreightTransportView })));
const ScmTrackTraceView = React.lazy(() => import('../components/ScmTrackTraceView').then((m) => ({ default: m.ScmTrackTraceView })));
const ScmSupplierRiskView = React.lazy(() => import('../components/ScmSupplierRiskView').then((m) => ({ default: m.ScmSupplierRiskView })));
const ScmInventoryAgingView = React.lazy(() => import('../components/ScmInventoryAgingView').then((m) => ({ default: m.ScmInventoryAgingView })));
const ScmOrderTimelineView = React.lazy(() => import('../components/ScmOrderTimelineView').then((m) => ({ default: m.ScmOrderTimelineView })));
const ScmExceptionsView = React.lazy(() => import('../components/ScmExceptionsView').then((m) => ({ default: m.ScmExceptionsView })));
const ScmSustainabilityView = React.lazy(() => import('../components/ScmSustainabilityView').then((m) => ({ default: m.ScmSustainabilityView })));
const ScmReportsView = React.lazy(() => import('../components/ScmReportsView').then((m) => ({ default: m.ScmReportsView })));
const ScmSettingsView = React.lazy(() => import('../components/ScmSettingsView').then((m) => ({ default: m.ScmSettingsView })));
const ScmRbacView = React.lazy(() => import('../components/ScmRbacView').then((m) => ({ default: m.ScmRbacView })));

import { ItemMaster, BomMaster } from '@/src/types';

interface ScmViewsProps {
  activeSubView?: string;
  items?: ItemMaster[];
  boms?: BomMaster[];
  onNavigate: (view: string, param?: any) => void;
  showToast: (msg: string) => void;
}

interface ScmNavItem {
  id: string;
  label: string;
  icon: any;
  badge?: string;
}

interface ScmNavGroup {
  group: string;
  items: ScmNavItem[];
}

export const ScmViews: React.FC<ScmViewsProps> = ({
  activeSubView = 'scmControlTower',
  items = [],
  boms = [],
  onNavigate,
  showToast,
}) => {
  const [currentView, setCurrentView] = useState<string>(activeSubView);

  // Sync internal state if prop changes
  React.useEffect(() => {
    if (activeSubView) {
      setCurrentView(activeSubView);
    }
  }, [activeSubView]);

  const handleSubNavigate = (view: string, param?: any) => {
    setCurrentView(view);
    onNavigate(view, param);
  };

  const navGroups: ScmNavGroup[] = [
    {
      group: 'Command & Planning',
      items: [
        { id: 'scmControlTower', label: 'Control Tower', icon: Compass },
        { id: 'scmDemandPlanning', label: 'Demand Planning', icon: TrendingUp },
        { id: 'scmSalesForecast', label: 'Sales Forecast', icon: Activity },
        { id: 'scmSOP', label: 'S&OP Alignment', icon: Sliders },
        { id: 'scmMRP', label: 'MRP Workbench', icon: Layers },
      ],
    },
    {
      group: 'Inventory & Procurement',
      items: [
        { id: 'scmInventoryPlanning', label: 'Inventory Planning', icon: Package },
        { id: 'scmReplenishment', label: 'Replenishment Rules', icon: RefreshCwIcon },
        { id: 'scmInventoryAging', label: 'Aging & FEFO', icon: Clock },
        { id: 'scmSupplierCollaboration', label: 'Supplier Portal & ASN', icon: Building },
        { id: 'scmSupplierRisk', label: 'Supplier Risk', icon: ShieldAlert },
      ],
    },
    {
      group: 'Logistics & Execution',
      items: [
        { id: 'scmInboundLogistics', label: 'Inbound & Port Customs', icon: Ship },
        { id: 'scmOutboundLogistics', label: 'Outbound Milk Runs', icon: Truck },
        { id: 'scmFreight', label: 'Freight & TMS', icon: Truck },
        { id: 'scmTrackTrace', label: '360° Traceability', icon: MapPin },
        { id: 'scmOrderTimeline', label: '16-Stage Pipeline', icon: CheckCircle2 },
      ],
    },
    {
      group: 'Control & Intelligence',
      items: [
        { id: 'scmExceptions', label: 'Exceptions & CAPA', icon: AlertTriangle, badge: '4 Active' },
        { id: 'scmSustainability', label: 'Circular ESG', icon: Leaf },
        { id: 'scmReports', label: 'SCM Reports', icon: FileSpreadsheet },
        { id: 'scmSettings', label: 'Planning Policies', icon: Settings },
        { id: 'scmRbac', label: 'RBAC Security', icon: Shield },
      ],
    },
  ];

  return (
    <div className="space-y-4">
      {/* SCM Sub-Navigation Hub Bar */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center justify-between gap-2 overflow-x-auto pb-1 scrollbar-none text-xs">
          <div className="flex items-center gap-1.5 min-w-max">
            {navGroups.flatMap((g) => g.items).map((tab) => {
              const Icon = tab.icon;
              const isActive = currentView === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleSubNavigate(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold transition cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#14213D] text-white shadow-xs'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/60'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-[#0F8B8D]' : 'text-slate-500'}`} />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span className="px-1.5 py-0.2 bg-rose-500 text-white rounded-full text-[9px] font-mono">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Render Active View Component */}
      <div>
        {currentView === 'scmControlTower' && (
          <ScmControlTowerView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmDemandPlanning' && (
          <ScmDemandPlanningView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSalesForecast' && (
          <ScmSalesForecastView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSOP' && (
          <ScmSopView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmInventoryPlanning' && (
          <ScmInventoryPlanningView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {(currentView === 'scmMRP' || currentView === 'mrpRun') && (
          <ScmMrpView items={items} boms={boms} onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmReplenishment' && (
          <ScmReplenishmentView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSupplierCollaboration' && (
          <ScmSupplierCollaborationView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmInboundLogistics' && (
          <ScmInboundLogisticsView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmOutboundLogistics' && (
          <ScmOutboundLogisticsView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmFreight' && (
          <ScmFreightTransportView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmTrackTrace' && (
          <ScmTrackTraceView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSupplierRisk' && (
          <ScmSupplierRiskView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmInventoryAging' && (
          <ScmInventoryAgingView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmOrderTimeline' && (
          <ScmOrderTimelineView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmExceptions' && (
          <ScmExceptionsView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSustainability' && (
          <ScmSustainabilityView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmReports' && (
          <ScmReportsView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmSettings' && (
          <ScmSettingsView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
        {currentView === 'scmRbac' && (
          <ScmRbacView onNavigate={handleSubNavigate} showToast={showToast} />
        )}
      </div>
    </div>
  );
};

// Helper icon component
const RefreshCwIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
    <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
    <path d="M8 16H3v5" />
  </svg>
);

export { ScmViews as PlanningViews };
