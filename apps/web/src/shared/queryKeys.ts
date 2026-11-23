// ============================================================================
// TYPED TANSTACK REACT QUERY (v5) QUERY KEY FACTORIES — SP-PLASTECH ERP
// ============================================================================

export const queryKeys = {
  // 1. Authentication & Session
  auth: {
    all: ['auth'] as const,
    session: () => [...queryKeys.auth.all, 'session'] as const,
    profile: () => [...queryKeys.auth.all, 'profile'] as const,
    permissions: () => [...queryKeys.auth.all, 'permissions'] as const,
  },

  // 2. Executive Dashboard & KPIs
  dashboard: {
    all: ['dashboard'] as const,
    kpis: (plantId?: string) => [...queryKeys.dashboard.all, 'kpis', plantId ?? 'ALL'] as const,
    tasks: () => [...queryKeys.dashboard.all, 'tasks'] as const,
    approvals: () => [...queryKeys.dashboard.all, 'approvals'] as const,
    notifications: () => [...queryKeys.dashboard.all, 'notifications'] as const,
  },

  // 3. Sales & Customer Management
  sales: {
    all: ['sales'] as const,
    orders: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.sales.all, 'orders'] as const)
        : ([...queryKeys.sales.all, 'orders', String(filter?.page ?? 1), String(filter?.limit ?? 50), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    orderDetail: (id: string) => [...queryKeys.sales.all, 'order', id] as const,
    summary: () => [...queryKeys.sales.all, 'summary'] as const,
    quotations: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.sales.all, 'quotations'] as const)
        : ([...queryKeys.sales.all, 'quotations', String(filter?.page ?? 1), String(filter?.limit ?? 50), String(filter?.status ?? 'ALL')] as const),
    customers: () => [...queryKeys.sales.all, 'customers'] as const,
    customerDetail: (id: string) => [...queryKeys.sales.all, 'customer', id] as const,
    rmas: () => [...queryKeys.sales.all, 'rmas'] as const,
    monthlyPlans: (plantId?: string) => [...queryKeys.sales.all, 'monthlyPlans', plantId ?? 'ALL'] as const,
  },

  // 4. Engineering & BOM Management
  engineering: {
    all: ['engineering'] as const,
    boms: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.engineering.all, 'boms'] as const)
        : ([...queryKeys.engineering.all, 'boms', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    bomDetail: (id: string) => [...queryKeys.engineering.all, 'bom', id] as const,
    recipes: () => [...queryKeys.engineering.all, 'recipes'] as const,
    ecrs: () => [...queryKeys.engineering.all, 'ecrs'] as const,
    ecos: () => [...queryKeys.engineering.all, 'ecos'] as const,
    routings: () => [...queryKeys.engineering.all, 'routings'] as const,
  },

  // 5. Planning & MRP
  planning: {
    all: ['planning'] as const,
    jitSchedule: (plantId?: string) => [...queryKeys.planning.all, 'jit', plantId ?? 'ALL'] as const,
    mrpRuns: () => [...queryKeys.planning.all, 'mrp'] as const,
    demandForecast: () => [...queryKeys.planning.all, 'forecast'] as const,
  },

  // 6. Manufacturing (MES)
  manufacturing: {
    all: ['manufacturing'] as const,
    workOrders: (status?: string) =>
      status === undefined
        ? ([...queryKeys.manufacturing.all, 'workOrders'] as const)
        : ([...queryKeys.manufacturing.all, 'workOrders', status] as const),
    workOrderDetail: (id: string) => [...queryKeys.manufacturing.all, 'workOrder', id] as const,
    shopFloorLive: (machineId?: string) => [...queryKeys.manufacturing.all, 'shopFloor', machineId ?? 'ALL'] as const,
    regrindMaterials: () => [...queryKeys.manufacturing.all, 'regrind'] as const,
    downtimeLogs: () => [...queryKeys.manufacturing.all, 'downtime'] as const,
    genealogy: (lotNumber: string) => [...queryKeys.manufacturing.all, 'genealogy', lotNumber] as const,
  },

  // 7. Quality & SPC
  quality: {
    all: ['quality'] as const,
    dashboard: () => [...queryKeys.quality.all, 'dashboard'] as const,
    ncrs: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.quality.all, 'ncrs'] as const)
        : ([...queryKeys.quality.all, 'ncrs', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    ncrDetail: (id: string) => [...queryKeys.quality.all, 'ncr', id] as const,
    capas: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.quality.all, 'capas'] as const)
        : ([...queryKeys.quality.all, 'capas', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    coas: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.quality.all, 'coas'] as const)
        : ([...queryKeys.quality.all, 'coas', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    inspectionPlans: () => [...queryKeys.quality.all, 'inspectionPlans'] as const,
    wipInspections: () => [...queryKeys.quality.all, 'wipInspections'] as const,
    spcTelemetry: (itemCode?: string) => [...queryKeys.quality.all, 'spc', itemCode ?? 'ALL'] as const,
  },

  // 8. Procurement & Suppliers
  procurement: {
    all: ['procurement'] as const,
    purchaseOrders: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.procurement.all, 'purchaseOrders'] as const)
        : ([...queryKeys.procurement.all, 'purchaseOrders', Number(filter?.page ?? 1), Number(filter?.limit ?? 50), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    purchaseOrderDetail: (id: string) => [...queryKeys.procurement.all, 'po', id] as const,
    summary: () => [...queryKeys.procurement.all, 'summary'] as const,
    suppliers: () => [...queryKeys.procurement.all, 'suppliers'] as const,
    suppliersPage: (params?: any) =>
      params === undefined
        ? ([...queryKeys.procurement.all, 'suppliers', 'page'] as const)
        : ([...queryKeys.procurement.all, 'suppliers', 'page', Number(params?.page ?? 1), Number(params?.limit ?? 25), String(params?.search ?? '')] as const),
    supplierDetail: (id: string) => [...queryKeys.procurement.all, 'supplier', id] as const,
    requisitions: () => [...queryKeys.procurement.all, 'prs'] as const,
    priceLists: () => [...queryKeys.procurement.all, 'priceLists'] as const,
  },

  // 9. Warehouse & Inventory
  warehouse: {
    all: ['warehouse'] as const,
    stock: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.warehouse.all, 'stock'] as const)
        : ([...queryKeys.warehouse.all, 'stock', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? '')] as const),
    stockLedger: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.warehouse.all, 'stockLedger'] as const)
        : ([...queryKeys.warehouse.all, 'stockLedger', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? '')] as const),
    bins: () => [...queryKeys.warehouse.all, 'bins'] as const,
    transfers: () => [...queryKeys.warehouse.all, 'transfers'] as const,
    quarantine: () => [...queryKeys.warehouse.all, 'quarantine'] as const,
    // Stock Transfer & Movement domain (live, zero static seed)
    stockTransferList: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.warehouse.all, 'stockTransfers'] as const)
        : ([...queryKeys.warehouse.all, 'stockTransfers', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? '')] as const),
    stockTransferLines: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.warehouse.all, 'stockTransferLines'] as const)
        : ([...queryKeys.warehouse.all, 'stockTransferLines', String(filter?.transferId ?? '')] as const),
    returnableDcs: () => [...queryKeys.warehouse.all, 'returnableDcs'] as const,
    assetMoldRegistry: () => [...queryKeys.warehouse.all, 'assetMoldRegistry'] as const,
    shortageNotifications: () => [...queryKeys.warehouse.all, 'shortageNotifications'] as const,
    maintenanceWorkOrders: () => [...queryKeys.warehouse.all, 'maintenanceWorkOrders'] as const,
    productionCmrs: () => [...queryKeys.warehouse.all, 'productionCmrs'] as const,
    assemblyRequisitions: () => [...queryKeys.warehouse.all, 'assemblyRequisitions'] as const,
    deflashRequisitions: () => [...queryKeys.warehouse.all, 'deflashRequisitions'] as const,
    productionReturns: () => [...queryKeys.warehouse.all, 'productionReturns'] as const,
  },

  // 10. SCM & Logistics
  scm: {
    all: ['scm'] as const,
    controlTower: () => [...queryKeys.scm.all, 'controlTower'] as const,
    gatePasses: () => [...queryKeys.scm.all, 'gatePasses'] as const,
    deliveries: () => [...queryKeys.scm.all, 'deliveries'] as const,
    ewayBills: () => [...queryKeys.scm.all, 'ewayBills'] as const,
  },

  // 11. MEP & Toolroom Maintenance
  mep: {
    all: ['mep'] as const,
    workOrders: () => [...queryKeys.mep.all, 'workOrders'] as const,
    molds: () => [...queryKeys.mep.all, 'molds'] as const,
    maintenanceSchedules: () => [...queryKeys.mep.all, 'schedules'] as const,
    alarms: () => [...queryKeys.mep.all, 'alarms'] as const,
    energy: () => [...queryKeys.mep.all, 'energy'] as const,
    utilities: () => [...queryKeys.mep.all, 'utilities'] as const,
    cleanrooms: () => [...queryKeys.mep.all, 'cleanrooms'] as const,
  },

  // 12. Finance & General Ledger
  finance: {
    all: ['finance'] as const,
    accounts: () => [...queryKeys.finance.all, 'accounts'] as const,
    journalEntries: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.finance.all, 'journalEntries'] as const)
        : ([...queryKeys.finance.all, 'journalEntries', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.status ?? 'ALL')] as const),
    agingReport: (type: 'AR' | 'AP') => [...queryKeys.finance.all, 'aging', type] as const,
    taxReturns: () => [...queryKeys.finance.all, 'tax'] as const,
  },

  // 13. Human Resources
  hr: {
    all: ['hr'] as const,
    employees: () => [...queryKeys.hr.all, 'employees'] as const,
    attendance: (date?: string) =>
      date === undefined
        ? ([...queryKeys.hr.all, 'attendance'] as const)
        : ([...queryKeys.hr.all, 'attendance', String(date)] as const),
    shiftRosters: () => [...queryKeys.hr.all, 'rosters'] as const,
    payroll: (month?: string) => [...queryKeys.hr.all, 'payroll', month ?? 'ALL'] as const,
  },

  // 14. Master Data
  masterData: {
    all: ['masterData'] as const,
    items: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.masterData.all, 'items'] as const)
        : ([...queryKeys.masterData.all, 'items', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    itemDetail: (code: string) => [...queryKeys.masterData.all, 'item', code] as const,
    machines: () => [...queryKeys.masterData.all, 'machines'] as const,
    reasons: () => [...queryKeys.masterData.all, 'reasons'] as const,
  },

  // 15. Analytics & Live OEE
  analytics: {
    all: ['analytics'] as const,
    oeeStream: (plantId?: string) => [...queryKeys.analytics.all, 'oee', plantId ?? 'ALL'] as const,
    kpiReports: () => [...queryKeys.analytics.all, 'reports'] as const,
  },

  // 16. System Administration & RBAC
  admin: {
    all: ['admin'] as const,
    dashboard: () => [...queryKeys.admin.all, 'dashboard'] as const,
    healthMetrics: () => [...queryKeys.admin.all, 'healthMetrics'] as const,
    searchIndex: () => [...queryKeys.admin.all, 'searchIndex'] as const,
    users: (filters?: Record<string, any>) =>
      filters === undefined
        ? ([...queryKeys.admin.all, 'users'] as const)
        : ([...queryKeys.admin.all, 'users', Number(filters?.page ?? 1), Number(filters?.limit ?? 50), String(filters?.search ?? ''), String(filters?.status ?? 'ALL')] as const),
    user: (id: string) => [...queryKeys.admin.all, 'user', id] as const,
    roles: () => [...queryKeys.admin.all, 'roles'] as const,
    role: (id: string) => [...queryKeys.admin.all, 'role', id] as const,
    sodRules: () => [...queryKeys.admin.all, 'sodRules'] as const,
    sodViolations: () => [...queryKeys.admin.all, 'sodViolations'] as const,
    userGroups: () => [...queryKeys.admin.all, 'userGroups'] as const,
    plants: () => [...queryKeys.admin.all, 'plants'] as const,
    plant: (id: string) => [...queryKeys.admin.all, 'plant', id] as const,
    warehouses: () => [...queryKeys.admin.all, 'warehouses'] as const,
    warehouse: (id: string) => [...queryKeys.admin.all, 'warehouse', id] as const,
    machines: (plantId?: string) => [...queryKeys.admin.all, 'machines', plantId ?? 'ALL'] as const,
    machine: (id: string) => [...queryKeys.admin.all, 'machine', id] as const,
    shifts: (plantId?: string) => [...queryKeys.admin.all, 'shifts', plantId ?? 'ALL'] as const,
    holidays: (plantId?: string) => [...queryKeys.admin.all, 'holidays', plantId ?? 'ALL'] as const,
    reasonCodes: (category?: string) => [...queryKeys.admin.all, 'reasonCodes', category ?? 'ALL'] as const,
    masterDataRules: () => [...queryKeys.admin.all, 'masterDataRules'] as const,
    transporters: () => [...queryKeys.admin.all, 'transporters'] as const,
    numberingSeries: () => [...queryKeys.admin.all, 'numberingSeries'] as const,
    workflows: () => [...queryKeys.admin.all, 'workflows'] as const,
    securityPolicy: () => [...queryKeys.admin.all, 'securityPolicy'] as const,
    loginAudit: (params?: Record<string, any>) =>
      params === undefined
        ? ([...queryKeys.admin.all, 'loginAudit'] as const)
        : ([...queryKeys.admin.all, 'loginAudit', Number(params?.page ?? 1), Number(params?.limit ?? 50)] as const),
    auditLogs: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.admin.all, 'auditLogs'] as const)
        : ([...queryKeys.admin.all, 'auditLogs', Number(filter?.page ?? 1), Number(filter?.limit ?? 50), String(filter?.entityType ?? 'ALL')] as const),
    integrations: () => [...queryKeys.admin.all, 'integrations'] as const,
    dataJobs: () => [...queryKeys.admin.all, 'dataJobs'] as const,
    documentSettings: () => [...queryKeys.admin.all, 'documentSettings'] as const,
    backupRetention: () => [...queryKeys.admin.all, 'backupRetention'] as const,
    license: () => [...queryKeys.admin.all, 'license'] as const,
    companyProfile: () => [...queryKeys.admin.all, 'companyProfile'] as const,
    systemSettings: () => [...queryKeys.admin.all, 'settings'] as const,
    systemParameters: () => [...queryKeys.admin.all, 'systemParameters'] as const,
    quickActions: () => [...queryKeys.admin.all, 'quickActions'] as const,
    multiContext: () => [...queryKeys.admin.all, 'multiContext'] as const,
    rlsRules: () => [...queryKeys.admin.all, 'rlsRules'] as const,
    workspaceRbac: () => [...queryKeys.admin.all, 'workspaceRbac'] as const,
    notificationTemplates: () => [...queryKeys.admin.all, 'notificationTemplates'] as const,
  },

  // 17. Maintenance & MEP
  maintenance: {
    all: ['maintenance'] as const,
    workOrders: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.maintenance.all, 'workOrders'] as const)
        : ([...queryKeys.maintenance.all, 'workOrders', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    equipment: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.maintenance.all, 'equipment'] as const)
        : ([...queryKeys.maintenance.all, 'equipment', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.search ?? ''), String(filter?.status ?? 'ALL')] as const),
    telemetry: () => [...queryKeys.maintenance.all, 'telemetry'] as const,
    molds: () => [...queryKeys.maintenance.all, 'molds'] as const,
  },

  // 18. CRM & Opportunities
  crm: {
    all: ['crm'] as const,
    leads: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.crm.all, 'leads'] as const)
        : ([...queryKeys.crm.all, 'leads', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.status ?? 'ALL')] as const),
    opportunities: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.crm.all, 'opportunities'] as const)
        : ([...queryKeys.crm.all, 'opportunities', Number(filter?.page ?? 1), Number(filter?.limit ?? 100), String(filter?.status ?? 'ALL')] as const),
    accounts: () => [...queryKeys.crm.all, 'accounts'] as const,
    contacts: () => [...queryKeys.crm.all, 'contacts'] as const,
    activities: () => [...queryKeys.crm.all, 'activities'] as const,
  },

  // 19. Integrations & Gateways
  integrations: {
    all: ['integrations'] as const,
    connectors: () => [...queryKeys.integrations.all, 'connectors'] as const,
    webhooks: () => [...queryKeys.integrations.all, 'webhooks'] as const,
    logs: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.integrations.all, 'logs'] as const)
        : ([...queryKeys.integrations.all, 'logs', Number(filter?.page ?? 1), Number(filter?.limit ?? 50)] as const),
  },

  // 20. Workspace & User Presets
  workspace: {
    all: ['workspace'] as const,
    tasks: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.workspace.all, 'tasks'] as const)
        : ([...queryKeys.workspace.all, 'tasks', String(filter)] as const),
    approvals: (filter?: any) =>
      filter === undefined
        ? ([...queryKeys.workspace.all, 'approvals'] as const)
        : ([...queryKeys.workspace.all, 'approvals', String(filter)] as const),
    notifications: () => [...queryKeys.workspace.all, 'notifications'] as const,
    presets: (view?: string) =>
      view === undefined
        ? ([...queryKeys.workspace.all, 'presets'] as const)
        : ([...queryKeys.workspace.all, 'presets', view] as const),
    recentRecords: () => [...queryKeys.workspace.all, 'recentRecords'] as const,
  },
};




