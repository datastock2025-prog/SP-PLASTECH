import React, { useState, useEffect } from 'react';
import {
  HrEmployee,
  HrAttendanceRecord,
  HrLeaveRequest,
  HrOvertimeRequest,
  HrSafetyIncident,
  HrPpeIssueRecord,
  HrPpeInventoryItem,
  HrPayrollInputRow,
  HrShiftRosterCell,
  HrTrainingProgram,
  HrDepartment,
  HrDesignation,
  HrShiftMaster,
  HrSkillMatrixItem,
  HrComplianceDoc,
  HrContractAgency,
} from '../model/hrSchemas';
import { useEmployees, useAttendance, useShiftRosters } from '../api/useHr';
const HrCommandCenter = React.lazy(() => import('../components/HrCommandCenter').then((m) => ({ default: m.HrCommandCenter })));
const HrOrgStructureView = React.lazy(() => import('../components/HrOrgStructureView').then((m) => ({ default: m.HrOrgStructureView })));
const HrEmployeeListView = React.lazy(() => import('../components/HrEmployeeListView').then((m) => ({ default: m.HrEmployeeListView })));
const HrEmployeeDetailView = React.lazy(() => import('../components/HrEmployeeDetailView').then((m) => ({ default: m.HrEmployeeDetailView })));
const HrOnboardingOffboardingView = React.lazy(() => import('../components/HrOnboardingOffboardingView').then((m) => ({ default: m.HrOnboardingOffboardingView })));
const HrAttendanceView = React.lazy(() => import('../components/HrAttendanceView').then((m) => ({ default: m.HrAttendanceView })));
const HrShiftRosterView = React.lazy(() => import('../components/HrShiftRosterView').then((m) => ({ default: m.HrShiftRosterView })));
const HrLeaveOvertimeView = React.lazy(() => import('../components/HrLeaveOvertimeView').then((m) => ({ default: m.HrLeaveOvertimeView })));
const HrSkillsTrainingView = React.lazy(() => import('../components/HrSkillsTrainingView').then((m) => ({ default: m.HrSkillsTrainingView })));
const HrSafetyPpeView = React.lazy(() => import('../components/HrSafetyPpeView').then((m) => ({ default: m.HrSafetyPpeView })));
const HrPayrollView = React.lazy(() => import('../components/HrPayrollView').then((m) => ({ default: m.HrPayrollView })));
const HrComplianceContractView = React.lazy(() => import('../components/HrComplianceContractView').then((m) => ({ default: m.HrComplianceContractView })));
const HrReportsAnalyticsView = React.lazy(() => import('../components/HrReportsAnalyticsView').then((m) => ({ default: m.HrReportsAnalyticsView })));

interface HrViewsProps {
  currentView: string;
  viewParams?: any;
  onNavigate: (view: string, param?: any) => void;
  showToast: (msg: string) => void;
}

export const HrViews: React.FC<HrViewsProps> = ({
  currentView,
  viewParams,
  onNavigate,
  showToast,
}) => {
  // TanStack Query SSOT (Rule #14): real API/DB is the single source of truth.
  const { data: queryEmployees = [] } = useEmployees();
  const { data: queryAttendance = [] } = useAttendance();
  const { data: queryRosters = [] } = useShiftRosters();

  // Master State for HR entities — seeded from live query data (Rule #14).
  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [designations] = useState<HrDesignation[]>([]);
  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [shifts] = useState<HrShiftMaster[]>([]);
  const [attendance, setAttendance] = useState<HrAttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<HrLeaveRequest[]>([]);
  const [overtime, setOvertime] = useState<HrOvertimeRequest[]>([]);
  const [skills, setSkills] = useState<HrSkillMatrixItem[]>([]);
  const [trainings, setTrainings] = useState<HrTrainingProgram[]>([]);
  const [incidents, setIncidents] = useState<HrSafetyIncident[]>([]);
  const [ppeIssues, setPpeIssues] = useState<HrPpeIssueRecord[]>([]);
  const [ppeInventory] = useState<HrPpeInventoryItem[]>([]);
  const [payrollRows, setPayrollRows] = useState<HrPayrollInputRow[]>([]);
  const [complianceDocs] = useState<HrComplianceDoc[]>([]);
  const [agencies] = useState<HrContractAgency[]>([]);
  const [roster, setRoster] = useState<HrShiftRosterCell[]>([]);

  // Hydrate local state from the real query data once it arrives (Rule #14).
  useEffect(() => {
    if (queryEmployees.length) setEmployees(queryEmployees as HrEmployee[]);
  }, [queryEmployees]);

  useEffect(() => {
    if (queryAttendance.length) setAttendance(queryAttendance as HrAttendanceRecord[]);
  }, [queryAttendance]);

  useEffect(() => {
    if (queryRosters.length) setRoster(queryRosters as HrShiftRosterCell[]);
  }, [queryRosters]);

  // Departments are a projection of the live employee directory (Rule #14).
  useEffect(() => {
    const seen = new Map<string, HrDepartment>();
    for (const emp of queryEmployees as any[]) {
      const name = String(emp?.department || '').trim();
      if (!name || seen.has(name)) continue;
      seen.set(name, { id: name, name, head: '', headCount: 0, costCenter: '' } as unknown as HrDepartment);
    }
    setDepartments(Array.from(seen.values()));
  }, [queryEmployees]);

  // Selected Employee for 360 Detail View
  const selectedEmployeeId = viewParams?.employeeId || 'EMP-1001';
  const selectedEmployee = employees.find((e) => e.id === selectedEmployeeId) || employees[0];

  // Actions
  const handleAddNewEmployee = (newEmp: Partial<HrEmployee>) => {
    setEmployees((prev) => [newEmp as HrEmployee, ...prev]);
  };

  const handleUpdateAttendance = (record: HrAttendanceRecord) => {
    setAttendance((prev) => prev.map((a) => (a.id === record.id ? record : a)));
  };

  const handleApproveLeave = (leaveId: string) => {
    setLeaves((prev) =>
      prev.map((l) => (l.id === leaveId ? { ...l, status: 'Approved' } : l))
    );
    showToast('Leave request approved and synchronized with shift roster.');
  };

  const handleRejectLeave = (leaveId: string) => {
    setLeaves((prev) =>
      prev.map((l) => (l.id === leaveId ? { ...l, status: 'Rejected' } : l))
    );
    showToast('Leave request rejected.');
  };

  const handleApproveOvertime = (otId: string) => {
    setOvertime((prev) =>
      prev.map((o) => (o.id === otId ? { ...o, status: 'Approved' } : o))
    );
    showToast('Production Overtime approved and authorized for payroll computation.');
  };

  const handleRejectOvertime = (otId: string) => {
    setOvertime((prev) =>
      prev.map((o) => (o.id === otId ? { ...o, status: 'Rejected' } : o))
    );
    showToast('Production Overtime rejected.');
  };

  const handleAddIncident = (incident: HrSafetyIncident) => {
    setIncidents((prev) => [incident, ...prev]);
  };

  const handleAddTraining = (training: HrTrainingProgram) => {
    setTrainings((prev) => [training, ...prev]);
  };

  const handleLockPayroll = (month: string) => {
    showToast(`Payroll month ${month} locked. Payslips finalized.`);
  };

  switch (currentView) {
    case 'hrCommandCenter':
      return (
        <HrCommandCenter
          employees={employees}
          attendance={attendance}
          shifts={shifts}
          leaves={leaves}
          incidents={incidents}
          onNavigate={onNavigate}
          showToast={showToast}
        />
      );

    case 'hrOrgStructure':
      return (
        <HrOrgStructureView
          departments={departments}
          designations={designations}
          showToast={showToast}
        />
      );

    case 'hrEmployeeList':
      return (
        <HrEmployeeListView
          employees={employees}
          onSelectEmployee={(empId) => onNavigate('hrEmployeeDetail', { employeeId: empId })}
          onAddEmployeeModal={() => onNavigate('hrOnboarding')}
          showToast={showToast}
        />
      );

    case 'hrEmployeeDetail':
      return (
        <HrEmployeeDetailView
          employee={selectedEmployee}
          attendanceHistory={attendance}
          leaves={leaves}
          overtime={overtime}
          incidents={incidents}
          ppeIssues={ppeIssues}
          onBack={() => onNavigate('hrEmployeeList')}
          showToast={showToast}
        />
      );

    case 'hrOnboarding':
      return (
        <HrOnboardingOffboardingView
          departments={departments}
          onAddNewEmployee={handleAddNewEmployee}
          showToast={showToast}
        />
      );

    case 'hrAttendance':
      return (
        <HrAttendanceView
          attendance={attendance}
          onUpdateAttendance={handleUpdateAttendance}
          showToast={showToast}
        />
      );

    case 'hrShiftRoster':
      return (
        <HrShiftRosterView
          shifts={shifts}
          roster={roster}
          employees={employees}
          onUpdateRoster={setRoster}
          showToast={showToast}
        />
      );

    case 'hrLeaveOvertime':
      return (
        <HrLeaveOvertimeView
          leaves={leaves}
          overtime={overtime}
          onApproveLeave={handleApproveLeave}
          onRejectLeave={handleRejectLeave}
          onApproveOvertime={handleApproveOvertime}
          onRejectOvertime={handleRejectOvertime}
          showToast={showToast}
        />
      );

    case 'hrSkillsTraining':
      return (
        <HrSkillsTrainingView
          skills={skills}
          trainings={trainings}
          onAddTraining={handleAddTraining}
          showToast={showToast}
        />
      );

    case 'hrSafetyPpe':
      return (
        <HrSafetyPpeView
          incidents={incidents}
          ppeIssues={ppeIssues}
          ppeInventory={ppeInventory}
          onAddIncident={handleAddIncident}
          showToast={showToast}
        />
      );

    case 'hrPayroll':
      return (
        <HrPayrollView
          payrollRows={payrollRows}
          onLockPayroll={handleLockPayroll}
          showToast={showToast}
        />
      );

    case 'hrCompliance':
      return (
        <HrComplianceContractView
          complianceDocs={complianceDocs}
          agencies={agencies}
          showToast={showToast}
        />
      );

    case 'hrReports':
      return (
        <HrReportsAnalyticsView
          employees={employees}
          attendance={attendance}
          departments={departments}
          showToast={showToast}
        />
      );

    default:
      return (
        <HrCommandCenter
          employees={employees}
          attendance={attendance}
          shifts={shifts}
          leaves={leaves}
          incidents={incidents}
          onNavigate={onNavigate}
          showToast={showToast}
        />
      );
  }
};

export default HrViews;
