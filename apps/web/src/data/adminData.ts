import {
  AdminSystemHealth,
  AdminUser,
  AdminRole,
  CompanyProfile,
  NumberingSequence,
  ApprovalWorkflow,
  SecurityPolicySettings,
  AuditLogEntry,
  IntegrationConnector,
  BackupRecord,
  NotificationTemplate,
  SystemParameter,
} from '../types/admin';

// Rule #14 (Single Source of Truth): system health is read from the live
// platform-operations API. No fabricated metrics are shipped here; the object
// is kept as a neutral placeholder for type/back-compat only.
export const systemHealth: AdminSystemHealth = {
  serverStatus: 'Maintenance',
  uptimeSeconds: 0,
  uptimeFormatted: '—',
  cpuUsagePct: 0,
  memoryUsagePct: 0,
  memoryUsedGb: 0,
  memoryTotalGb: 0,
  diskUsagePct: 0,
  diskUsedGb: 0,
  diskTotalGb: 0,
  activeSessionsCount: 0,
  databaseConnections: 0,
  dbLatencyMs: 0,
  backgroundJobsPending: 0,
  backgroundJobsProcessing: 0,
  backgroundJobsFailed: 0,
  lastBackupTime: '—',
  sslCertificateExpiryDays: 0,
};

// Rule #14 (Single Source of Truth): adminUsers is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const adminUsers: AdminUser[] = [];

const fullModulePermissions = {
  'Master Data': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Engineering & BOM': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Manufacturing & MES': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Inventory & Warehouse': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Procurement & Sourcing': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Sales & Commercial': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Finance & Accounting': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Quality & Laboratory': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'MEP & Plant Utilities': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Human Resources': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Supply Chain Control': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'CRM & Client 360': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
  'Admin & System Config': { view: true, create: true, edit: true, delete: true, approve: true, export: true },
};

// Rule #14 (Single Source of Truth): adminRoles is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const adminRoles: AdminRole[] = [];

export const emptyCompanyProfile: CompanyProfile = {
  companyName: '', legalEntityName: '', brandName: '', cin: '', pan: '', gstinCorporate: '', tan: '',
  registeredOffice: '', corporateOffice: '', website: '', supportEmail: '', contactNumber: '',
  fiscalYearStartMonth: 'April', baseCurrency: 'INR (₹)', currencySymbol: '₹',
  timeZone: 'Asia/Kolkata (IST, UTC+5:30)', dateFormat: 'DD/MM/YYYY', plants: [],
};

export const companyProfile: CompanyProfile = {
  companyName: 'Reboot Plastics & Polymers Private Limited',
  legalEntityName: 'Reboot Polymers & Precision Molding India Pvt. Ltd.',
  brandName: 'Reboot Polymers',
  cin: 'U25209PN2019PTC184920',
  pan: 'AABCR9281G',
  gstinCorporate: '27AABCR9281G1ZM',
  tan: 'PNE03921F',
  registeredOffice: 'Plot No. C-14, Chakan MIDC Phase II, Taluka Khed, Pune – 410501, Maharashtra, India',
  corporateOffice: 'Tower 4, 8th Floor, Cybercity Magarpatta, Hadapsar, Pune – 411028, Maharashtra, India',
  website: 'https://reboot-polymers.com',
  supportEmail: 'erp-support@reboot-polymers.com',
  contactNumber: '+91 (020) 6789-4400',
  fiscalYearStartMonth: 'April',
  baseCurrency: 'INR (₹)',
  currencySymbol: '₹',
  timeZone: 'Asia/Kolkata (IST, UTC+5:30)',
  dateFormat: 'DD/MM/YYYY',
  plants: [
    {
      id: 'PLANT-01',
      plantCode: 'PL-01-PUN',
      plantName: 'Plant 01 — Pune / Chakan Industrial Hub',
      division: 'Automotive & Technical Injection Molding',
      address: 'Plot C-14, Chakan MIDC Phase II',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '410501',
      gstin: '27AABCR9281G1ZM',
      contactPerson: 'Vikram Singh (Plant Manager)',
      contactEmail: 'vikram.s@reboot-erp.com',
      contactPhone: '+91 98230 22334',
      totalMachines: 18,
      activeLines: 16,
      shifts: ['Shift A (06:00-14:00)', 'Shift B (14:00-22:00)', 'Shift C (22:00-06:00)'],
      defaultWarehouseId: 'WH-MAIN-01',
      defaultWarehouseName: 'Chakan Central Polymer Raw & FG Depot',
      isHeadquarters: true,
      operationalStatus: 'Fully Operational',
    },
    {
      id: 'PLANT-02',
      plantCode: 'PL-02-SAN',
      plantName: 'Plant 02 — Sanand Precision Polymers',
      division: 'FMCG Rigid Packaging & Cleanroom ISO 7',
      address: 'Plot 48/B, GIDC Sanand Industrial Estate II',
      city: 'Sanand / Ahmedabad',
      state: 'Gujarat',
      pincode: '382110',
      gstin: '24AABCR9281G1ZO',
      contactPerson: 'Harshil Mehta (Resident Director)',
      contactEmail: 'harshil.m@reboot-erp.com',
      contactPhone: '+91 98230 77121',
      totalMachines: 12,
      activeLines: 12,
      shifts: ['Shift A (07:00-15:30)', 'Shift B (15:30-00:00)'],
      defaultWarehouseId: 'WH-SAN-01',
      defaultWarehouseName: 'Sanand Cleanroom Storage Depot',
      isHeadquarters: false,
      operationalStatus: 'Fully Operational',
    },
    {
      id: 'PLANT-03',
      plantCode: 'PL-03-CHE',
      plantName: 'Plant 03 — Chennai Auto Component Unit',
      division: 'High-Tonnage Extrusion & Bumper Moldings',
      address: 'SIPCOT Industrial Park, Phase IV, Sriperumbudur',
      city: 'Kanchipuram / Chennai',
      state: 'Tamil Nadu',
      pincode: '602105',
      gstin: '33AABCR9281G1ZQ',
      contactPerson: 'M. Senthil Nathan (Plant Ops Head)',
      contactEmail: 'senthil.n@reboot-erp.com',
      contactPhone: '+91 98230 99451',
      totalMachines: 10,
      activeLines: 9,
      shifts: ['Shift 1 (06:00-14:30)', 'Shift 2 (14:30-23:00)', 'Shift 3 (23:00-06:00)'],
      defaultWarehouseId: 'WH-CHE-01',
      defaultWarehouseName: 'Sriperumbudur Auto Logistics Hub',
      isHeadquarters: false,
      operationalStatus: 'Partial Maintenance',
    },
  ],
};

// Rule #14 (Single Source of Truth): numberingSequences is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const numberingSequences: NumberingSequence[] = [];

// Rule #14 (Single Source of Truth): approvalWorkflows is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const approvalWorkflows: ApprovalWorkflow[] = [];

export const securityPolicy: SecurityPolicySettings = {
  minPasswordLength: 10,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: true,
  passwordExpiryDays: 90,
  enforcePasswordHistoryCount: 5,
  maxFailedAttemptsBeforeLockout: 5,
  lockoutDurationMinutes: 30,
  sessionTimeoutMinutes: 20,
  singleActiveSessionPerUser: true,
  mfaEnforcement: 'Enforced for Admins & Finance',
  ipWhitelistEnabled: true,
  allowedIpRanges: ['192.168.10.0/24', '10.0.0.0/16', '103.22.45.0/24'],
  corsAllowedOrigins: ['https://reboot-erp.internal', 'https://*.reboot-polymers.com'],
  jwtTokenExpiryHours: 8,
  auditLogRetentionDays: 2555, // 7 years for statutory compliance
  soc2ComplianceLogging: true,
};

// Rule #14 (Single Source of Truth): auditLogs is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const auditLogs: AuditLogEntry[] = [];

// Rule #14 (Single Source of Truth): integrations is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const integrations: IntegrationConnector[] = [];

// Rule #14 (Single Source of Truth): backupRecords is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const backupRecords: BackupRecord[] = [];

// Rule #14 (Single Source of Truth): notificationTemplates is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const notificationTemplates: NotificationTemplate[] = [];

// Rule #14 (Single Source of Truth): systemParameters is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const systemParameters: SystemParameter[] = [];

// Rule #14 (Single Source of Truth): approval workflows are read from the live API/DB.
// This helper is a synchronous seed for first paint only — it returns an empty array
// and never reads client storage (Enterprise Rule #3) nor fabricates seed rows. The
// live API populates the list once the query resolves.
export const loadStoredApprovalWorkflows = (): ApprovalWorkflow[] => [];