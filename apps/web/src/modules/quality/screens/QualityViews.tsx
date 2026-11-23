import React, { useState, useEffect } from 'react';
import {
  InspectionPlan,
  NonConformanceReport,
  CapaReport,
  CertificateOfAnalysis,
} from '@/src/types';
import {
  useInspectionPlans,
  useNcrs,
  useCapas,
  useCoas,
  useSaveNcr,
  useSaveCapa,
  useSaveCoa,
} from '../api/useQuality';

const QualityDashboardView = React.lazy(() => import('../components/QualityDashboardView').then((m) => ({ default: m.QualityDashboardView })));
const InspectionPlansView = React.lazy(() => import('../components/InspectionPlansView').then((m) => ({ default: m.InspectionPlansView })));
const IncomingInspectionView = React.lazy(() => import('../components/IncomingInspectionView').then((m) => ({ default: m.IncomingInspectionView })));
const SpcMonitorView = React.lazy(() => import('../components/SpcMonitorView').then((m) => ({ default: m.SpcMonitorView })));
const FinalInspectionView = React.lazy(() => import('../components/FinalInspectionView').then((m) => ({ default: m.FinalInspectionView })));
const NcrManagementView = React.lazy(() => import('../components/NcrManagementView').then((m) => ({ default: m.NcrManagementView })));
const CapaManagementView = React.lazy(() => import('../components/CapaManagementView').then((m) => ({ default: m.CapaManagementView })));
const CoaManagementView = React.lazy(() => import('../components/CoaManagementView').then((m) => ({ default: m.CoaManagementView })));
const CalibrationEquipmentView = React.lazy(() => import('../components/CalibrationEquipmentView').then((m) => ({ default: m.CalibrationEquipmentView })));
const DocControlAuditView = React.lazy(() => import('../components/DocControlAuditView').then((m) => ({ default: m.DocControlAuditView })));
const WipStoreQcInspectionView = React.lazy(() => import('../components/WipStoreQcInspectionView').then((m) => ({ default: m.WipStoreQcInspectionView })));
import { WipInventoryRecord } from '@/src/types/operationsWipTypes';
import { ItemMaster, WorkOrder } from '@/src/types';
import { QuarantineLotRecord } from '@/src/types/warehouse';
// Cross-module view imported through the warehouse module's PUBLIC API (index.ts), never its internals.
import { QuarantineHoldView } from '@/src/modules/warehouse';

interface QualityProps {
  view: string;
  inspectionPlans: InspectionPlan[];
  ncrs: NonConformanceReport[];
  capas: CapaReport[];
  coas: CertificateOfAnalysis[];
  selectedId?: string;
  wipRecords?: WipInventoryRecord[];
  items?: ItemMaster[];
  workOrders?: WorkOrder[];
  onUpdateWipRecord?: (record: WipInventoryRecord) => void;
  onNavigate: (view: string, param?: any) => void;
  onUpdateNCR: (ncr: NonConformanceReport) => void;
  onCreateNCR: (ncr: NonConformanceReport) => void;
  onUpdateCAPA: (capa: CapaReport) => void;
  onCreateCAPA: (capa: CapaReport) => void;
  onUpdateCOA: (coa: CertificateOfAnalysis) => void;
  onCreateCOA: (coa: CertificateOfAnalysis) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  showToast: (msg: string) => void;
}

export const QualityViews: React.FC<QualityProps> = ({
  view,
  inspectionPlans,
  ncrs,
  capas,
  coas,
  selectedId,
  wipRecords = [],
  items = [],
  workOrders = [],
  onUpdateWipRecord,
  onNavigate,
  onUpdateNCR,
  onCreateNCR,
  onUpdateCAPA,
  onCreateCAPA,
  onUpdateCOA,
  onCreateCOA,
  openDrawer,
  closeDrawer,
  showToast,
}) => {
  // TanStack Query SSOT (Rule 1 & Rule 3)
  const { data: queryPlans } = useInspectionPlans();
  const { data: queryNcrs } = useNcrs();
  const { data: queryCapas } = useCapas();
  const { data: queryCoas } = useCoas();

  const saveNcrMutation = useSaveNcr();
  const saveCapaMutation = useSaveCapa();
  const saveCoaMutation = useSaveCoa();

  const baseInspectionPlans = (inspectionPlans && inspectionPlans.length > 0 ? inspectionPlans : queryPlans) || [];
  const baseNcrs = (ncrs && ncrs.length > 0 ? ncrs : queryNcrs) || [];
  const baseCapas = (capas && capas.length > 0 ? capas : queryCapas) || [];
  const baseCoas = (coas && coas.length > 0 ? coas : queryCoas) || [];

  const [localNcrs, setLocalNcrs] = useState<NonConformanceReport[]>(baseNcrs);
  const [localCapas, setLocalCapas] = useState<CapaReport[]>(baseCapas);
  const [localCoas, setLocalCoas] = useState<CertificateOfAnalysis[]>(baseCoas);
  // Rule #14: SSOT is the real API/DB — no hardcoded fallback.
  const [localWipRecords, setLocalWipRecords] = useState<WipInventoryRecord[]>(wipRecords);
  const [localQuarantineLots, setLocalQuarantineLots] = useState<QuarantineLotRecord[]>([]);

  useEffect(() => {
    if (baseNcrs.length > 0) setLocalNcrs(baseNcrs);
  }, [baseNcrs]);

  useEffect(() => {
    if (baseCapas.length > 0) setLocalCapas(baseCapas);
  }, [baseCapas]);

  useEffect(() => {
    if (baseCoas.length > 0) setLocalCoas(baseCoas);
  }, [baseCoas]);

  const effectiveInspectionPlans = baseInspectionPlans;
  const effectiveNcrs = localNcrs.length > 0 ? localNcrs : baseNcrs;
  const effectiveCapas = localCapas.length > 0 ? localCapas : baseCapas;
  const effectiveCoas = localCoas.length > 0 ? localCoas : baseCoas;

  const handleUpdateNCR = (updated: NonConformanceReport) => {
    setLocalNcrs((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
    saveNcrMutation.mutate(updated);
    onUpdateNCR?.(updated);
  };

  const handleCreateNCR = (created: NonConformanceReport) => {
    setLocalNcrs((prev) => [created, ...prev]);
    saveNcrMutation.mutate(created);
    onCreateNCR?.(created);
  };

  const handleUpdateCAPA = (updated: CapaReport) => {
    setLocalCapas((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    saveCapaMutation.mutate(updated);
    onUpdateCAPA?.(updated);
  };

  const handleCreateCAPA = (created: CapaReport) => {
    setLocalCapas((prev) => [created, ...prev]);
    saveCapaMutation.mutate(created);
    onCreateCAPA?.(created);
  };

  const handleUpdateCOA = (updated: CertificateOfAnalysis) => {
    setLocalCoas((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    saveCoaMutation.mutate(updated);
    onUpdateCOA?.(updated);
  };

  const handleCreateCOA = (created: CertificateOfAnalysis) => {
    setLocalCoas((prev) => [created, ...prev]);
    saveCoaMutation.mutate(created);
    onCreateCOA?.(created);
  };

  const handleUpdateWip = (record: WipInventoryRecord) => {
    setLocalWipRecords((prev) => prev.map((r) => (r.id === record.id ? record : r)));
    onUpdateWipRecord?.(record);
  };

  /* ----------------------------------------------------
     0. CONSOLIDATED STORE QUALITY CHECK (WIP / DEFLASH / ASSEMBLY)
  ---------------------------------------------------- */
  if (view === 'wipStoreQc' || view === 'storeQcCheck' || view === 'wipQcInspection') {
    return (
      <WipStoreQcInspectionView
        wipRecords={localWipRecords}
        items={items}
        workOrders={workOrders}
        onUpdateWipRecord={handleUpdateWip}
        onNavigate={onNavigate}
        showToast={showToast}
      />
    );
  }
  /* ----------------------------------------------------
     1. QUALITY COMMAND CENTER (DASHBOARD)
  ---------------------------------------------------- */
  if (view === 'qualityDash') {
    return (
      <QualityDashboardView
        inspectionPlans={effectiveInspectionPlans}
        ncrs={effectiveNcrs}
        capas={effectiveCapas}
        coas={effectiveCoas}
        onNavigate={onNavigate}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     2. INSPECTION PLANS & SAMPLING PROTOCOLS
  ---------------------------------------------------- */
  if (
    view === 'inspectionPlanList' ||
    view === 'inspectionPlanDetail' ||
    view === 'inspectionList' ||
    view === 'inspectionDetail'
  ) {
    return (
      <InspectionPlansView
        inspectionPlans={effectiveInspectionPlans}
        selectedId={selectedId}
        onNavigate={onNavigate}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     3. INCOMING RAW MATERIAL INSPECTION (IQC)
  ---------------------------------------------------- */
  if (view === 'incomingInspection' || view === 'qcExecution') {
    return (
      <IncomingInspectionView
        inspectionPlans={effectiveInspectionPlans}
        ncrs={effectiveNcrs}
        onNavigate={onNavigate}
        onCreateNCR={handleCreateNCR}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     4. IN-PROCESS STATISTICAL PROCESS CONTROL (SPC)
  ---------------------------------------------------- */
  if (view === 'spcMonitor' || view === 'spcAnalysis') {
    return (
      <SpcMonitorView
        onNavigate={onNavigate}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     5. FINAL PRODUCT RELEASE & COA TRIGGER (FQC)
  ---------------------------------------------------- */
  if (view === 'finalInspection') {
    return (
      <FinalInspectionView
        coas={effectiveCoas}
        ncrs={effectiveNcrs}
        onNavigate={onNavigate}
        onCreateNCR={handleCreateNCR}
        onCreateCOA={handleCreateCOA}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     6. NON-CONFORMANCE REPORTS (NCR) & 5-WHY RCA
  ---------------------------------------------------- */
  if (view === 'ncrList' || view === 'ncrDetail') {
    return (
      <NcrManagementView
        ncrs={effectiveNcrs}
        selectedId={selectedId}
        onNavigate={onNavigate}
        onUpdateNCR={handleUpdateNCR}
        onCreateNCR={handleCreateNCR}
        onCreateCAPA={handleCreateCAPA}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     7. 8D CAPA MANAGEMENT & EFFECTIVENESS
  ---------------------------------------------------- */
  if (view === 'capaList' || view === 'capaDetail') {
    return (
      <CapaManagementView
        capas={effectiveCapas}
        ncrs={effectiveNcrs}
        selectedId={selectedId}
        onNavigate={onNavigate}
        onUpdateCAPA={handleUpdateCAPA}
        onCreateCAPA={handleCreateCAPA}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     8. CERTIFICATE OF ANALYSIS (COA)
  ---------------------------------------------------- */
  if (view === 'qcoaList' || view === 'qcoaDetail' || view === 'coaDetail') {
    return (
      <CoaManagementView
        coas={effectiveCoas}
        selectedId={selectedId}
        onNavigate={onNavigate}
        onUpdateCOA={handleUpdateCOA}
        onCreateCOA={handleCreateCOA}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     9. GAUGE & METROLOGY CALIBRATION (MSA) & LAB EQUIPMENT
  ---------------------------------------------------- */
  if (view === 'calibrationList' || view === 'labEquipmentList' || view === 'calibrationTracker') {
    return (
      <CalibrationEquipmentView
        onNavigate={onNavigate}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     10. DOCUMENT CONTROL & QUALITY AUDITS (SQA)
  ---------------------------------------------------- */
  if (view === 'docControlList' || view === 'sqaAuditList') {
    return (
      <DocControlAuditView
        onNavigate={onNavigate}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
      />
    );
  }

  /* ----------------------------------------------------
     11. QUARANTINE & NON-CONFORMING STOCK HOLD (QUALITY HOLDS)
  ---------------------------------------------------- */
  if (view === 'qualityHolds' || view === 'quarantineHold') {
    return (
      <QuarantineHoldView
        lots={localQuarantineLots}
        onNavigate={onNavigate}
        openDrawer={openDrawer}
        closeDrawer={closeDrawer}
        showToast={showToast}
        onUpdateLot={(updated) => {
          setLocalQuarantineLots((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        }}
      />
    );
  }

  /* ----------------------------------------------------
     FALLBACK FOR OTHER QUALITY SCREENS
  ---------------------------------------------------- */
  return (
    <QualityDashboardView
      inspectionPlans={effectiveInspectionPlans}
      ncrs={effectiveNcrs}
      capas={effectiveCapas}
      coas={effectiveCoas}
      onNavigate={onNavigate}
      openDrawer={openDrawer}
      closeDrawer={closeDrawer}
      showToast={showToast}
    />
  );
};
