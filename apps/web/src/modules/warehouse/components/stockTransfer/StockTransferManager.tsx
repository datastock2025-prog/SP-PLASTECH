import React, { useState, useMemo } from 'react';
import {
  ArrowLeftRight,
  Plus,
  QrCode,
  RotateCcw,
  Wrench,
  ShieldCheck,
  Truck,
  FileText,
  Layers,
  AlertTriangle,
  CheckCircle2,
  Bell,
  Search,
  Building2,
  Calendar,
  Eye,
  Sliders,
  X,
  Factory,
} from 'lucide-react';
import {
  StockTransferRecord,
  ReturnableDCRecord,
  AssetMoldItem,
  TransferShortageNotification,
  MaintenanceWorkOrderDraft,
  UserRolePerspective,
} from '@/src/types/stockTransferTypes';
import {
  useStockTransferList,
  useSaveStockTransferRecord,
  useReturnableDcs,
  useSaveReturnableDc,
  useShortageNotifications,
  useSaveShortageNotification,
  useMaintenanceWorkOrders,
  useSaveMaintenanceWorkOrder,
} from '../../api/useStockTransferApi';
import { TransferDashboard } from './TransferDashboard';
import { CreateTransferWizard } from './CreateTransferWizard';
import { InboundReceiptScreen } from './InboundReceiptScreen';
import { ReturnableDCScreen } from './ReturnableDCScreen';
import { AssetMoldTransferScreen } from './AssetMoldTransferScreen';
import { InterPlantTaxComplianceScreen } from './InterPlantTaxComplianceScreen';
import { TransferTrackingAuditDrawer } from './TransferTrackingAuditDrawer';
import { IntraPlantRequisitionsView } from './IntraPlantRequisitionsView';

interface StockTransferManagerProps {
  onBackToWarehouse?: () => void;
}

export const StockTransferManager: React.FC<StockTransferManagerProps> = ({
  onBackToWarehouse,
}) => {
  // Global State — hydrated exclusively from PostgreSQL via the BFF (zero static seed).
  const { data: liveTransfers = [] } = useStockTransferList();
  const { data: liveReturnableDcs = [] } = useReturnableDcs();
  const { data: liveShortageNotifications = [] } = useShortageNotifications();
  const { data: liveMaintenanceWorkOrders = [] } = useMaintenanceWorkOrders();

  const saveTransferRecord = useSaveStockTransferRecord();
  const saveReturnableDc = useSaveReturnableDc();
  const saveShortageNotification = useSaveShortageNotification();
  const saveMaintenanceWorkOrder = useSaveMaintenanceWorkOrder();

  // Local optimistic overlay so the UI reflects writes instantly while the
  // server round-trip + query invalidation completes.
  const [transferOverlay, setTransferOverlay] = useState<StockTransferRecord[]>([]);
  const [returnableDcOverlay, setReturnableDcOverlay] = useState<ReturnableDCRecord[]>([]);
  const [shortageOverlay, setShortageOverlay] = useState<TransferShortageNotification[]>([]);
  const [maintenanceOverlay, setMaintenanceOverlay] = useState<MaintenanceWorkOrderDraft[]>([]);

  const transfers = useMemo<StockTransferRecord[]>(
    () => [...transferOverlay, ...(liveTransfers as StockTransferRecord[])],
    [transferOverlay, liveTransfers],
  );
  const returnableDcs = useMemo<ReturnableDCRecord[]>(
    () => [...returnableDcOverlay, ...(liveReturnableDcs as ReturnableDCRecord[])],
    [returnableDcOverlay, liveReturnableDcs],
  );
  const shortageNotifications = useMemo<TransferShortageNotification[]>(
    () => [...shortageOverlay, ...(liveShortageNotifications as TransferShortageNotification[])],
    [shortageOverlay, liveShortageNotifications],
  );
  const maintenanceWorkOrders = useMemo<MaintenanceWorkOrderDraft[]>(
    () => [...maintenanceOverlay, ...(liveMaintenanceWorkOrders as MaintenanceWorkOrderDraft[])],
    [maintenanceOverlay, liveMaintenanceWorkOrders],
  );

  // Navigation & View States
  const [currentTab, setCurrentTab] = useState<
    'DASHBOARD' | 'REQUISITIONS' | 'CREATE' | 'RECEIPT' | 'RETURNABLE' | 'ASSETS' | 'TAX_COMPLIANCE'
  >('DASHBOARD');
  const [selectedTransferForReceipt, setSelectedTransferForReceipt] = useState<string>('');
  const [activeTrackingTransfer, setActiveTrackingTransfer] = useState<StockTransferRecord | null>(null);

  // User Role Switcher for ERP testing
  const [currentUserRole, setCurrentRole] = useState<UserRolePerspective>('Logistics & Dispatch Manager');

  // Wizard Preselection (e.g. from Asset screen or Returnable screen)
  const [wizardPreselectedType, setWizardPreselectedType] = useState<any>(undefined);
  const [wizardPreselectedAsset, setWizardPreselectedAsset] = useState<AssetMoldItem | undefined>(undefined);

  // Toast System
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // HANDLERS — every write persists to PostgreSQL via the BFF and then applies
  // an optimistic overlay so the UI updates instantly.
  const handleSaveTransfer = (newTransfer: StockTransferRecord) => {
    setTransferOverlay((prev) => [newTransfer, ...prev]);
    saveTransferRecord.mutate(newTransfer as any);
    showToast(`Transfer Note ${newTransfer.id} generated and scheduled for dispatch.`);
    setCurrentTab('DASHBOARD');
  };

  const handlePostReceipt = (updatedTransfer: StockTransferRecord) => {
    setTransferOverlay((prev) => {
      const without = prev.filter((t) => t.id !== updatedTransfer.id);
      return [updatedTransfer, ...without];
    });
    saveTransferRecord.mutate(updatedTransfer as any);
  };

  const handleCreateShortageNotification = (notif: TransferShortageNotification) => {
    setShortageOverlay((prev) => [notif, ...prev]);
    saveShortageNotification.mutate(notif as any);
  };

  const handleCreateMaintenanceWorkOrder = (mwo: MaintenanceWorkOrderDraft) => {
    setMaintenanceOverlay((prev) => [mwo, ...prev]);
    saveMaintenanceWorkOrder.mutate(mwo as any);
  };

  const handleReceiveReturn = (dcId: string, returnedQty: number, condition: string) => {
    const target = returnableDcs.find((dc) => dc.id === dcId);
    if (target) {
      const newReturned = target.returnedQty + returnedQty;
      const newPending = Math.max(0, target.issuedQty - newReturned);
      const updated: ReturnableDCRecord = {
        ...target,
        returnedQty: newReturned,
        pendingReturnQty: newPending,
        agingStatus: newPending === 0 ? 'Closed (<15d)' : target.agingStatus,
      };
      setReturnableDcOverlay((prev) => [updated, ...prev.filter((dc) => dc.id !== dcId)]);
      saveReturnableDc.mutate(updated as any);
    }
    showToast(`Received ${returnedQty} units for ${dcId}. Added to Returnable Packaging Store.`);
  };

  const handleConvertToInvoice = (dcId: string, invoiceNumber: string) => {
    const target = returnableDcs.find((dc) => dc.id === dcId);
    if (target) {
      const updated: ReturnableDCRecord = {
        ...target,
        convertedToTaxInvoice: true,
        taxInvoiceNumber: invoiceNumber,
        pendingReturnQty: 0,
      };
      setReturnableDcOverlay((prev) => [updated, ...prev.filter((dc) => dc.id !== dcId)]);
      saveReturnableDc.mutate(updated as any);
    }
    showToast(`Generated Tax Invoice ${invoiceNumber} for unreturned DC ${dcId}.`);
  };

  const handleUpdateVehicleAndExtendEwb = (
    transferId: string,
    newVehicle: string,
    reason: string
  ) => {
    const target = transfers.find((t) => t.id === transferId);
    if (target) {
      const updatedTrail = [
        ...target.auditTrail,
        {
          id: `AUD-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          userName: 'Logistics Officer',
          userRole: currentUserRole,
          action: 'Vehicle Breakdown / E-Way Bill Extension',
          location: 'Highway NH-48 Transshipment Bay',
          deviceIp: '192.168.1.55',
          changesMade: `Replaced vehicle with ${newVehicle}. Reason: ${reason}. Extended EWB validity by 24h.`,
        },
      ];

      const updated: StockTransferRecord = {
        ...target,
        logistics: target.logistics
          ? {
              ...target.logistics,
              vehicleNumber: newVehicle,
              eWayBillValidUntil: '2026-09-15 23:59:00 (Extended)',
            }
          : undefined,
        auditTrail: updatedTrail,
      };
      setTransferOverlay((prev) => [updated, ...prev.filter((t) => t.id !== transferId)]);
      saveTransferRecord.mutate(updated as any);
    }

    if (activeTrackingTransfer && activeTrackingTransfer.id === transferId) {
      setActiveTrackingTransfer((prev) =>
        prev
          ? {
              ...prev,
              logistics: prev.logistics
                ? {
                    ...prev.logistics,
                    vehicleNumber: newVehicle,
                    eWayBillValidUntil: '2026-09-15 23:59:00 (Extended)',
                  }
                : undefined,
            }
          : null
      );
    }

    showToast(`Vehicle updated to ${newVehicle}. E-Way Bill extension synchronized with GST portal.`);
  };

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-800 pb-12 font-sans antialiased">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl border border-slate-800 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 text-xs font-semibold">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
          <button
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white ml-2 text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {/* Top Header & Perspective Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 shadow-2xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 w-full md:w-auto">
            {onBackToWarehouse && (
              <button
                onClick={onBackToWarehouse}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
              >
                &larr; Warehouse Hub
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900 tracking-tight">
                  Stock Transfer &amp; Movement System
                </h1>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                  GST &amp; E-Way Compliant
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Multi-Plant Logistics, Returnable DC Lifecycle &amp; Tooling Handover
              </p>
            </div>
          </div>

          {/* User Role Perspective Switcher */}
          <div className="flex items-center gap-2 text-xs w-full md:w-auto justify-end">
            <span className="text-slate-500 font-medium whitespace-nowrap">Role Perspective:</span>
            <select
              value={currentUserRole}
              onChange={(e) => {
                setCurrentRole(e.target.value as any);
                showToast(`Switched perspective to ${e.target.value}`);
              }}
              className="bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-blue-500 cursor-pointer"
            >
              <option value="Plant A Dispatcher">Plant A Dispatcher (Source)</option>
              <option value="Plant B Receiver">Plant B Receiver (Destination Dock)</option>
              <option value="Logistics & Dispatch Manager">Logistics &amp; Dispatch Manager</option>
              <option value="Tool Room Engineer">Tool Room Engineer (Asset/Mold)</option>
              <option value="Finance & Tax Auditor">Finance &amp; Tax Auditor</option>
            </select>
          </div>
        </div>

        {/* Global Navigation Tabs (All Modules) */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto border-t border-slate-100">
          {[
            { id: 'DASHBOARD', label: 'Transfer Dashboard', icon: Layers },
            { id: 'REQUISITIONS', label: 'Schedule Requisitions & CMR', icon: Factory },
            { id: 'CREATE', label: 'Create Transfer (Wizard)', icon: Plus },
            { id: 'RECEIPT', label: 'Inbound Receipt & GRN', icon: QrCode },
            { id: 'RETURNABLE', label: 'Returnable Packaging DCs', icon: RotateCcw },
            { id: 'ASSETS', label: 'Asset & Mold Registry', icon: Wrench },
            { id: 'TAX_COMPLIANCE', label: 'Inter-Plant Tax & E-Way', icon: ShieldCheck },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  if (tab.id === 'CREATE') {
                    setWizardPreselectedType(undefined);
                    setWizardPreselectedAsset(undefined);
                  }
                  setCurrentTab(tab.id as any);
                }}
                className={`py-3 px-3.5 text-xs font-bold border-b-2 whitespace-nowrap flex items-center gap-1.5 transition-colors ${
                  isActive
                    ? 'border-blue-600 text-blue-600 bg-blue-50/40'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-blue-600' : 'text-slate-400'}`} />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {/* Shortage Notification Banner (Edge Case 1 Notification) */}
        {shortageNotifications.length > 0 && (
          <div className="mb-6 p-3.5 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <strong>Active Shortage Alert:</strong> Transfer{' '}
                <span className="font-mono font-bold">{shortageNotifications[0].transferNumber}</span> has a shortage
                of <span className="font-bold">{shortageNotifications[0].shortQty} units</span>. Automatic notification
                routed to Finance. Transfer is blocked from closing until decision.
              </div>
            </div>
            <button
              onClick={() => {
                setSelectedTransferForReceipt(shortageNotifications[0].transferNumber);
                setCurrentTab('RECEIPT');
              }}
              className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg text-xs transition-colors shrink-0 shadow-2xs"
            >
              Inspect Shortage Record
            </button>
          </div>
        )}

        {/* Maintenance Work Order Alert (Edge Case 3 Mold Damaged) */}
        {maintenanceWorkOrders.length > 0 && (
          <div className="mb-6 p-3.5 bg-rose-50 border border-rose-200 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5 text-rose-900">
              <Wrench className="w-5 h-5 text-rose-600 shrink-0" />
              <div>
                <strong>Critical Tooling Damage:</strong> Work Order{' '}
                <span className="font-mono font-bold">{maintenanceWorkOrders[0].id}</span> generated for mold{' '}
                <strong>{maintenanceWorkOrders[0].assetId}</strong>. Asset is blocked from production mounting. Insurance
                draft: <span className="font-mono">{maintenanceWorkOrders[0].insuranceClaimDraftNo}</span>.
              </div>
            </div>
            <button
              onClick={() => setCurrentTab('ASSETS')}
              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-xs transition-colors shrink-0 shadow-2xs"
            >
              View Asset Passport
            </button>
          </div>
        )}

        {/* View Routing */}
        {currentTab === 'DASHBOARD' && (
          <TransferDashboard
            transfers={transfers}
            returnableDcs={returnableDcs}
            shortageNotifications={shortageNotifications}
            role={currentUserRole}
            currentUserRole={currentUserRole}
            onNavigateTab={(tab, transferId) => {
              if (tab === 'RECEIPT' || tab === 'receipt') {
                if (transferId) setSelectedTransferForReceipt(transferId);
                setCurrentTab('RECEIPT');
              } else if (tab === 'REQUISITIONS' || tab === 'requisitions') {
                setCurrentTab('REQUISITIONS');
              } else if (tab === 'RETURNABLE' || tab === 'returnable') {
                setCurrentTab('RETURNABLE');
              } else if (tab === 'ASSETS' || tab === 'assets') {
                setCurrentTab('ASSETS');
              } else if (tab === 'TAX_COMPLIANCE' || tab === 'tax') {
                setCurrentTab('TAX_COMPLIANCE');
              } else if (tab === 'CREATE' || tab === 'create') {
                setCurrentTab('CREATE');
              } else {
                setCurrentTab('DASHBOARD');
              }
            }}
            onOpenCreateModal={() => {
              setWizardPreselectedType(undefined);
              setWizardPreselectedAsset(undefined);
              setCurrentTab('CREATE');
            }}
            onOpenQuickCreate={(type) => {
              setWizardPreselectedType(type);
              setWizardPreselectedAsset(undefined);
              setCurrentTab('CREATE');
            }}
            onOpenScanModal={() => {
              setCurrentTab('RECEIPT');
            }}
            onSelectTransferForReceipt={(transferId) => {
              setSelectedTransferForReceipt(transferId);
              setCurrentTab('RECEIPT');
            }}
            onSelectTransferForTracking={(transfer) => {
              setActiveTrackingTransfer(transfer);
            }}
            showToast={showToast}
          />
        )}

        {/* Task-1, Task-4, Task-5, Task-6: Requisitions & PRD-UNIT-1 View */}
        {currentTab === 'REQUISITIONS' && (
          <IntraPlantRequisitionsView
            onTransferCMRSuccess={(cmr, mixRef) => {
              const newTransferRecord: StockTransferRecord = {
                id: `ISTN-2026-${Math.floor(10000 + Math.random() * 90000)}`,
                transferType: 'INTRA_PLANT',
                status: 'Dispatched / In Transit',
                sourcePlant: 'Unit 1 - Pimpri Auto-Plastics',
                destPlant: 'Unit 1 - Pimpri Auto-Plastics',
                sourceStore: 'Pimpri RM Warehouse (Silo & Bagged)',
                destStore: 'PRD-UNIT-1 (Production Store Unit 1 - Shop Floor Hopper & Mixing Bay)',
                createdDate: cmr.scheduleDate,
                expectedDeliveryDate: cmr.scheduleDate,
                department: 'Injection Molding Shop Floor',
                requestedBy: `Production Shift In-Charge (${cmr.shift})`,
                priority: 'Urgent',
                remarks: `BOM Mixing Material Issue for Schedule ${cmr.scheduleNumber} / Finished Good ${cmr.finishedGoodSku}. Mixing Ref: ${mixRef}`,
                items: cmr.mixingMaterials.map((mat) => ({
                  id: `ITEM-${mat.materialSku}`,
                  itemCode: mat.materialSku,
                  itemName: mat.materialName,
                  materialType: 'RM',
                  batchLotNumber: mat.lotNumber,
                  uom: mat.uom,
                  availableStock: mat.requiredQtyKg * 2,
                  transferQty: mat.requiredQtyKg,
                  pickLocation: 'SILO-01-A / VAULT-B-01',
                  standardCost: mat.unitCostInr,
                  hsnCode: '39021000',
                  gstRatePct: 0,
                })),
                auditTrail: [
                  {
                    id: `AUD-${Date.now()}`,
                    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    userName: 'Warehouse Dispatcher',
                    userRole: currentUserRole,
                    action: 'CMR Mixing Material Transferred',
                    location: 'Pimpri Central RM Store',
                    deviceIp: '192.168.1.12',
                    changesMade: `Dispatched ${cmr.mixingMaterials.length} materials to PRD-UNIT-1 for Schedule ${cmr.scheduleNumber}. Assigned Mixing Ref: ${mixRef}`,
                  },
                ],
              };
              setTransferOverlay((prev) => [newTransferRecord, ...prev]);
              saveTransferRecord.mutate(newTransferRecord as any);
            }}
            onReturnSuccess={(ret) => {
              const returnTransfer: StockTransferRecord = {
                id: `MRN-2026-${Math.floor(10000 + Math.random() * 90000)}`,
                transferType: 'INTRA_PLANT',
                status: 'Received / Completed',
                sourcePlant: 'Unit 1 - Pimpri Auto-Plastics',
                destPlant: 'Unit 1 - Pimpri Auto-Plastics',
                sourceStore: 'PRD-UNIT-1 (Production Store Unit 1)',
                destStore: 'Pimpri RM Warehouse (WH-RM-01 Silo Zone A)',
                createdDate: ret.returnDate,
                expectedDeliveryDate: ret.returnDate,
                actualDeliveryDate: ret.returnDate,
                department: 'Injection Molding Shop Floor',
                requestedBy: ret.authorizedBy,
                priority: 'Routine',
                remarks: `Material Return from PRD-UNIT-1. Mixing Ref: ${ret.mixingReferenceNumber} (${ret.notes})`,
                items: ret.returnedItems.map((item) => ({
                  id: `ITEM-${item.sku}`,
                  itemCode: item.sku,
                  itemName: item.name,
                  materialType: 'RM',
                  batchLotNumber: item.lotNumber,
                  uom: item.uom,
                  availableStock: item.returnedQty,
                  transferQty: item.returnedQty,
                  receivedQty: item.returnedQty,
                  acceptedQty: item.returnedQty,
                  pickLocation: 'PRD-UNIT-1-BAY',
                  standardCost: item.unitCostInr,
                  hsnCode: '39021000',
                  gstRatePct: 0,
                })),
                auditTrail: [
                  {
                    id: `AUD-${Date.now()}`,
                    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
                    userName: ret.receivedBy,
                    userRole: currentUserRole,
                    action: 'Material Return Reconciled in Main Warehouse',
                    location: 'Main RM Store',
                    deviceIp: '192.168.1.15',
                    changesMade: `Reconciled ${ret.returnedItems.length} returned items from PRD-UNIT-1 referencing ${ret.mixingReferenceNumber}.`,
                  },
                ],
              };
              setTransferOverlay((prev) => [returnTransfer, ...prev]);
              saveTransferRecord.mutate(returnTransfer as any);
            }}
            showToast={showToast}
          />
        )}

        {currentTab === 'CREATE' && (
          <CreateTransferWizard
            currentUserRole={currentUserRole}
            initialType={wizardPreselectedType}
            preselectedType={wizardPreselectedType}
            preselectedAsset={wizardPreselectedAsset}
            onSaveTransfer={handleSaveTransfer}
            onCancel={() => setCurrentTab('DASHBOARD')}
            showToast={showToast}
          />
        )}

        {currentTab === 'RECEIPT' && (
          <InboundReceiptScreen
            transfers={transfers}
            selectedTransferId={selectedTransferForReceipt}
            currentUserRole={currentUserRole}
            onPostReceipt={handlePostReceipt}
            onCreateShortageNotification={handleCreateShortageNotification}
            onCreateMaintenanceWorkOrder={handleCreateMaintenanceWorkOrder}
            onNavigateTab={(tab: string) => setCurrentTab(tab as any)}
            showToast={showToast}
          />
        )}

        {currentTab === 'RETURNABLE' && (
          <ReturnableDCScreen
            returnableDcs={returnableDcs}
            currentUserRole={currentUserRole}
            onReceiveReturn={handleReceiveReturn}
            onConvertToInvoice={handleConvertToInvoice}
            onOpenCreateModal={() => {
              setWizardPreselectedType('RETURNABLE_DC');
              setCurrentTab('CREATE');
            }}
            showToast={showToast}
          />
        )}

        {currentTab === 'ASSETS' && (
          <AssetMoldTransferScreen
            transfers={transfers}
            currentUserRole={currentUserRole}
            onInitiateAssetTransfer={(asset) => {
              setWizardPreselectedType('ASSET_MOLD');
              setWizardPreselectedAsset(asset);
              setCurrentTab('CREATE');
            }}
            onSelectTransferForTracking={(transfer) => {
              setActiveTrackingTransfer(transfer);
            }}
            showToast={showToast}
          />
        )}

        {currentTab === 'TAX_COMPLIANCE' && (
          <InterPlantTaxComplianceScreen
            transfers={transfers}
            currentUserRole={currentUserRole}
            onSelectTransferForTracking={(transfer) => {
              setActiveTrackingTransfer(transfer);
            }}
            showToast={showToast}
          />
        )}
      </main>

      {/* Screen 8: Transfer Tracking & Audit Drawer (Who, When, Where Matrix + Timeline) */}
      {activeTrackingTransfer && (
        <TransferTrackingAuditDrawer
          transfer={activeTrackingTransfer}
          currentUserRole={currentUserRole}
          onClose={() => setActiveTrackingTransfer(null)}
          onUpdateVehicleAndExtendEwb={handleUpdateVehicleAndExtendEwb}
          showToast={showToast}
        />
      )}
    </div>
  );
};
