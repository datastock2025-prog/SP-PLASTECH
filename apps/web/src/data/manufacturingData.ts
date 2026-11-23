// ============================================================================
// Manufacturing domain types (Rule #14 — Enterprise Data-Sourcing)
// ============================================================================
// This module previously also exported the mock arrays `INITIAL_MOLDS`,
// `INITIAL_EBR_RECORDS`, `INITIAL_CHANGEOVERS` and `INITIAL_OPERATOR_LOGS`.
// Those hardcoded business literals have been removed: molds/tooling now read
// the real `asset_mold_registry` table via the `/molds` resource route (see
// `frontend/src/modules/manufacturing/api/useManufacturing.ts` → `useMolds`),
// and the other datasets are sourced from their live endpoints. Only the
// shared view-model types remain here.

export interface MoldMaster {
  id: string;
  assetTag: string;
  name: string;
  type: 'Injection Mold' | 'Blow Mold' | 'Extrusion Die' | 'Thermoforming Tool';
  cavities: number;
  activeCavities: number;
  hotRunner: 'Yudo Valve Gate 8-Drop' | 'Synventive Hot Half' | 'Cold Runner 2-Plate' | 'Husky UltraFlow' | 'Direct Gated Hot Tip';
  steelType: 'P20 Pre-hardened' | 'H13 Through-hardened (52 HRC)' | 'S136 Mirror Stainless' | 'NAK80 High Polish';
  manufacturer: string;
  purchaseDate: string;
  purchaseCost: number;
  expectedLifeShots: number;
  currentShotCount: number;
  currentShots?: number;
  runnerType?: string;
  tonnage?: string | number;
  shotsSinceLastPM: number;
  pmIntervalShots: number;
  status: 'available' | 'in_use' | 'maintenance' | 'repair' | 'retired' | 'in_production';
  assignedMachine?: string;
  assignedWO?: string;
  storageLocation: string;
  compatibleProducts: string[];
  lastServiceDate: string;
  lastTechnician: string;
  scrapRatePct: number;
  averageCycleTimeSec: number;
  maintenanceHistory: Array<{
    date: string;
    type: 'Cleaning & Degreasing' | 'Cavity Polish' | 'Ejector Pin Replacement' | 'Hot Runner Heater Change' | 'Core Refurbishment';
    technician: string;
    shotsAtService: number;
    cost: number;
    notes: string;
  }>;
}

export interface ElectronicBatchRecord {
  id: string;
  batchLotNumber: string;
  itemCode: string;
  itemName: string;
  workOrderRef: string;
  machineId: string;
  moldId: string;
  productionDate: string;
  shift: string;
  leadOperator: string;
  supervisor: string;
  qaApprover?: string;
  status: 'In Progress' | 'Complete' | 'Approved' | 'Rejected' | 'Released';
  targetQty: number;
  goodQty: number;
  scrapQty: number;
  reworkQty: number;
  yieldPct: number;
  environmental: {
    ambientTempC: number;
    relativeHumidityPct: number;
    dewPointC: number;
    dryingHopperTempC: number;
  };
  recipeVerification: Array<{
    ingredientCode: string;
    description: string;
    bomQtyKg: number;
    actualDosedKg: number;
    lotNumber: string;
    verifiedBy: string;
    status: 'Verified' | 'Pending';
  }>;
  processCheckpoints: Array<{
    time: string;
    tempZ1: number;
    tempZ2: number;
    tempZ3: number;
    tempZ4: number;
    nozzleTemp: number;
    moldTemp: number;
    injPressureBar: number;
    screwRpm: number;
    cycleTimeSec: number;
    inSpec: boolean;
    operatorInitials: string;
  }>;
  qualityGateChecks: Array<{
    checkpoint: string;
    sampleSize: number;
    nominal: string;
    tolerance: string;
    measuredAvg: string;
    result: 'Pass' | 'Fail';
    tester: string;
    time: string;
  }>;
  deviations: Array<{
    id: string;
    description: string;
    severity: 'Minor' | 'Major';
    correctiveAction: string;
    approvedBy: string;
  }>;
  digitalSignatures: Array<{
    role: string;
    signer: string;
    timestamp: string;
    signatureHash: string;
    status: 'Signed' | 'Pending';
  }>;
}

export interface ChangeoverScheduleItem {
  id: string;
  machineId: string;
  fromProduct: { code: string; name: string; color: string; colorHex: string; resin: string; mold: string };
  toProduct: { code: string; name: string; color: string; colorHex: string; resin: string; mold: string };
  scheduledStartTime: string;
  estimatedDurationMin: number;
  actualDurationMin?: number;
  changeoverType: 'Color Change' | 'Mold + Color Change' | 'Resin Transition' | 'Tool Insert Swap';
  sequencePenalty: 'Optimal (Light-to-Dark)' | 'Sub-optimal (Dark-to-Light: Heavy Purge Required)' | 'Standard';
  estimatedPurgeWasteKg: number;
  status: 'Scheduled' | 'In Progress' | 'Completed';
  checklist: Array<{
    id: string;
    step: string;
    category: 'Internal (Machine Stopped)' | 'External (While Running)';
    estimatedMin: number;
    actualMin?: number;
    completed: boolean;
    operator?: string;
  }>;
}
