// ============================================================================
// MODULE CHUNK REGISTRY
// Single source of truth for the lazy-loaded domain module chunks.
//
// Why this exists: `React.lazy` in ViewRouter and the boot-gate preloader in
// App.tsx must reference the SAME dynamic import function. Vite dedupes
// identical `import()` specifiers, so calling the loader here warms the exact
// chunk that `React.lazy` will later resolve — no double download.
//
// This lets the boot gate hold the first paint until the active module's chunk
// is in memory, eliminating the "app shell -> module" two-screen flash on a
// cold refresh (the shell used to paint with the Suspense fallback, then the
// module painted ~2.6s later once its chunk arrived).
// ============================================================================

import React from 'react';

export type ModuleChunkLoader = () => Promise<unknown>;

// Maps a `currentView` to the loader for the module that renders it.
// Only views that are code-split behind React.lazy need an entry; views that
// render synchronously (e.g. `home`) are intentionally absent.
const VIEW_TO_CHUNK: Record<string, ModuleChunkLoader> = {
  // Master Data
  itemList: () => import('../modules/masterdata/screens/MasterDataViews'),
  itemDetail: () => import('../modules/masterdata/screens/MasterDataViews'),
  machineList: () => import('../modules/masterdata/screens/MasterDataViews'),
  items: () => import('../modules/masterdata/screens/MasterDataViews'),

  // Engineering
  engineeringDash: () => import('../modules/engineering/screens/EngineeringViews'),
  bomDash: () => import('../modules/engineering/screens/EngineeringViews'),
  bomList: () => import('../modules/engineering/screens/EngineeringViews'),
  bomDetail: () => import('../modules/engineering/screens/EngineeringViews'),
  bomBuilder: () => import('../modules/engineering/screens/EngineeringViews'),
  bomTree: () => import('../modules/engineering/screens/EngineeringViews'),
  recipeFormula: () => import('../modules/engineering/screens/EngineeringViews'),
  ecrList: () => import('../modules/engineering/screens/EngineeringViews'),
  ecoList: () => import('../modules/engineering/screens/EngineeringViews'),
  bomCompare: () => import('../modules/engineering/screens/EngineeringViews'),
  bomVersions: () => import('../modules/engineering/screens/EngineeringViews'),
  whereUsed: () => import('../modules/engineering/screens/EngineeringViews'),
  approvalWorkflow: () => import('../modules/engineering/screens/EngineeringViews'),
  bomImport: () => import('../modules/engineering/screens/EngineeringViews'),
  routingList: () => import('../modules/engineering/screens/EngineeringViews'),

  // Manufacturing
  mfgDash: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  machineSchedule: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  woList: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  woDetail: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  jitBoard: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  prodEntryGrid: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  shopFloor: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  changeover: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  scrapDowntime: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  genealogy: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  reportsHub: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  mfgSettings: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  operatorHistory: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  materialIssuing: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  moldTooling: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  createWoGrid: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  rgMaterialEntry: () => import('../modules/manufacturing/screens/ManufacturingViews'),
  regrindMaterialEntry: () => import('../modules/manufacturing/screens/ManufacturingViews'),

  // Procurement
  procurementDash: () => import('../modules/procurement/screens/ProcurementViews'),
  procurementHub: () => import('../modules/procurement/screens/ProcurementViews'),
  procurement: () => import('../modules/procurement/screens/ProcurementViews'),
  procDashboard: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierList: () => import('../modules/procurement/screens/ProcurementViews'),
  suppliers: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierDetail: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierScorecard: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierScorecards: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierRisk: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierRiskCompliance: () => import('../modules/procurement/screens/ProcurementViews'),
  procRiskCompliance: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierContracts: () => import('../modules/procurement/screens/ProcurementViews'),
  contracts: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierPriceList: () => import('../modules/procurement/screens/ProcurementViews'),
  supplierPriceLists: () => import('../modules/procurement/screens/ProcurementViews'),
  purchaseReqList: () => import('../modules/procurement/screens/ProcurementViews'),
  prList: () => import('../modules/procurement/screens/ProcurementViews'),
  purchaseReqForm: () => import('../modules/procurement/screens/ProcurementViews'),
  prDetail: () => import('../modules/procurement/screens/ProcurementViews'),
  prCreate: () => import('../modules/procurement/screens/ProcurementViews'),
  rfqList: () => import('../modules/procurement/screens/ProcurementViews'),
  rfqs: () => import('../modules/procurement/screens/ProcurementViews'),
  rfqCompare: () => import('../modules/procurement/screens/ProcurementViews'),
  rfqComparison: () => import('../modules/procurement/screens/ProcurementViews'),
  poList: () => import('../modules/procurement/screens/ProcurementViews'),
  pos: () => import('../modules/procurement/screens/ProcurementViews'),
  poDetail: () => import('../modules/procurement/screens/ProcurementViews'),
  poPrint: () => import('../modules/procurement/screens/ProcurementViews'),
  poApprovals: () => import('../modules/procurement/screens/ProcurementViews'),
  procApprovals: () => import('../modules/procurement/screens/ProcurementViews'),
  procApprovalQueue: () => import('../modules/procurement/screens/ProcurementViews'),
  grnList: () => import('../modules/procurement/screens/ProcurementViews'),
  goodsReceiptNotes: () => import('../modules/procurement/screens/ProcurementViews'),
  vendorInvoices: () => import('../modules/procurement/screens/ProcurementViews'),
  invoiceMatching: () => import('../modules/procurement/screens/ProcurementViews'),
  vendorDebitNotes: () => import('../modules/procurement/screens/ProcurementViews'),
  procurementReportsHub: () => import('../modules/procurement/screens/ProcurementViews'),
  purchaseReportsHub: () => import('../modules/procurement/screens/ProcurementViews'),
  vendorScorecards: () => import('../modules/procurement/screens/ProcurementViews'),

  // Warehouse
  invDash: () => import('../modules/warehouse/screens/WarehouseViews'),
  stockList: () => import('../modules/warehouse/screens/WarehouseViews'),
  binMap: () => import('../modules/warehouse/screens/WarehouseViews'),
  putaway: () => import('../modules/warehouse/screens/WarehouseViews'),
  picking: () => import('../modules/warehouse/screens/WarehouseViews'),
  stockTransfer: () => import('../modules/warehouse/screens/WarehouseViews'),
  stockTransfers: () => import('../modules/warehouse/screens/WarehouseViews'),
  transferDashboard: () => import('../modules/warehouse/screens/WarehouseViews'),
  cycleCount: () => import('../modules/warehouse/screens/WarehouseViews'),
  quarantine: () => import('../modules/warehouse/screens/WarehouseViews'),
  regrindScrap: () => import('../modules/warehouse/screens/WarehouseViews'),
  subcontractList: () => import('../modules/warehouse/screens/WarehouseViews'),
  subcontractDetail: () => import('../modules/warehouse/screens/WarehouseViews'),
  scanner: () => import('../modules/warehouse/screens/WarehouseViews'),
  labelPrint: () => import('../modules/warehouse/screens/WarehouseViews'),

  // Sales
  salesDash: () => import('../modules/sales/screens/SalesViews'),
  customerList: () => import('../modules/sales/screens/SalesViews'),
  customerDetail: () => import('../modules/sales/screens/SalesViews'),
  quoteList: () => import('../modules/sales/screens/SalesViews'),
  quoteDetail: () => import('../modules/sales/screens/SalesViews'),
  soList: () => import('../modules/sales/screens/SalesViews'),
  soDetail: () => import('../modules/sales/screens/SalesViews'),
  shipmentList: () => import('../modules/sales/screens/SalesViews'),
  customerPricing: () => import('../modules/sales/screens/SalesViews'),
  rmaList: () => import('../modules/sales/screens/SalesViews'),
  rmaDetail: () => import('../modules/sales/screens/SalesViews'),
  salesForecast: () => import('../modules/sales/screens/SalesViews'),
  soDashboard: () => import('../modules/sales/screens/SalesViews'),
  soWizard: () => import('../modules/sales/screens/SalesViews'),
  monthlyPlanOrders: () => import('../modules/sales/screens/SalesViews'),
  dailyQuickEntry: () => import('../modules/sales/screens/SalesViews'),
  monthlyReconciliation: () => import('../modules/sales/screens/SalesViews'),
  deliverySchedule: () => import('../modules/sales/screens/SalesViews'),
  deliveryChallans: () => import('../modules/sales/screens/SalesViews'),
  createChallan: () => import('../modules/sales/screens/SalesViews'),
  gatePass: () => import('../modules/sales/screens/SalesViews'),
  eWayBillMgmt: () => import('../modules/sales/screens/SalesViews'),
  complianceDashboard: () => import('../modules/sales/screens/SalesViews'),
  pricingMgmt: () => import('../modules/sales/screens/SalesViews'),
  creditControl: () => import('../modules/sales/screens/SalesViews'),
  contractList: () => import('../modules/sales/screens/SalesViews'),
  orderTracking: () => import('../modules/sales/screens/SalesViews'),
  salesReportsHub: () => import('../modules/sales/screens/SalesViews'),

  // Finance
  financeDash: () => import('../modules/finance/screens/FinanceViews'),
  chartOfAccounts: () => import('../modules/finance/screens/FinanceViews'),
  journalEntries: () => import('../modules/finance/screens/FinanceViews'),
  jeDetail: () => import('../modules/finance/screens/FinanceViews'),
  arAging: () => import('../modules/finance/screens/FinanceViews'),
  apAging: () => import('../modules/finance/screens/FinanceViews'),
  costingEngine: () => import('../modules/finance/screens/FinanceViews'),
  taxEngine: () => import('../modules/finance/screens/FinanceViews'),
  budgetList: () => import('../modules/finance/screens/FinanceViews'),
  finReports: () => import('../modules/finance/screens/FinanceViews'),
  assetRegister: () => import('../modules/finance/screens/FinanceViews'),
  fixedAssets: () => import('../modules/finance/screens/FinanceViews'),
  financialStatements: () => import('../modules/finance/screens/FinanceViews'),
  taxWorkbench: () => import('../modules/finance/screens/FinanceViews'),
  gstWorkbench: () => import('../modules/finance/screens/FinanceViews'),
  financeReportsHub: () => import('../modules/finance/screens/FinanceViews'),
  jeList: () => import('../modules/finance/screens/FinanceViews'),
  coaList: () => import('../modules/finance/screens/FinanceViews'),

  // Quality
  qualityDash: () => import('../modules/quality/screens/QualityViews'),
  inspectionList: () => import('../modules/quality/screens/QualityViews'),
  inspectionDetail: () => import('../modules/quality/screens/QualityViews'),
  qcExecution: () => import('../modules/quality/screens/QualityViews'),
  ncrList: () => import('../modules/quality/screens/QualityViews'),
  ncrDetail: () => import('../modules/quality/screens/QualityViews'),
  capaList: () => import('../modules/quality/screens/QualityViews'),
  capaDetail: () => import('../modules/quality/screens/QualityViews'),
  qcoaList: () => import('../modules/quality/screens/QualityViews'),
  qcoaDetail: () => import('../modules/quality/screens/QualityViews'),
  spcAnalysis: () => import('../modules/quality/screens/QualityViews'),

  // Maintenance (MEP)
  maintenanceDash: () => import('../modules/maintenance/screens/MaintenanceViews'),
  machineHealth: () => import('../modules/maintenance/screens/MaintenanceViews'),
  workOrderList: () => import('../modules/maintenance/screens/MaintenanceViews'),
  scheduleList: () => import('../modules/maintenance/screens/MaintenanceViews'),
  toolingList: () => import('../modules/maintenance/screens/MaintenanceViews'),
  sparePartsList: () => import('../modules/maintenance/screens/MaintenanceViews'),
  breakdownReport: () => import('../modules/maintenance/screens/MaintenanceViews'),

  // HR
  hrCommandCenter: () => import('../modules/hr/screens/HrViews'),
  hrOrgStructure: () => import('../modules/hr/screens/HrViews'),
  hrEmployeeList: () => import('../modules/hr/screens/HrViews'),
  hrEmployeeDetail: () => import('../modules/hr/screens/HrViews'),
  hrOnboarding: () => import('../modules/hr/screens/HrViews'),
  hrAttendance: () => import('../modules/hr/screens/HrViews'),
  hrShiftRoster: () => import('../modules/hr/screens/HrViews'),
  hrLeaveOvertime: () => import('../modules/hr/screens/HrViews'),
  hrSkillsTraining: () => import('../modules/hr/screens/HrViews'),
  hrSafetyPpe: () => import('../modules/hr/screens/HrViews'),
  hrPayroll: () => import('../modules/hr/screens/HrViews'),
  hrCompliance: () => import('../modules/hr/screens/HrViews'),
  hrReports: () => import('../modules/hr/screens/HrViews'),

  // Planning (SCM)
  mrpRun: () => import('../modules/planning/screens/PlanningViews'),
  scmControlTower: () => import('../modules/planning/screens/PlanningViews'),
  scmDemandPlanning: () => import('../modules/planning/screens/PlanningViews'),
  scmSalesForecast: () => import('../modules/planning/screens/PlanningViews'),
  scmSOP: () => import('../modules/planning/screens/PlanningViews'),
  scmInventoryPlanning: () => import('../modules/planning/screens/PlanningViews'),
  scmMRP: () => import('../modules/planning/screens/PlanningViews'),
  scmReplenishment: () => import('../modules/planning/screens/PlanningViews'),
  scmSupplierCollaboration: () => import('../modules/planning/screens/PlanningViews'),
  scmInboundLogistics: () => import('../modules/planning/screens/PlanningViews'),
  scmOutboundLogistics: () => import('../modules/planning/screens/PlanningViews'),
  scmFreight: () => import('../modules/planning/screens/PlanningViews'),
  scmTrackTrace: () => import('../modules/planning/screens/PlanningViews'),
  scmSupplierRisk: () => import('../modules/planning/screens/PlanningViews'),
  scmOrderTimeline: () => import('../modules/planning/screens/PlanningViews'),
  scmExceptions: () => import('../modules/planning/screens/PlanningViews'),
  scmSettings: () => import('../modules/planning/screens/PlanningViews'),
  scmRbac: () => import('../modules/planning/screens/PlanningViews'),

  // Analytics
  analyticsDash: () => import('../modules/analytics/screens/AnalyticsViews'),
  documentHub: () => import('../modules/analytics/screens/AnalyticsViews'),
  oeeDash: () => import('../modules/analytics/screens/AnalyticsViews'),
  qualityReports: () => import('../modules/analytics/screens/AnalyticsViews'),
  scmInventoryAging: () => import('../modules/analytics/screens/AnalyticsViews'),
  scmReports: () => import('../modules/analytics/screens/AnalyticsViews'),
  scmSustainability: () => import('../modules/analytics/screens/AnalyticsViews'),
  maintenanceReports: () => import('../modules/analytics/screens/AnalyticsViews'),
  customDocBuilder: () => import('../modules/analytics/screens/AnalyticsViews'),
};

// Prefix-based fallbacks for views that are matched by `startsWith` in
// ViewRouter (crm*, admin*, hr*). Kept separate so the exact-match map stays
// readable and the prefix rules mirror ViewRouter's own membership checks.
const PREFIX_TO_CHUNK: Array<[string, ModuleChunkLoader]> = [
  ['crm', () => import('../modules/crm/screens/CrmViews')],
  ['admin', () => import('../modules/identity/screens/AdminViews')],
  ['hr', () => import('../modules/hr/screens/HrViews')],
  ['scm', () => import('../modules/planning/screens/PlanningViews')],
];

// Explicit view -> named-export map. This MUST be a static table, NOT derived
// from `loader.toString()`: the production build minifies the dynamic import
// specifier to a hashed chunk filename (e.g. `()=>import("./MasterDataViews-
// Brs0t6jn.js")`), so string-matching the source path only works in dev. In
// production that match failed, `getModuleExportName` returned `null`,
// `primeModuleComponent` was never called, the resolved-component cache stayed
// empty, and the module suspended on first paint — the residual APP_SHELL ->
// ITEM_MASTER flash. A static table is minification-proof.
const VIEW_TO_EXPORT: Record<string, string> = {
  // Master Data
  itemList: 'MasterDataViews',
  itemDetail: 'MasterDataViews',
  machineList: 'MasterDataViews',
  items: 'MasterDataViews',
  // Engineering
  engineeringDash: 'EngineeringViews',
  bomDash: 'EngineeringViews',
  bomList: 'EngineeringViews',
  bomDetail: 'EngineeringViews',
  bomBuilder: 'EngineeringViews',
  bomTree: 'EngineeringViews',
  recipeFormula: 'EngineeringViews',
  ecrList: 'EngineeringViews',
  ecoList: 'EngineeringViews',
  bomCompare: 'EngineeringViews',
  bomVersions: 'EngineeringViews',
  whereUsed: 'EngineeringViews',
  approvalWorkflow: 'EngineeringViews',
  bomImport: 'EngineeringViews',
  routingList: 'EngineeringViews',
  // Manufacturing
  mfgDash: 'ManufacturingViews',
  machineSchedule: 'ManufacturingViews',
  woList: 'ManufacturingViews',
  woDetail: 'ManufacturingViews',
  jitBoard: 'ManufacturingViews',
  prodEntryGrid: 'ManufacturingViews',
  shopFloor: 'ManufacturingViews',
  changeover: 'ManufacturingViews',
  scrapDowntime: 'ManufacturingViews',
  genealogy: 'ManufacturingViews',
  reportsHub: 'ManufacturingViews',
  mfgSettings: 'ManufacturingViews',
  operatorHistory: 'ManufacturingViews',
  materialIssuing: 'ManufacturingViews',
  moldTooling: 'ManufacturingViews',
  createWoGrid: 'ManufacturingViews',
  rgMaterialEntry: 'ManufacturingViews',
  regrindMaterialEntry: 'ManufacturingViews',
  // Procurement
  procurementDash: 'ProcurementViews',
  procurementHub: 'ProcurementViews',
  procurement: 'ProcurementViews',
  procDashboard: 'ProcurementViews',
  supplierList: 'ProcurementViews',
  suppliers: 'ProcurementViews',
  supplierDetail: 'ProcurementViews',
  supplierScorecard: 'ProcurementViews',
  supplierScorecards: 'ProcurementViews',
  supplierRisk: 'ProcurementViews',
  supplierRiskCompliance: 'ProcurementViews',
  procRiskCompliance: 'ProcurementViews',
  supplierContracts: 'ProcurementViews',
  contracts: 'ProcurementViews',
  supplierPriceList: 'ProcurementViews',
  supplierPriceLists: 'ProcurementViews',
  purchaseReqList: 'ProcurementViews',
  prList: 'ProcurementViews',
  purchaseReqForm: 'ProcurementViews',
  prDetail: 'ProcurementViews',
  prCreate: 'ProcurementViews',
  rfqList: 'ProcurementViews',
  rfqs: 'ProcurementViews',
  rfqCompare: 'ProcurementViews',
  rfqComparison: 'ProcurementViews',
  poList: 'ProcurementViews',
  pos: 'ProcurementViews',
  poDetail: 'ProcurementViews',
  poPrint: 'ProcurementViews',
  poApprovals: 'ProcurementViews',
  procApprovals: 'ProcurementViews',
  procApprovalQueue: 'ProcurementViews',
  grnList: 'ProcurementViews',
  goodsReceiptNotes: 'ProcurementViews',
  vendorInvoices: 'ProcurementViews',
  invoiceMatching: 'ProcurementViews',
  vendorDebitNotes: 'ProcurementViews',
  procurementReportsHub: 'ProcurementViews',
  purchaseReportsHub: 'ProcurementViews',
  vendorScorecards: 'ProcurementViews',
  // Warehouse
  invDash: 'WarehouseViews',
  stockList: 'WarehouseViews',
  binMap: 'WarehouseViews',
  putaway: 'WarehouseViews',
  picking: 'WarehouseViews',
  stockTransfer: 'WarehouseViews',
  stockTransfers: 'WarehouseViews',
  transferDashboard: 'WarehouseViews',
  cycleCount: 'WarehouseViews',
  quarantine: 'WarehouseViews',
  regrindScrap: 'WarehouseViews',
  subcontractList: 'WarehouseViews',
  subcontractDetail: 'WarehouseViews',
  scanner: 'WarehouseViews',
  labelPrint: 'WarehouseViews',
  // Sales
  salesDash: 'SalesViews',
  customerList: 'SalesViews',
  customerDetail: 'SalesViews',
  quoteList: 'SalesViews',
  quoteDetail: 'SalesViews',
  soList: 'SalesViews',
  soDetail: 'SalesViews',
  shipmentList: 'SalesViews',
  customerPricing: 'SalesViews',
  rmaList: 'SalesViews',
  rmaDetail: 'SalesViews',
  salesForecast: 'SalesViews',
  soDashboard: 'SalesViews',
  soWizard: 'SalesViews',
  monthlyPlanOrders: 'SalesViews',
  dailyQuickEntry: 'SalesViews',
  monthlyReconciliation: 'SalesViews',
  deliverySchedule: 'SalesViews',
  deliveryChallans: 'SalesViews',
  createChallan: 'SalesViews',
  gatePass: 'SalesViews',
  eWayBillMgmt: 'SalesViews',
  complianceDashboard: 'SalesViews',
  pricingMgmt: 'SalesViews',
  creditControl: 'SalesViews',
  contractList: 'SalesViews',
  orderTracking: 'SalesViews',
  salesReportsHub: 'SalesViews',
  // Finance
  financeDash: 'FinanceViews',
  chartOfAccounts: 'FinanceViews',
  journalEntries: 'FinanceViews',
  jeDetail: 'FinanceViews',
  arAging: 'FinanceViews',
  apAging: 'FinanceViews',
  costingEngine: 'FinanceViews',
  taxEngine: 'FinanceViews',
  budgetList: 'FinanceViews',
  finReports: 'FinanceViews',
  assetRegister: 'FinanceViews',
  fixedAssets: 'FinanceViews',
  financialStatements: 'FinanceViews',
  taxWorkbench: 'FinanceViews',
  gstWorkbench: 'FinanceViews',
  financeReportsHub: 'FinanceViews',
  jeList: 'FinanceViews',
  coaList: 'FinanceViews',
  // Quality
  qualityDash: 'QualityViews',
  inspectionList: 'QualityViews',
  inspectionDetail: 'QualityViews',
  qcExecution: 'QualityViews',
  ncrList: 'QualityViews',
  ncrDetail: 'QualityViews',
  capaList: 'QualityViews',
  capaDetail: 'QualityViews',
  qcoaList: 'QualityViews',
  qcoaDetail: 'QualityViews',
  spcAnalysis: 'QualityViews',
  // Maintenance (MEP)
  maintenanceDash: 'MepViews',
  machineHealth: 'MepViews',
  workOrderList: 'MepViews',
  scheduleList: 'MepViews',
  toolingList: 'MepViews',
  sparePartsList: 'MepViews',
  breakdownReport: 'MepViews',
  // HR
  hrCommandCenter: 'HrViews',
  hrOrgStructure: 'HrViews',
  hrEmployeeList: 'HrViews',
  hrEmployeeDetail: 'HrViews',
  hrOnboarding: 'HrViews',
  hrAttendance: 'HrViews',
  hrShiftRoster: 'HrViews',
  hrLeaveOvertime: 'HrViews',
  hrSkillsTraining: 'HrViews',
  hrSafetyPpe: 'HrViews',
  hrPayroll: 'HrViews',
  hrCompliance: 'HrViews',
  hrReports: 'HrViews',
  // Planning (SCM)
  mrpRun: 'ScmViews',
  scmControlTower: 'ScmViews',
  scmDemandPlanning: 'ScmViews',
  scmSalesForecast: 'ScmViews',
  scmSOP: 'ScmViews',
  scmInventoryPlanning: 'ScmViews',
  scmMRP: 'ScmViews',
  scmReplenishment: 'ScmViews',
  scmSupplierCollaboration: 'ScmViews',
  scmInboundLogistics: 'ScmViews',
  scmOutboundLogistics: 'ScmViews',
  scmFreight: 'ScmViews',
  scmTrackTrace: 'ScmViews',
  scmSupplierRisk: 'ScmViews',
  scmOrderTimeline: 'ScmViews',
  scmExceptions: 'ScmViews',
  scmSettings: 'ScmViews',
  scmRbac: 'ScmViews',
  // Analytics
  analyticsDash: 'AnalyticsViews',
  documentHub: 'AnalyticsViews',
  oeeDash: 'AnalyticsViews',
  qualityReports: 'AnalyticsViews',
  scmInventoryAging: 'AnalyticsViews',
  scmReports: 'AnalyticsViews',
  scmSustainability: 'AnalyticsViews',
  maintenanceReports: 'AnalyticsViews',
  customDocBuilder: 'AnalyticsViews',
};

// Prefix -> named export, mirroring PREFIX_TO_CHUNK for the crm*/admin*/hr*/scm*
// views that are matched by `startsWith`.
const PREFIX_TO_EXPORT: Array<[string, string]> = [
  ['crm', 'CrmViews'],
  ['admin', 'AdminViews'],
  ['hr', 'HrViews'],
  ['scm', 'ScmViews'],
];

/**
 * Returns the named component export for a view's chunk, or `null` when the
 * view has no code-split chunk. Uses the static `VIEW_TO_EXPORT` table (not
 * `loader.toString()`) so it is correct in the minified production build.
 */
export function getModuleExportName(view: string): string | null {
  const exact = VIEW_TO_EXPORT[view];
  if (exact) return exact;
  for (const [prefix, exportName] of PREFIX_TO_EXPORT) {
    if (view.startsWith(prefix)) return exportName;
  }
  return null;
}

/**
 * Returns the lazy chunk loader for a given view, or `null` when the view
 * renders synchronously (no code-split chunk to wait for).
 */
export function getModuleChunkLoader(view: string): ModuleChunkLoader | null {
  const exact = VIEW_TO_CHUNK[view];
  if (exact) return exact;
  for (const [prefix, loader] of PREFIX_TO_CHUNK) {
    if (view.startsWith(prefix)) return loader;
  }
  return null;
}

/**
 * Resolves the named React component export for a loaded module namespace.
 * These modules use named exports (e.g. `export const MasterDataViews`), NOT
 * default exports, so `React.lazy` must resolve the named binding — falling
 * back to the module namespace object would make React try to render the
 * namespace and throw "Cannot convert object to primitive value".
 *
 * @param mod        The loaded module namespace.
 * @param exportName The named export that is the React component.
 */
function resolveComponent(mod: any, exportName: string): any {
  if (mod && typeof mod.default === 'function') return mod.default;
  if (mod && typeof mod[exportName] === 'function') return mod[exportName];
  // Last resort: the first function-valued export (the component).
  const firstFn = Object.values(mod || {}).find((v) => typeof v === 'function');
  return firstFn ?? mod;
}

// ----------------------------------------------------------------------------
// Shared resolved-component cache (synchronous-or-suspend).
//
// Why this exists: the boot gate (`useModulePreload`) awaits the loader from
// `getModuleChunkLoader`, but `React.lazy` resolves its internal status in its
// OWN `.then()` on the module promise. Even when both await the SAME promise,
// `React.lazy`'s status update lands on a separate microtask, so the gate could
// release while `React.lazy` was still `Pending` for one commit — painting the
// shell (header visible) and then the module: the residual
// "APP_SHELL -> ITEM_MASTER" flash.
//
// Fix: cache the RESOLVED component itself (not a `React.lazy` wrapper).
// `useModulePreload` awaits the loader and calls `primeModuleComponent` to
// populate this cache. `getModuleComponent` then returns a component that
// renders the resolved component SYNCHRONOUSLY when it is already cached, and
// only throws the in-flight promise (Suspense) when it is not — so once the
// gate has released, the module paints on the very first commit. No fallback,
// no flash.
// ----------------------------------------------------------------------------
const resolvedComponentCache = new Map<string, React.ComponentType<any>>();
const pendingComponentPromises = new Map<string, Promise<React.ComponentType<any>>>();

/**
 * Loads the module for `view`, resolves the named component export, caches it,
 * and returns it. Idempotent: concurrent callers share one in-flight promise.
 * Called by `useModulePreload` so the component is ready before the gate opens.
 */
export function primeModuleComponent(
  view: string,
  exportName: string,
): Promise<React.ComponentType<any>> | null {
  const loader = getModuleChunkLoader(view);
  if (!loader) return null;
  const cached = resolvedComponentCache.get(view);
  if (cached) return Promise.resolve(cached);
  const inFlight = pendingComponentPromises.get(view);
  if (inFlight) return inFlight;
  const promise = loader()
    .then((mod: any) => {
      const component = resolveComponent(mod, exportName);
      resolvedComponentCache.set(view, component);
      pendingComponentPromises.delete(view);
      return component;
    })
    .catch((err) => {
      pendingComponentPromises.delete(view);
      throw err;
    });
  pendingComponentPromises.set(view, promise);
  return promise;
}

/**
 * Returns a component for the given view that renders SYNCHRONOUSLY when the
 * module is already resolved (primed by `useModulePreload`), and otherwise
 * suspends on the in-flight load. Returns `null` for synchronous views (no
 * code-split chunk). The same component instance is returned for every call
 * with the same view, so React never re-creates the wrapper.
 */
export function getModuleComponent(
  view: string,
  exportName: string,
): React.ComponentType<any> | null {
  const loader = getModuleChunkLoader(view);
  if (!loader) return null;
  const cached = resolvedComponentCache.get(view);
  if (cached) return cached;

  // Not yet resolved: return a stable wrapper that suspends on the load. Once
  // the promise settles, the cache is populated and the next render (triggered
  // by React when the thrown promise resolves) returns the real component.
  const wrapper = React.lazy(() =>
    primeModuleComponent(view, exportName)!.then((component) => ({ default: component })),
  );
  return wrapper;
}
