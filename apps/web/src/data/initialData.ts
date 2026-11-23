import {
  ItemMaster,
  BomMaster,
  MachineMaster,
  WorkOrder,
  StockTransaction,
  Warehouse,
  BinLocation,
  Supplier,
  PurchaseOrder,
  Customer,
  SalesOrder,
  SalesQuotation,
  SalesRma,
  SalesContract,
  CustomerInvoice,
  CustomerPayment,
  SupplierInvoice,
  GLAccount,
  JournalEntry,
  CreditDebitNote,
  CostCenter,
  CostRollup,
  ProductionVariance,
  NonConformanceReport,
  CapaRecord,
  InspectionPlan,
  QualityCoa,
  CalibrationEquipment,
  QualityDocument,
  QualityAudit,
  LabTest,
  FixedAsset,
  SubcontractJob,
} from '../types';

// Rule #14 (Single Source of Truth): INITIAL_WAREHOUSES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_WAREHOUSES: Warehouse[] = [];

// Rule #14 (Single Source of Truth): INITIAL_BINS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_BINS: BinLocation[] = [];

// Rule #14 (Single Source of Truth): INITIAL_ITEMS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_ITEMS: ItemMaster[] = [];

// Rule #14 (Single Source of Truth): INITIAL_BOMS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_BOMS: BomMaster[] = [];

// Rule #14 (Single Source of Truth): INITIAL_MACHINES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_MACHINES: MachineMaster[] = [];

// Rule #14 (Single Source of Truth): INITIAL_WORK_ORDERS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_WORK_ORDERS: WorkOrder[] = [];

// Rule #14 (Single Source of Truth): INITIAL_CALIBRATION_EQUIPMENT is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_CALIBRATION_EQUIPMENT: CalibrationEquipment[] = [];

// Rule #14 (Single Source of Truth): INITIAL_QUALITY_DOCS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_QUALITY_DOCS: QualityDocument[] = [];

// Rule #14 (Single Source of Truth): INITIAL_AUDITS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_AUDITS: QualityAudit[] = [];