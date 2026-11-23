// ============================================================================
// DOMAIN MODULE: MEP (MECHANICAL, ELECTRICAL, PLUMBING) & FACILITIES
// Modular Monolithic Architecture — Reboot ERP
// ============================================================================

export {
  MaintenanceViews,
  MepViews,
  useMaintenance,
  useMaintenanceWorkOrders,
  useSaveMaintenanceWorkOrder,
  useEquipmentAssets,
  useMepWorkOrders,
  useSaveMepWorkOrder,
  useMolds,
  maintenanceApi,
  maintenanceRoutes,
  MepOperationsDash,
  MepMechanicalView,
  MepElectricalView,
  MepPlumbingWaterView,
  MepHvacCleanroomView,
  MepWorkOrdersView,
} from '../maintenance';

export type {
  MepEquipment,
  MepAlarm,
  MepEnergyReading,
  MepUtilityReading,
  MepWorkOrder,
  MepCleanroomZone,
} from '../../types';
