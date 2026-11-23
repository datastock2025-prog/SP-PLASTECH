import {
  HrDepartment,
  HrDesignation,
  HrEmployee,
  HrAttendanceRecord,
  HrShiftMaster,
  HrShiftRosterCell,
  HrLeaveRequest,
  HrOvertimeRequest,
  HrTrainingMaster,
  HrSkillMatrixItem,
  HrSafetyIncident,
  HrPpeMasterItem,
  HrPpeIssueRecord,
  HrPayrollInputRow,
  HrLaborAllocationLine,
  HrComplianceDoc,
  HrAuditEntry,
  HrContractAgency,
} from '../types';

// Rule #14 (Single Source of Truth): INITIAL_HR_DEPARTMENTS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_DEPARTMENTS: HrDepartment[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_DESIGNATIONS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_DESIGNATIONS: HrDesignation[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_EMPLOYEES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_EMPLOYEES: HrEmployee[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_ATTENDANCE is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_ATTENDANCE: HrAttendanceRecord[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_SHIFTS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_SHIFTS: HrShiftMaster[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_ROSTER is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_ROSTER: HrShiftRosterCell[] = [];

export const INITIAL_HR_SHIFT_ROSTER = INITIAL_HR_ROSTER;

// Rule #14 (Single Source of Truth): INITIAL_HR_LEAVES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_LEAVES: HrLeaveRequest[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_OVERTIME is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_OVERTIME: HrOvertimeRequest[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_TRAININGS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_TRAININGS: HrTrainingMaster[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_SKILL_MATRIX is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_SKILL_MATRIX: HrSkillMatrixItem[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_INCIDENTS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_INCIDENTS: HrSafetyIncident[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_PPE_MASTER is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_PPE_MASTER: HrPpeMasterItem[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_PPE_ISSUES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_PPE_ISSUES: HrPpeIssueRecord[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_PAYROLL_ROWS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_PAYROLL_ROWS: HrPayrollInputRow[] = [];

export const INITIAL_HR_PAYROLL_INPUTS = INITIAL_HR_PAYROLL_ROWS;

// Rule #14 (Single Source of Truth): INITIAL_HR_LABOR_ALLOCATION is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_LABOR_ALLOCATION: HrLaborAllocationLine[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_COMPLIANCE_DOCS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_COMPLIANCE_DOCS: HrComplianceDoc[] = [];

// Rule #14 (Single Source of Truth): INITIAL_HR_CONTRACT_AGENCIES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_CONTRACT_AGENCIES: HrContractAgency[] = [];

export const INITIAL_HR_PPE_INVENTORY = INITIAL_HR_PPE_MASTER;
export const INITIAL_HR_SAFETY_INCIDENTS = INITIAL_HR_INCIDENTS;
export const INITIAL_HR_SKILLS_MATRIX = INITIAL_HR_SKILL_MATRIX;

// Rule #14 (Single Source of Truth): INITIAL_HR_AUDIT_LOGS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_HR_AUDIT_LOGS: HrAuditEntry[] = [];
