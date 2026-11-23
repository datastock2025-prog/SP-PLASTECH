import React, { useState } from 'react';
import {
  ItemMaster,
  BomMaster,
  ApprovalStatus,
  AuthUser,
} from '@/src/types';
import {
  Plus,
  Edit2,
  Printer,
  ArrowLeft,
  Check,
  Sparkles,
  Layers,
  History,
  ShieldCheck,
  Box,
  Sliders,
  FileText,
  Download,
  Upload,
  Paperclip,
  Cpu,
  Package,
  Factory,
} from 'lucide-react';
import { getWarehouseStockItem } from '@/src/hooks/useWarehouse';
import { renderRoutingBadge } from '../components/ItemMasterGridRow';
import { ItemAuditHistoryTab } from '../components/ItemAuditHistoryTab';
import { ItemApprovalTab } from '../components/ItemApprovalTab';
// CIRC-001: import the shared normaliser from the leaf module, not `./MasterDataViews`
// (which lazily imports this file — that mutual import was a circular dependency).
import { normalizeItemMaster } from '../normalizeItem';

export interface ItemDetailViewProps {
  selectedCode?: string;
  itemDetailData?: ItemMaster;
  isItemDetailLoading: boolean;
  normalizedItems: ItemMaster[];
  items: ItemMaster[];
  boms: BomMaster[];
  currentUser?: AuthUser | null;
  canApproveItem: boolean;
  isSuperAdmin: boolean;
  onNavigate: (view: string, param?: any, isNavTraversing?: boolean | string) => void;
  setQuickModifyItem: (item: ItemMaster | null) => void;
  handleOpenEditItemWizard: (item: ItemMaster) => void;
  setAuditTarget: (target: { type?: string; code?: string; name?: string }) => void;
  setIsAuditModalOpen: (open: boolean) => void;
  handlePrintLabel: (item: ItemMaster) => void;
  handleOpenMfgBomWizard: (item: ItemMaster) => void;
  handleApproveItem: (item: ItemMaster) => void;
  handleRejectItem: (item: ItemMaster) => void;
  handleSubmitForApproval: (item: ItemMaster) => void;
  setPurchasingSpecsItem: (item: ItemMaster | null) => void;
  setIsPurchasingSpecsModalOpen: (open: boolean) => void;
  renderStatusBadge: (status: string) => React.ReactNode;
  renderApprovalBadge: (approval: ApprovalStatus, itm?: ItemMaster) => React.ReactNode;
  showToast: (msg: string) => void;
}

export const ItemDetailView: React.FC<ItemDetailViewProps> = ({
  selectedCode,
  itemDetailData,
  isItemDetailLoading,
  normalizedItems,
  items,
  boms,
  currentUser,
  canApproveItem,
  isSuperAdmin,
  onNavigate,
  setQuickModifyItem,
  handleOpenEditItemWizard,
  setAuditTarget,
  setIsAuditModalOpen,
  handlePrintLabel,
  handleOpenMfgBomWizard,
  handleApproveItem,
  handleRejectItem,
  handleSubmitForApproval,
  setPurchasingSpecsItem,
  setIsPurchasingSpecsModalOpen,
  renderStatusBadge,
  renderApprovalBadge,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState<string>('Overview');

  const effectiveCode = typeof selectedCode === 'object' ? (selectedCode as any)?.code : selectedCode;

  const found =
    (itemDetailData &&
    (itemDetailData.code === effectiveCode ||
      String(itemDetailData.code).toLowerCase() === String(effectiveCode).toLowerCase())
      ? itemDetailData
      : null) ||
    normalizedItems.find(
      (i) => i.code === effectiveCode || (effectiveCode && i.code?.toLowerCase() === String(effectiveCode).toLowerCase())
    ) ||
    (items || []).find(
      (i) => i.code === effectiveCode || (effectiveCode && i.code?.toLowerCase() === String(effectiveCode).toLowerCase())
    ) ||
    itemDetailData ||
    (effectiveCode ? null : normalizedItems.length > 0 ? normalizedItems[0] : null);

  if (isItemDetailLoading && !found && effectiveCode) {
    return (
      <div className="space-y-5 max-w-[1500px] mx-auto pb-8">
        <div
          className="back-link cursor-pointer flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
          onClick={() => onNavigate('itemList')}
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Item Master
        </div>
        <div className="w-full p-4 md:p-6 space-y-4 animate-pulse">
          <div className="h-9 w-64 bg-slate-200 rounded-lg" />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="p-4 rounded-xl bg-white border border-[#E4E0D6] space-y-2">
                <div className="h-3 bg-slate-200 rounded w-1/2" />
                <div className="h-6 bg-slate-200 rounded w-3/4" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const item = found ? normalizeItemMaster(found) : null;

  if (!item) {
    return (
      <div className="space-y-5">
        <div className="back-link" onClick={() => onNavigate('itemList')}>
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Item Master
        </div>
        <div className="p-12 text-center bg-white rounded-xl border border-[#E4E0D6] shadow-xs">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-slate-100 text-slate-500 mb-3">
            <Box className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-[#14213D] mb-1">Item Not Found in Catalog</h3>
          <p className="text-xs text-[#6B7280] max-w-sm mx-auto mb-4">
            The requested item code {effectiveCode ? `"${effectiveCode}"` : ''} is not available or the master catalog is currently empty.
          </p>
          <button className="btn btn-sm btn-primary" onClick={() => onNavigate('itemList')}>
            Return to Catalog
          </button>
        </div>
      </div>
    );
  }

  const isFg = item.type === 'Finished Good' || item.type === 'Semi-Finished Good';
  const itemBoms = boms.filter((b) => (b.lines || []).some((l) => l.item === item.code) || b.parent === item.code);
  const cycle = Number(item.standardCycleTime || item.cycleTime || (item as any).cycle_time || (item as any).cycle_time_seconds || (item as any).standard_cycle_time || 0);
  const cavities = Math.max(1, Number(item.cavityCount || (item as any).cavity_count || 1));
  const partWt = Number(item.partWeightGrams || (item as any).part_weight_grams || item.netWeightGrams || 0);
  const runnerWt = Number(item.runnerWeightGrams || (item as any).runner_weight_grams || 0);
  const singleShotWt = Number((partWt + runnerWt).toFixed(2));
  const totalMoldShotWt = Number(((partWt * cavities) + runnerWt).toFixed(2));
  const hourlyOutput = cycle > 0 ? Math.round((3600 / cycle) * cavities) : 0;
  const whStockItem = getWarehouseStockItem(item.code);
  const itemLots = whStockItem?.lots || [];

  const tabs = [
    'Overview',
    'Inventory',
    'Purchasing',
    'Quality',
    isFg ? 'Cycle Time & Mold Spec' : 'Material & Rheology Specs',
    'BOM usage',
    'Documents',
    'Barcode / Label',
    'Approval',
    'Audit history',
  ];

  return (
    <div className="space-y-5 max-w-[1500px] mx-auto pb-8">
      <div className="back-link" onClick={() => onNavigate('itemList')}>
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Item Master
      </div>

      {/* Detail Header */}
      <div className="detail-header">
        <div className="dh-left">
          <div className="item-thumb overflow-hidden">
            {(item as any).imageUrl ? (
              <img src={(item as any).imageUrl} alt={item.name} className="w-full h-full object-cover rounded-lg" />
            ) : (
              item.icon
            )}
          </div>
          <div>
            <div className="dh-title flex items-center gap-2 flex-wrap">
              <h2>{item.name}</h2>
              {renderStatusBadge(item.status)}
              {renderApprovalBadge(item.approval, item)}
              {renderRoutingBadge(item)}
            </div>
            <div className="dh-meta">
              <div className="m">
                Item Code: <b>{item.code}</b>
              </div>
              <div className="m">
                Type: <b>{item.type}</b>
              </div>
              <div className="m flex items-center gap-1">
                <Factory className="w-3 h-3 text-[#0F8B8D]" />
                Plant: <b>{item.plant || 'Plant 1 - Pimpri Auto-Hub'}</b>
              </div>
              <div className="m">
                Category: <b>{item.cat || '—'}</b>
              </div>
              <div className="m">
                Warehouse: <b>{item.wh || 'FG-WH-01'}</b>
              </div>
              <div className="m">
                Fitment / Mold: <b>{item.moldToolId ? `${item.moldToolId}${isFg ? ` (${cavities} Cav)` : ''}` : 'MOLD-001'}</b>
              </div>
            </div>
          </div>
        </div>
        <div className="dh-actions">
          <button className="btn btn-sm btn-ghost" onClick={() => setQuickModifyItem(item)}>
            <Edit2 className="w-3.5 h-3.5 text-[#E8622C]" /> Quick Modify
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => handleOpenEditItemWizard(item)}>
            <Sliders className="w-3.5 h-3.5" /> 10-Step Wizard
          </button>
          <button
            className="btn btn-sm btn-ghost flex items-center gap-1.5"
            onClick={() => {
              setAuditTarget({ type: 'ITEM_MASTER', code: item.code, name: item.name });
              setIsAuditModalOpen(true);
            }}
            title="View change & approval ledger for this item"
          >
            <History className="w-3.5 h-3.5 text-[#0F8B8D]" /> Change Ledger
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => handlePrintLabel(item)}>
            <Printer className="w-3.5 h-3.5" /> Print Label
          </button>
          {isFg && (
            <button
              className="btn btn-sm btn-primary flex items-center gap-1.5 shadow-sm"
              onClick={() => handleOpenMfgBomWizard(item)}
            >
              <Layers className="w-3.5 h-3.5" /> Create Manufacturing BOM
            </button>
          )}
          {item.approval !== 'approved' && (
            <button
              className="btn btn-sm btn-ghost border-[#E4E0D6] text-emerald-700 bg-emerald-50 hover:bg-emerald-100 font-bold"
              onClick={() => handleApproveItem(item)}
            >
              <Check className="w-3.5 h-3.5" /> Approve &amp; Release
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="kpi-row">
        {isFg ? (
          <>
            <div className="kpi-card">
              <div className="lbl">Std Cycle Time</div>
              <div className="val text-lg">{cycle > 0 ? `${cycle}s` : '—'}</div>
            </div>
            <div className="kpi-card">
              <div className="lbl">Est. Hourly Output</div>
              <div className="val text-lg text-emerald-700">{hourlyOutput > 0 ? `${hourlyOutput} pcs/h` : '—'}</div>
            </div>
          </>
        ) : item.type === 'Raw Material' || item.type === 'Regrind' ? (
          <>
            <div className="kpi-card">
              <div className="lbl">Melt Flow Index</div>
              <div className="val text-lg font-mono">{item.mfi || '—'}</div>
            </div>
            <div className="kpi-card">
              <div className="lbl">Density Gradient</div>
              <div className="val text-lg font-mono text-emerald-700">{item.density || '—'}</div>
            </div>
          </>
        ) : item.type === 'Masterbatch' || item.type === 'Colorant' || item.type === 'Additive' ? (
          <>
            <div className="kpi-card">
              <div className="lbl">Target Dosage (LDR)</div>
              <div className="val text-lg font-mono">{item.masterbatchDosage || '—'}</div>
            </div>
            <div className="kpi-card">
              <div className="lbl">Heat Stability</div>
              <div className="val text-lg font-mono text-emerald-700">{item.heatStability || '—'}</div>
            </div>
          </>
        ) : item.type === 'Packing' ? (
          <>
            <div className="kpi-card">
              <div className="lbl">Box Dimensions</div>
              <div className="val text-sm font-mono truncate">{item.boxDimensions || '—'}</div>
            </div>
            <div className="kpi-card">
              <div className="lbl">Packaging Standard</div>
              <div className="val text-sm font-semibold text-emerald-700 truncate">{item.packagingStandard || '—'}</div>
            </div>
          </>
        ) : (
          <>
            <div className="kpi-card">
              <div className="lbl">Lead Time</div>
              <div className="val text-lg font-mono">{item.leadTime || '—'}</div>
            </div>
            <div className="kpi-card">
              <div className="lbl">Safety Stock</div>
              <div className="val text-lg font-mono text-emerald-700">{item.safetyStock ? `${item.safetyStock} ${item.baseUOM || 'EA'}` : '0 EA'}</div>
            </div>
          </>
        )}
        <div className="kpi-card">
          <div className="lbl">BOM References</div>
          <div className="val text-lg">{itemBoms.length}</div>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="tabs">
        {tabs.map((tab) => (
          <div
            key={tab}
            className={`tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </div>
        ))}
      </div>

      {/* Tab 1: Overview */}
      {activeTab === 'Overview' && (
        <div className="space-y-5">
          {isFg ? (
            <div className="p-5 bg-white rounded-2xl border border-blue-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-blue-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
                    <Cpu className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      Finished Good &mdash; Injection Molding Tooling &amp; Process Parameters
                    </h3>
                    <p className="text-xs text-gray-500">
                      Core rheology, cycle timing, mold cavity metrics, and automatic shot weight balancing.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  MOLD SPEC GATE
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Cycle Time (seconds) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{cycle > 0 ? `${cycle} sec` : '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Part Weight (grams/pc) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{partWt > 0 ? `${partWt} g` : (item as any).part_weight_grams ? `${(item as any).part_weight_grams} g` : '0 g'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Mold Cavities (count) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{cavities > 0 ? `${cavities} cav` : '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Runner Weight (grams) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{runnerWt > 0 ? `${runnerWt} g` : '0 g'}</span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-gradient-to-r from-blue-50/70 via-emerald-50/50 to-teal-50/60 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <Sparkles className="w-4 h-4 text-blue-600" />
                    <strong className="text-[#14213D]">Calculated Shot Weight:</strong>
                    <span className="px-2.5 py-0.5 rounded-md bg-white border border-blue-200 font-mono font-bold text-blue-800">
                      {singleShotWt > 0 ? `${singleShotWt} g / pc shot` : '—'}
                    </span>
                    <span className="text-gray-400">&bull;</span>
                    <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 font-mono font-bold text-emerald-800">
                      {totalMoldShotWt > 0 ? `${totalMoldShotWt} g (Total ${cavities}-Cavity Shot)` : '—'}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-600 font-mono">
                    Formula: Part Weight ({partWt}g) + Runner Weight ({runnerWt}g) = {singleShotWt}g &bull; ({partWt}g &times; {cavities} Cavities) + {runnerWt}g = {totalMoldShotWt}g Total Mold Shot
                  </div>
                </div>

                <div className="text-right flex-shrink-0 pl-4 border-l border-blue-200/80">
                  <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">Est. Hourly Output</span>
                  <span className="text-base font-mono font-bold text-emerald-700">{hourlyOutput > 0 ? `${hourlyOutput} pcs / hr` : '—'}</span>
                </div>
              </div>
            </div>
          ) : item.type === 'Raw Material' || item.type === 'Regrind' ? (
            <div className="p-5 bg-white rounded-2xl border border-emerald-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                    <Layers className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      Raw Polymer Feedstock &mdash; Rheology &amp; Technical Parameters
                    </h3>
                    <p className="text-xs text-gray-500">
                      Resin grade, melt flow rate, density index, and moisture pre-drying limits.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  RESIN FEEDSTOCK
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Polymer Grade *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.polymerGrade || item.resinType || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Melt Flow Index (MFI) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.mfi || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Specific Density *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.density || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Moisture Limit</span>
                  <span className="font-mono text-base font-bold text-emerald-700">{item.moistureLimit || '—'}</span>
                </div>
              </div>
            </div>
          ) : item.type === 'Masterbatch' || item.type === 'Colorant' || item.type === 'Additive' ? (
            <div className="p-5 bg-white rounded-2xl border border-purple-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-purple-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      Colorant &amp; Additive Masterbatch Formulation
                    </h3>
                    <p className="text-xs text-gray-500">
                      Target let-down ratio (LDR), carrier resin compatibility, and heat stability thresholds.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-purple-50 text-purple-700 border border-purple-200">
                  COLOR MASTERBATCH
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Carrier Resin *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.carrierResin || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Shade / Color Name *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.color || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Target Dosage (LDR %) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.masterbatchDosage || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Heat Stability</span>
                  <span className="font-mono text-base font-bold text-purple-700">{item.heatStability || '—'}</span>
                </div>
              </div>
            </div>
          ) : item.type === 'Packing' ? (
            <div className="p-5 bg-white rounded-2xl border border-amber-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-amber-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      Packaging Engineering &amp; Logistics Specifications
                    </h3>
                    <p className="text-xs text-gray-500">
                      Box standards, dimensional tolerances, palletizing schemes, and burst test ratings.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-amber-50 text-amber-700 border border-amber-200">
                  PACKAGING SPEC
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Packaging Standard *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.packagingStandard || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Box Dimensions (LxWxH) *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.boxDimensions || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Pallet Pattern</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.palletPattern || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">ECT / Bursting Strength</span>
                  <span className="font-mono text-base font-bold text-amber-700">{item.burstingStrength || '—'}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-slate-700 text-white flex items-center justify-center">
                    <Sliders className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      Plant Asset Maintenance &amp; Equipment Fitment
                    </h3>
                    <p className="text-xs text-gray-500">
                      Machine fitment, manufacturer part numbers, PM intervals, and criticality flags.
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                  PLANT ASSET
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Machine Fitment *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.moldToolId || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">OEM Part Number *</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.code}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">PM Cycle</span>
                  <span className="font-mono text-base font-bold text-[#14213D]">{item.pmInterval || '—'}</span>
                </div>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-[11px] font-bold text-gray-500 block mb-1">Criticality Flag</span>
                  <span className="font-mono text-base font-bold text-slate-700">{item.criticality || 'Standard'}</span>
                </div>
              </div>
            </div>
          )}

          {/* Classification & Properties */}
          <div className="detail-grid">
            <div className="panel p-5 space-y-4">
              <div className="section-title">
                {isFg ? 'Classification & Polymer Properties' : 'Item Classification & Technical Properties'}
              </div>
              <div className="kv-grid">
                <div className="kv"><label>Item Type</label><div className="v">{item.type}</div></div>
                <div className="kv"><label>Plant / Unit</label><div className="v font-semibold text-[#14213D] flex items-center gap-1"><Factory className="w-3.5 h-3.5 text-[#0F8B8D]" />{item.plant || '—'}</div></div>
                <div className="kv"><label>Material Family</label><div className="v">{item.cat || '—'}</div></div>
                <div className="kv"><label>Base UOM</label><div className="v mono">{item.baseUOM || 'PCS'}</div></div>
                {isFg ? (
                  <>
                    <div className="kv"><label>Resin Grade</label><div className="v">{item.resinType || item.polymerGrade || '—'}</div></div>
                    <div className="kv"><label>Melt Flow Index</label><div className="v mono">{item.mfi || '—'}</div></div>
                    <div className="kv"><label>Density</label><div className="v mono">{item.density || '—'}</div></div>
                    <div className="kv"><label>Mold Tool ID</label><div className="v mono font-bold text-[#0F8B8D]">{item.moldToolId || '—'}</div></div>
                  </>
                ) : item.type === 'Raw Material' || item.type === 'Regrind' ? (
                  <>
                    <div className="kv"><label>Resin / Grade</label><div className="v">{item.polymerGrade || item.resinType || '—'}</div></div>
                    <div className="kv"><label>Melt Flow Index</label><div className="v mono">{item.mfi || '—'}</div></div>
                    <div className="kv"><label>Density</label><div className="v mono">{item.density || '—'}</div></div>
                    <div className="kv"><label>Moisture Limit</label><div className="v mono text-emerald-700">{item.moistureLimit || '—'}</div></div>
                  </>
                ) : item.type === 'Masterbatch' || item.type === 'Colorant' || item.type === 'Additive' ? (
                  <>
                    <div className="kv"><label>Carrier Resin</label><div className="v">{item.carrierResin || '—'}</div></div>
                    <div className="kv"><label>Color / Shade</label><div className="v">{item.color || '—'}</div></div>
                    <div className="kv"><label>Target LDR Dosage</label><div className="v mono">{item.masterbatchDosage || '—'}</div></div>
                    <div className="kv"><label>Heat Stability</label><div className="v mono text-purple-700">{item.heatStability || '—'}</div></div>
                  </>
                ) : item.type === 'Packing' ? (
                  <>
                    <div className="kv"><label>Packaging Spec</label><div className="v">{item.packagingStandard || '—'}</div></div>
                    <div className="kv"><label>Box Dimensions</label><div className="v mono">{item.boxDimensions || '—'}</div></div>
                    <div className="kv"><label>HSN / SAC Code</label><div className="v mono">{item.hsnCode || '—'}</div></div>
                    <div className="kv"><label>Storage Form</label><div className="v">{item.storageForm || '—'}</div></div>
                  </>
                ) : (
                  <>
                    <div className="kv"><label>Machine Fitment</label><div className="v mono">{item.moldToolId || '—'}</div></div>
                    <div className="kv"><label>OEM Part Number</label><div className="v mono">{item.code}</div></div>
                    <div className="kv"><label>Maintenance Interval</label><div className="v">{item.pmInterval || '—'}</div></div>
                    <div className="kv"><label>Critical Spare</label><div className="v font-bold text-amber-700">{item.criticality || 'Standard'}</div></div>
                  </>
                )}
                <div className="kv"><label>Country of Origin</label><div className="v">{item.countryOrigin || '—'}</div></div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="side-block">
                <h4>Planning &amp; Inventory Parameters</h4>
                <div className="side-row"><span>Reorder Level</span><span className="mono font-bold text-[#14213D]">{`${item.reorderLevel ?? '0'} ${item.baseUOM || 'PCS'}`}</span></div>
                <div className="side-row"><span>Safety Stock</span><span className="mono font-bold text-emerald-700">{`${item.safetyStock ?? '0'} ${item.baseUOM || 'PCS'}`}</span></div>
                <div className="side-row"><span>Lead Time</span><span className="mono font-semibold">{item.leadTime || '7d'}</span></div>
                <div className="side-row"><span>Preferred Supplier</span><span className="font-semibold text-[#14213D]">{item.supplier || '—'}</span></div>
                <div className="side-row"><span>Default Warehouse &amp; Bin</span><span className="mono font-semibold text-[#0F8B8D]">{item.wh || 'FG-WH-01'} {item.locationCode ? `(${item.locationCode})` : ''}</span></div>
                <div className="side-row">
                  <span>{isFg ? 'Post-Molding Destination' : 'Receiving Inspection Gate'}</span>
                  <span className="font-bold text-[#0F8B8D]">{isFg ? (item.routingDestination || item.wh || 'FG Store') : (item.wh || 'RM Store')}</span>
                </div>
              </div>

              <div className="side-block">
                <h4>Units &amp; Conversions</h4>
                <div className="side-row"><span>Base / Stock UOM</span><span className="mono font-bold">{item.baseUOM || 'PCS'} / {(item as any).stockUOM || item.baseUOM || 'PCS'}</span></div>
                <div className="side-row"><span>Purchase / Sales UOM</span><span className="mono">{(item as any).purchaseUOM || item.baseUOM || 'PCS'} / {(item as any).salesUOM || item.baseUOM || 'PCS'}</span></div>
                {Array.isArray((item as any).conversions) && (item as any).conversions.length > 0 && (
                  <div className="pt-1 border-t border-slate-100 space-y-1">
                    {(item as any).conversions.map((c: any, idx: number) => (
                      <div key={c.id || idx} className="side-row text-[11px]">
                        <span className="font-mono">1 {c.from}</span>
                        <span className="font-mono font-bold text-[#0F8B8D]">= {c.factor} {c.to}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="side-block">
                <h4>Quality Controls</h4>
                <div className="side-row"><span>Incoming Inspection</span><span>{item.qc ? 'Required' : 'Standard Gate'}</span></div>
                <div className="side-row"><span>Lot Controlled</span><span>{item.lot ? 'Yes' : 'No'}</span></div>
                <div className="side-row"><span>COA / TDS Required</span><span>{(item as any).coaRequired || item.qc ? 'Yes' : 'Optional'}</span></div>
                <div className="side-row"><span>Sampling Plan (AQL)</span><span className="font-semibold">{(item as any).samplingPlan || 'ISO 2859-1 Level II Normal'}</span></div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Inventory */}
      {activeTab === 'Inventory' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl border bg-emerald-50/80 border-emerald-200 text-emerald-900 flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="text-xs font-bold flex items-center gap-2">
                <span>{isFg ? 'Default Post-Molding Store Routing:' : 'Default Inbound Receiving Location:'}</span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-white border shadow-2xs">
                  {isFg ? `${item.routingDestination || 'DOL'} → ${item.wh || 'FG-WH-01'}` : `${item.wh || 'RM-WH-01'} (IQC Accepted)`}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                {isFg
                  ? `Output from injection molding machine auto-backflushes into ${item.wh || 'FG-WH-01'}.`
                  : `Inbound materials are received, batch-tested, and routed to ${item.wh || 'RM-WH-01'}.`}
              </div>
            </div>
            <div className="text-xs font-mono font-bold px-3 py-1.5 rounded-lg bg-white border">
              Target Store: {item.wh || (isFg ? 'FG-WH-01' : 'RM-WH-01')}
            </div>
          </div>

          <div className="panel bg-white border border-[#E4E0D6] rounded-xl overflow-hidden shadow-xs">
            <div className="panel-head p-4 bg-[#F9F8F5] border-b border-[#E4E0D6] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#14213D]">Warehouse Stock by Lot</h3>
              <span className="text-xs text-gray-500 font-mono">
                Total Lots: {itemLots.length}
              </span>
            </div>
            <div className="panel-body p-0">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F6F4EF] border-b border-[#E4E0D6] text-gray-600 font-semibold">
                    <th className="py-2.5 px-3">Lot Number</th>
                    <th className="py-2.5 px-3">Warehouse</th>
                    <th className="py-2.5 px-3">Bin</th>
                    <th className="py-2.5 px-3 text-right">Available Qty</th>
                    <th className="py-2.5 px-3">Receipt / Mfg</th>
                    <th className="py-2.5 px-3">Expiry</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {itemLots.length > 0 ? (
                    itemLots.map((lot, idx) => (
                      <tr key={lot.lotNumber || idx} className="hover:bg-gray-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-[#0F8B8D]">{lot.lotNumber}</td>
                        <td className="py-2.5 px-3">{whStockItem?.primaryWarehouse || item.wh || 'WH-01'}</td>
                        <td className="py-2.5 px-3 font-mono text-xs text-[#0F8B8D] font-bold">{lot.storageBin || whStockItem?.primaryBin || '—'}</td>
                        <td className="py-2.5 px-3 text-right font-semibold">{lot.availableQuantityKg || lot.initialQuantityKg || 0} {lot.uom || item.baseUOM || 'PCS'}</td>
                        <td className="py-2.5 px-3 font-mono">{lot.receiptDate || '—'}</td>
                        <td className="py-2.5 px-3 font-mono">{lot.expiryDate || '—'}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`badge ${(lot.status as any) === 'released' || (lot.status as any) === 'available' ? 'green' : (lot.status as any) === 'quarantine' ? 'amber' : 'gray'}`}>
                            {lot.status || 'available'}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-gray-500 bg-gray-50/50">
                        <div className="flex flex-col items-center justify-center gap-1.5">
                          <Package className="w-5 h-5 text-gray-400" />
                          <span className="font-semibold text-gray-700">No active inventory lots or batches recorded for {item.code}.</span>
                          <span className="text-[11px] text-gray-500">
                            Default Store: {item.wh || 'General Store'}
                          </span>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Purchasing */}
      {activeTab === 'Purchasing' && (
        <div className="space-y-5">
          <div className="p-5 bg-white rounded-2xl border border-[#E4E0D6] shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center">
                  <Factory className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#14213D]">
                    Procurement &amp; Vendor Supply Chain Parameters
                  </h3>
                  <p className="text-xs text-gray-500">
                    Primary vendor, lead times, purchase pricing, and reorder thresholds.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPurchasingSpecsItem(item);
                  setIsPurchasingSpecsModalOpen(true);
                }}
                className="btn btn-sm btn-primary flex items-center gap-1.5"
              >
                <Edit2 className="w-3.5 h-3.5" /> Edit Purchasing Specs
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Preferred Supplier</span>
                <span className="font-semibold text-sm text-[#14213D]">{item.supplier || '—'}</span>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Standard Purchase Cost</span>
                <span className="font-mono text-base font-bold text-[#0F8B8D]">₹{(Number(item.standardCost || item.cost || 0)).toFixed(2)}</span>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Procurement Lead Time</span>
                <span className="font-mono text-sm font-bold text-[#14213D]">{item.leadTime || '—'}</span>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Target Receiving Store</span>
                <span className="font-mono text-sm font-bold text-[#14213D]">{item.wh || '—'}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs pt-2">
              <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Reorder Level (ROP)</span>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-lg font-bold text-[#14213D]">{item.reorderLevel || '—'}</span>
                  <span className="text-gray-500 font-semibold">{item.reorderLevel ? (item.baseUOM || 'PCS') : ''}</span>
                </div>
              </div>
              <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Safety Buffer Stock</span>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-lg font-bold text-emerald-700">{item.safetyStock || '—'}</span>
                  <span className="text-gray-500 font-semibold">{item.safetyStock ? (item.baseUOM || 'PCS') : ''}</span>
                </div>
              </div>
              <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">HSN / SAC Code</span>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-lg font-bold text-slate-800">{item.hsnCode || '—'}</span>
                  <span className="text-gray-500 font-semibold">{item.hsnCode ? '(18% GST)' : ''}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Quality */}
      {activeTab === 'Quality' && (
        <div className="space-y-5">
          <div className="p-5 bg-white rounded-2xl border border-[#E4E0D6] shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#14213D]">
                    Quality Assurance &amp; Inbound Inspection Standards
                  </h3>
                  <p className="text-xs text-gray-500">
                    IQC inspection requirements, CoA verification, lot controls, and defect thresholds.
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-mono font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                {item.qc ? 'IQC MANDATORY' : 'IQC EXEMPT'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs">
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Inbound QC Inspection</span>
                <span className={`font-semibold text-sm ${item.qc ? 'text-emerald-700 font-bold' : 'text-gray-600'}`}>
                  {item.qc ? 'Required (Mandatory)' : 'Standard Gate'}
                </span>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Lot / Batch Traceability</span>
                <span className="font-semibold text-sm text-[#14213D]">
                  {item.lot ? 'Active Lot Tracking' : 'Non-Lot Tracked'}
                </span>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">CoA / TDS Requirement</span>
                <span className="font-semibold text-sm text-blue-700">
                  {(item as any).coaRequired || item.qc ? 'Mandatory per batch' : 'Standard Batch CoA'}
                </span>
              </div>
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-[11px] font-bold text-gray-500 block mb-1">Inspection Standard (AQL)</span>
                <span className="font-mono text-sm font-semibold text-slate-800">{(item as any).samplingPlan || 'ISO 2859-1 Level II Normal'}</span>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-[#14213D] text-xs">Inspection Checkpoints &amp; Acceptance Limits</h4>
                <span className="text-[11px] font-semibold text-[#0F8B8D]">
                  Approved Lab: {(item as any).approvedLab || 'In-House Spectrophotometer & MFI Lab'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <span className="text-gray-500 block text-[11px]">Specific Gravity / Density</span>
                  <strong className="text-sm font-mono text-[#14213D]">{item.density || '0.905 g/cm³'}</strong>
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <span className="text-gray-500 block text-[11px]">Melt Flow Index (MFI)</span>
                  <strong className="text-sm font-mono text-[#14213D]">{item.mfi || '11.0 g/10min'}</strong>
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200">
                  <span className="text-gray-500 block text-[11px]">Moisture Limit</span>
                  <strong className="text-sm font-mono text-emerald-700">{item.moistureLimit || '< 0.05% Standard'}</strong>
                </div>
              </div>
              {Array.isArray((item as any).qualityTestParams) && (item as any).qualityTestParams.length > 0 && (
                <div className="pt-2 flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-semibold text-gray-500">Mandatory Lot Tests:</span>
                  {(item as any).qualityTestParams.map((tp: string) => (
                    <span key={tp} className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                      ✓ {tp}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Dynamic Technical Specs */}
      {(activeTab === 'Cycle Time & Mold Spec' || activeTab === 'Material & Rheology Specs') && (
        <div className="space-y-5">
          {isFg ? (
            <div className="p-5 bg-white rounded-2xl border border-[#E4E0D6] shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14213D]">Standard Cycle Time Study &amp; Rheology Balance</h3>
                  <p className="text-xs text-gray-500">Injection molding cavity timing, cooling metrics &amp; shot breakdown.</p>
                </div>
                <button className="btn btn-sm btn-primary" onClick={() => setQuickModifyItem(item)}>
                  Edit Tooling Specs
                </button>
              </div>

              <div className="flex items-baseline gap-3 pt-2">
                <span className="font-mono text-4xl font-bold text-[#14213D]">{cycle > 0 ? cycle : '—'}</span>
                <span className="text-sm font-semibold text-gray-500">sec / cycle</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Mold Tool Cavities</span>
                  <strong className="text-sm text-[#14213D]">{cavities > 0 ? `${cavities} Cavities` : '—'}</strong>
                </div>
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Single Part Weight</span>
                  <strong className="text-sm text-[#14213D]">{partWt > 0 ? `${partWt} grams` : '—'}</strong>
                </div>
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Runner &amp; Sprue Weight</span>
                  <strong className="text-sm text-[#14213D]">{runnerWt > 0 ? `${runnerWt} grams` : '0 grams'}</strong>
                </div>
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Total Shot Weight</span>
                  <strong className="text-sm text-emerald-700">{totalMoldShotWt > 0 ? `${totalMoldShotWt} grams` : '—'}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-5 bg-white rounded-2xl border border-[#E4E0D6] shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[#14213D]">Material Rheology &amp; Technical Data Sheet</h3>
                  <p className="text-xs text-gray-500">Melt flow behavior, density, drying requirements, and processing conditions.</p>
                </div>
                <button className="btn btn-sm btn-primary" onClick={() => setQuickModifyItem(item)}>
                  Edit Material Specs
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Melt Flow Index (MFI)</span>
                  <strong className="text-sm text-[#14213D]">{item.mfi || '—'}</strong>
                </div>
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Specific Gravity / Density</span>
                  <strong className="text-sm text-[#14213D]">{item.density || '—'}</strong>
                </div>
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Moisture Limit</span>
                  <strong className="text-sm text-[#14213D]">{item.moistureLimit || '—'}</strong>
                </div>
                <div className="p-3 bg-gray-50 rounded-lg border">
                  <span className="text-gray-500 block">Recommended Melt Temp</span>
                  <strong className="text-sm text-emerald-700">{item.meltTemp || '210°C – 240°C'}</strong>
                </div>
              </div>

              <div className="p-4 bg-emerald-50/60 rounded-xl border border-emerald-200 text-xs space-y-1">
                <strong className="text-emerald-900 block font-bold">Resin Handling &amp; Drying Requirement:</strong>
                <p className="text-emerald-800">
                  Pre-dry for hygroscopic polymers (e.g., PA6, PET, ABS, PC) at 80°C for 3-4 hours prior to injection hopper loading. For non-hygroscopic polyolefins (PP/HDPE), hopper loading with dehumidified air is recommended.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 7: Documents */}
      {activeTab === 'Documents' && (
        <div className="p-5 bg-white rounded-2xl border border-[#E4E0D6] shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[#E4E0D6] pb-3">
            <div>
              <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[#E8622C]" /> Attached Technical Drawings &amp; Documents
              </h3>
              <p className="text-xs text-gray-500">2D/3D part drawings, mold setup sheets, TDS, and quality inspection specs.</p>
            </div>
            <button
              type="button"
              onClick={() => setQuickModifyItem(item)}
              className="btn btn-sm btn-primary flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" /> Attach Document from PC
            </button>
          </div>

          {item.documents && item.documents.length > 0 ? (
            <div className="overflow-x-auto border border-[#E4E0D6] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F6F4EF] text-[#14213D] border-b border-[#E4E0D6] font-semibold">
                    <th className="py-2.5 px-3">Document Name</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3">Version</th>
                    <th className="py-2.5 px-3">Effective Date</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {item.documents.map((doc, idx) => (
                    <tr key={doc.id || idx} className="hover:bg-gray-50">
                      <td className="py-2.5 px-3 font-semibold text-[#14213D] flex items-center gap-2">
                        <Paperclip className="w-3.5 h-3.5 text-orange-600 flex-shrink-0" />
                        <span>{doc.name}</span>
                        <span className="text-[10px] text-gray-400 font-mono">({doc.fileSize || '2.4 MB'})</span>
                      </td>
                      <td className="py-2.5 px-3 text-gray-600">{doc.type}</td>
                      <td className="py-2.5 px-3 font-mono">{doc.version || 'v1.0'}</td>
                      <td className="py-2.5 px-3 font-mono text-gray-600">{doc.uploadedDate || '—'}</td>
                      <td className="py-2.5 px-3 text-right">
                        {doc.link && (
                          <a
                            href={doc.link}
                            download={doc.name}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-semibold"
                          >
                            <Download className="w-3.5 h-3.5" /> Download
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-10 px-4 bg-[#F9F8F5] rounded-xl border border-[#E4E0D6] space-y-3">
              <FileText className="w-8 h-8 text-gray-400 mx-auto" />
              <div>
                <h4 className="font-bold text-sm text-[#14213D]">No technical documents attached yet for {item.code}.</h4>
                <p className="text-xs text-gray-500 max-w-sm mx-auto mt-0.5">
                  Upload part drawings (STEP/DWG/PDF), mold setup sheets, or packaging specifications.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickModifyItem(item)}
                className="btn btn-sm btn-primary inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" /> Attach Document from PC
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab 6: BOM Usage */}
      {activeTab === 'BOM usage' && (
        <div className="panel bg-white border border-[#E4E0D6] rounded-xl overflow-hidden shadow-xs">
          <div className="panel-head p-4 bg-[#F9F8F5] border-b border-[#E4E0D6] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#14213D]">Manufacturing BOM &amp; Recipe Records</h3>
              <p className="text-xs text-gray-500">Multi-level polymer formulas, routing operations, and standard cost rollups.</p>
            </div>
            <button
              type="button"
              disabled={item.approval !== 'approved'}
              title={item.approval !== 'approved' ? `Item must be Approved before creating a BOM (Current: ${item.approval || 'draft'})` : 'Create Manufacturing BOM'}
              onClick={() => handleOpenMfgBomWizard(item)}
              className={`btn btn-sm flex items-center gap-1.5 shadow-sm ${
                item.approval === 'approved'
                  ? 'btn-primary'
                  : 'bg-gray-200 text-gray-500 cursor-not-allowed border-gray-300'
              }`}
            >
              <Plus className="w-3.5 h-3.5" /> Create Manufacturing BOM
            </button>
          </div>
          <div className="panel-body p-0">
            {itemBoms.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[#F6F4EF] border-b border-[#E4E0D6] text-gray-600 font-semibold">
                      <th className="py-2.5 px-3">BOM ID</th>
                      <th className="py-2.5 px-3">Parent Product</th>
                      <th className="py-2.5 px-3">Version</th>
                      <th className="py-2.5 px-3">Process</th>
                      <th className="py-2.5 px-3">Std Unit Cost</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {itemBoms.map((b) => (
                      <tr
                        key={b.id}
                        onClick={() => onNavigate('bomDetail', b.id)}
                        className="hover:bg-gray-50 cursor-pointer"
                      >
                        <td className="py-2.5 px-3 font-mono font-bold text-[#0F8B8D]">{b.id}</td>
                        <td className="py-2.5 px-3 font-semibold text-[#14213D]">{b.parentName}</td>
                        <td className="py-2.5 px-3 font-mono">{b.version}</td>
                        <td className="py-2.5 px-3 text-gray-600">{b.processType || 'Injection Molding'}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-gray-800">
                          ₹{(b.standardCost || 0).toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3">{renderApprovalBadge(b.status)}</td>
                        <td className="py-2.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => onNavigate('bomDetail', b.id)}
                            className="text-xs text-[#0F8B8D] font-bold hover:underline"
                          >
                            Open Details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-10 px-4 space-y-3 bg-[#F9F8F5]">
                <div className="w-12 h-12 rounded-full bg-white border border-[#E4E0D6] text-gray-400 flex items-center justify-center mx-auto shadow-xs">
                  <Layers className="w-6 h-6 text-[#0F8B8D]" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-[#14213D]">No Manufacturing BOM exists for {item.code}.</h4>
                  <p className="text-xs text-gray-500 max-w-md mx-auto mt-1">
                    Configure multi-component resin percentages, secondary degating operations, machine routing, and live cost rollups.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={item.approval !== 'approved'}
                  onClick={() => handleOpenMfgBomWizard(item)}
                  className={`btn btn-sm flex items-center gap-1.5 mx-auto shadow-sm ${
                    item.approval === 'approved'
                      ? 'btn-primary'
                      : 'bg-gray-200 text-gray-400 cursor-not-allowed border-gray-300'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" /> Create Manufacturing BOM
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 8: Barcode / Label */}
      {activeTab === 'Barcode / Label' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="panel p-5">
            <h3 className="font-bold text-sm text-[#14213D] mb-4">Label Specifications</h3>
            <div className="space-y-2 text-xs">
              <div className="side-row"><span>Symbology</span><span>QR Code + Code 128</span></div>
              <div className="side-row"><span>Lot Number Included</span><span>{item.lot ? 'Yes' : 'No'}</span></div>
              <div className="side-row"><span>Warehouse Location Tag</span><span>Yes ({item.wh || 'STORE'})</span></div>
              <div className="side-row"><span>Hazard / Moisture Warning</span><span>{item.hazardous ? 'Hazardous' : 'Standard'}</span></div>
            </div>
            <button
              className="btn btn-sm btn-primary w-full mt-4"
              onClick={() => showToast(`Sent label for ${item.code} to Zebra printer`)}
            >
              <Printer className="w-3.5 h-3.5" /> Print 4x6" Thermal Label
            </button>
          </div>

          <div className="panel p-5 flex flex-col items-center justify-center bg-[#F6F4EF]/60 border-dashed border-2 border-[#E4E0D6]">
            <div className="p-4 bg-white border border-[#E4E0D6] rounded-lg shadow-sm w-64 text-center font-mono text-[11px] space-y-1.5">
              <div className="font-bold font-['Space_Grotesk'] text-xs">DATASTOCK PLASTICS</div>
              <div className="text-[10px] text-[#6B7280] border-b border-[#E4E0D6] pb-1">{item.plant ? item.plant.toUpperCase() : 'PLANT 01'}</div>
              <div className="font-bold text-xs pt-1">{item.code}</div>
              <div className="text-[10px] truncate">{item.name}</div>
              <div className="text-[10px]">{isFg ? `MOLD: ${item.moldToolId || '—'}` : `RESIN: ${item.resinType || item.polymerGrade || '—'}`}</div>
              <div className="text-[10px]">{item.wh || 'STORE'}</div>
              <div className="py-2 text-2xl tracking-widest text-[#14213D]">
                ||||| | ||||| | ||
              </div>
              <div className="text-[9px] text-[#9CA3AF]">* {item.code} *</div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 9: Approval */}
      {activeTab === 'Approval' && (
        <ItemApprovalTab
          item={item}
          currentUser={currentUser}
          onApprove={handleApproveItem}
          onReject={handleRejectItem}
          onSubmitForApproval={handleSubmitForApproval}
          canApproveItem={canApproveItem}
          isSuperAdmin={isSuperAdmin}
        />
      )}

      {/* Tab 10: Audit History */}
      {activeTab === 'Audit history' && (
        <ItemAuditHistoryTab
          item={item}
          onOpenAuditVault={() => {
            setAuditTarget({ type: 'ITEM_MASTER', code: item.code, name: item.name });
            setIsAuditModalOpen(true);
          }}
        />
      )}
    </div>
  );
};

