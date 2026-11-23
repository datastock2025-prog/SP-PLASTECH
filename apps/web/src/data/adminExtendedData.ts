export interface UserGroup {
  id: string;
  name: string;
  code: string;
  department: string;
  description: string;
  membersCount: number;
  rolesAssigned: string[];
  plantAccess: string[];
  supervisorName: string;
  status: 'Active' | 'Inactive';
  createdDate: string;
  tags: string[];
}

export interface WorkflowRuleConfig {
  id: string;
  name: string;
  documentType: string;
  module: string;
  description: string;
  isActive: boolean;
  minAmount?: number;
  maxAmount?: number;
  conditionFormula: string;
  slaHoursTotal: number;
  stages: {
    stageNumber: number;
    stageName: string;
    approverType: 'Role' | 'Specific User' | 'Department Head' | 'Dynamic Hierarchy';
    approverValue: string;
    escalateAfterHours: number;
    escalateTo: string;
    requireComment: boolean;
    notifyVia: ('Email' | 'WhatsApp' | 'InApp' | 'SMS')[];
  }[];
}

export interface WarehouseLocationConfig {
  id: string;
  warehouseCode: string;
  warehouseName: string;
  plantId: string;
  plantName: string;
  zoneCode: string;
  zoneName: string;
  zoneType: 'Raw Polymer Silos' | 'Masterbatch Temperature Controlled' | 'Finished Goods High-Bay' | 'Regrind / Scrap Staging' | 'Tool & Die Staging' | 'Quarantine & Hold';
  aisle: string;
  rack: string;
  shelf: string;
  binCode: string;
  maxCapacityKg: number;
  currentOccupancyKg: number;
  temperatureControlled: boolean;
  targetTempCelsius?: number;
  humidityMaxPct?: number;
  isBlocked: boolean;
  barcodeScannable: boolean;
}

export interface MachineWorkCenterConfig {
  id: string;
  code: string;
  name: string;
  plantId: string;
  plantName: string;
  bayNumber: string;
  category: 'Injection Molding' | 'Blow Molding' | 'Twin-Screw Extrusion' | 'Ultrasonic Welding' | 'Auxiliary Chiller & Dehumidifier';
  tonnageRating: number;
  clampingForceKn: number;
  tieBarSpacingMm: string;
  maxShotWeightGrams: number;
  screwDiameterMm: number;
  hourlyCostRateInr: number;
  currentStatus: 'Running' | 'Idle' | 'Maintenance' | 'Tool Changeover';
  plcInterfaceIp: string;
  energyMeterId: string;
  oeeTargetPct: number;
  currentOeePct: number;
  assignedMolds: string[];
}

export interface ShiftCalendarConfig {
  id: string;
  shiftCode: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  durationHours: number;
  handoverBufferMinutes: number;
  paidBreakMinutes: number;
  shiftAllowanceInr: number;
  isNightShift: boolean;
  appliesToPlants: string[];
  status: 'Active' | 'Suspended';
}

export interface HolidayOvertimeRule {
  id: string;
  title: string;
  dateOrRule: string;
  type: 'Gazetted Holiday' | 'Restricted Holiday' | 'Annual Plant Overhaul Shutdown' | 'Weekly Off';
  otMultiplier: number;
  compOffEligible: boolean;
  affectedPlants: string[];
}

export interface ReasonCodeItem {
  id: string;
  code: string;
  title: string;
  subCategory: string;
  description: string;
  severity: 'Low' | 'Medium' | 'High' | 'Critical';
  affectsOEE: boolean;
  defaultAction: string;
  isActive: boolean;
  department: string;
}

export interface MasterDataRecord {
  id: string;
  entityType: 'Polymer Resin Item' | 'Color Masterbatch' | 'Finished Molded Component' | 'Tooling & Mold Asset' | 'Customer Account' | 'Supplier Account';
  code: string;
  name: string;
  primaryUom: string;
  category: string;
  itemGroup?: string;
  plantScope: string;
  lastUpdated: string;
  updatedBy: string;
  complianceCert: string;
  status: 'Approved' | 'Draft' | 'Locked';
  description?: string;
  resinType?: string;
  color?: string;
  polymerGrade?: string;
  mfi?: string;
  density?: string;
}

export interface DocumentSettingPolicy {
  id: string;
  categoryName: string;
  codePrefix: string;
  description: string;
  mandatoryWatermark: string;
  retentionYears: number;
  approvalRequired: boolean;
  allowedExtensions: string[];
  maxFileSizeMb: number;
  cloudStorageBucket: string;
  autoExpireAlertDays: number;
}

export interface SecurityLoginAuditRecord {
  id: string;
  timestamp: string;
  userEmail: string;
  fullName: string;
  role: string;
  ipAddress: string;
  geoLocation: string;
  deviceBrowser: string;
  authMethod: 'Password + TOTP' | 'Password + SMS' | 'Single Sign-On (SAML)' | 'Failed Password';
  status: 'Successful Login' | 'MFA Challenge Failed' | 'Account Locked (Brute Force)' | 'Session Expired';
  riskScore: 'Low' | 'Medium' | 'High';
}

export interface DataExchangeJob {
  id: string;
  jobName: string;
  type: 'IMPORT' | 'EXPORT';
  entity: string;
  fileFormat: 'CSV' | 'XLSX' | 'JSON' | 'EDI 850';
  totalRecords: number;
  successCount: number;
  errorCount: number;
  startedAt: string;
  durationSec: number;
  triggeredBy: string;
  status: 'Completed' | 'Failed' | 'In Progress';
  downloadUrl?: string;
}

export interface DataRetentionPolicy {
  id: string;
  dataDomain: string;
  retentionPeriod: string;
  legalBasis: string;
  autoPurgeEnabled: boolean;
  anonymizePii: boolean;
  backupTarget: string;
  lastRunDate: string;
}

export interface LicenseSubscriptionDetails {
  planName: string;
  tier: 'Enterprise Plastics Suite';
  organization: string;
  customerCin: string;
  licenseKey: string;
  activePlants: number;
  maxPlantsAllowed: number;
  activeUserSeats: number;
  totalSeatsLicensed: number;
  concurrentLogins: number;
  licensedModules: { name: string; status: 'Active' | 'Add-on'; expiry: string }[];
  contractStart: string;
  contractRenewal: string;
  daysRemaining: number;
  supportSlaTier: string;
  dedicatedAccountManager: string;
}

// -------------------------------------------------------------
// Baseline Reference Data for User Groups (Screen 4)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): userGroups is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const userGroups: UserGroup[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Approval Workflows (Screen 5)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): workflowConfigs is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const workflowConfigs: WorkflowRuleConfig[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Warehouse & Locations (Screen 8)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): warehouseLocations is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const warehouseLocations: WarehouseLocationConfig[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Machine / Work Centers (Screen 9)
// -------------------------------------------------------------
// Real Injection Molding Fleet from PDF Specification (45 Presses)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): machineWorkCenters is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const machineWorkCenters: MachineWorkCenterConfig[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Shifts & Working Calendar (Screen 10)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): shifts is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const shifts: ShiftCalendarConfig[] = [];

// Rule #14 (Single Source of Truth): holidays is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const holidays: HolidayOvertimeRule[] = [];

// -------------------------------------------------------------
// Comprehensive Reason Codes with Plastic Manufacturing Examples (Screen 11)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): reasonCodes is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const reasonCodes: ReasonCodeItem[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Master Data Management (Screen 13)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): masterDataRecords is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const masterDataRecords: MasterDataRecord[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Document Settings (Screen 16)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): documentPolicies is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const documentPolicies: DocumentSettingPolicy[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Login & Security Audit (Screen 18)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): loginAuditRecords is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const loginAuditRecords: SecurityLoginAuditRecord[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Data Import / Export Center (Screen 21)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): dataExchangeJobs is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const dataExchangeJobs: DataExchangeJob[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for Backup, Retention, & Data Privacy (Screen 22)
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): retentionPolicies is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const retentionPolicies: DataRetentionPolicy[] = [];

// -------------------------------------------------------------
// Baseline Reference Data for License & Subscription (Screen 24)
// -------------------------------------------------------------
export const licenseDetails: LicenseSubscriptionDetails = {
  planName: 'Reboot ERP Enterprise - Plastics & Injection Molding Edition',
  tier: 'Enterprise Plastics Suite',
  organization: 'Reboot Polymers & Precision Plastics Pvt. Ltd.',
  customerCin: 'U25209PN2021PTC199842',
  licenseKey: 'RBT-PLST-ENT-2026-9821-X992-A71B',
  activePlants: 3,
  maxPlantsAllowed: 5,
  activeUserSeats: 85,
  totalSeatsLicensed: 100,
  concurrentLogins: 42,
  licensedModules: [
    { name: 'Core BOM & Engineering (IATF 16949)', status: 'Active', expiry: '2027-12-31' },
    { name: 'Multi-Plant Injection Shopfloor & OEE Telemetry', status: 'Active', expiry: '2027-12-31' },
    { name: 'Closed-Loop Regrind & Scrap Reclamation', status: 'Active', expiry: '2027-12-31' },
    { name: 'Quality Lab & Spectrophotometer Color Integration', status: 'Active', expiry: '2027-12-31' },
    { name: 'Weighbridge & Industrial Barcode Hardware Connector', status: 'Active', expiry: '2027-12-31' },
    { name: 'AI Defect Vision & Camera Inspection Connector', status: 'Add-on', expiry: '2027-12-31' },
    { name: 'NIC GST e-Invoicing & Automated E-Way Bill Dispatch', status: 'Active', expiry: '2027-12-31' },
  ],
  contractStart: '2024-01-01',
  contractRenewal: '2027-12-31',
  daysRemaining: 482,
  supportSlaTier: '24x7 Mission Critical (15-min Sev-1 Response)',
  dedicatedAccountManager: 'Arjun Mehra (arjun.m@reboot-erp.com)',
};

// -------------------------------------------------------------
// Baseline Reference Data for RBAC Simulator & Separation of Duties (SoD)
// -------------------------------------------------------------
import {
  SodConflictRule,
  SodViolation,
  RoleSimulationScenario,
  MultiContextScopePolicy,
  RowLevelSecurityRule,
  BreakGlassRequest,
} from '../types/admin';

// Rule #14 (Single Source of Truth): sodRules is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const sodRules: SodConflictRule[] = [];

// Rule #14 (Single Source of Truth): sodViolations is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const sodViolations: SodViolation[] = [];


// -------------------------------------------------------------
// Baseline Reference Data for Multi-Context Scope Policies & Row-Level Security
// -------------------------------------------------------------
// Rule #14 (Single Source of Truth): multiContextPolicies is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const multiContextPolicies: MultiContextScopePolicy[] = [];

// Rule #14 (Single Source of Truth): rowLevelSecurityRules is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const rowLevelSecurityRules: RowLevelSecurityRule[] = [];

// Rule #14 (Single Source of Truth): breakGlassRequests is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const breakGlassRequests: BreakGlassRequest[] = [];

export interface ActiveSessionRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: string;
  plant: string;
  plantId: string;
  ip: string;
  device: string;
  loginTime: string;
  anomalyScore: string;
  status: 'Active' | 'Elevated' | 'Idle' | 'Terminated';
  isBreakGlass?: boolean;
}

// Backward-compatible aliases for services
export const mockSodRules = sodRules;
export const mockSodViolations = sodViolations;
export const mockWarehouseLocations = warehouseLocations;
export const mockMachineWorkCenters = machineWorkCenters;
export const mockShifts = shifts;
export const mockHolidays = holidays;
export const mockReasonCodes = reasonCodes;
export const mockLoginAuditRecords = loginAuditRecords;
export const mockLicenseDetails = licenseDetails;
export const mockRetentionPolicies = retentionPolicies;
export const mockUserGroups = userGroups;
export const mockMasterDataRecords = masterDataRecords;
