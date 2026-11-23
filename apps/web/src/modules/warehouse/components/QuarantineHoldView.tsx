import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  RotateCw,
  Trash2,
  FileText,
  AlertTriangle,
  ArrowRight,
  UserCheck,
  Building,
  Info,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { QuarantineLotRecord, QuarantineDisposition } from '@/src/types/warehouse';
import { WarehouseStatusBadge } from './WarehouseStatusBadge';

interface Props {
  lots: QuarantineLotRecord[];
  onNavigate: (view: string, param?: any) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  showToast: (msg: string) => void;
  onUpdateLot?: (lot: QuarantineLotRecord) => void;
}

export const QuarantineHoldView: React.FC<Props> = ({
  lots,
  onNavigate,
  openDrawer,
  closeDrawer,
  showToast,
  onUpdateLot,
}) => {
  const [quarantineList, setQuarantineList] = useState<QuarantineLotRecord[]>(() => lots ?? []);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  useEffect(() => {
    if (lots && lots.length > 0) {
      setQuarantineList(lots);
    }
  }, [lots]);

  const pendingCount = quarantineList.filter((l) => l.dispositionStatus === 'pending_disposition').length;
  const releasedCount = quarantineList.filter((l) => l.dispositionStatus === 'released_to_production').length;
  const rtvOrScrapCount = quarantineList.filter(
    (l) => l.dispositionStatus === 'returned_to_vendor' || l.dispositionStatus === 'scrap_destroy' || l.dispositionStatus === 'send_to_regrind'
  ).length;

  const filteredLots = quarantineList.filter((lot) =>
    statusFilter === 'ALL' ? true : lot.dispositionStatus === statusFilter
  );

  const openNewQuarantineDrawer = () => {
    let itemSku = 'RM-PP-H110MA';
    let itemName = 'PP Homopolymer Raffia/Injection Grade';
    let lotNumber = `LOT-${Math.floor(1000 + Math.random() * 9000)}`;
    let quantityKg = 500;
    let uom = 'KG';
    let currentBin = 'QC-HOLD-CAGE-01';
    let holdReason: QuarantineLotRecord['holdReason'] = 'MFI Out of Spec';
    let originSource = 'Inward GRN-2026-092';
    let qcInspector = 'R. Karthikeyan (IQC Lead)';
    let note = 'Segregated in Quarantine Hold Cage pending MRB disposition.';

    openDrawer(
      'Log New Quarantine & Non-Conforming Stock Hold',
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Item SKU</label>
            <input
              type="text"
              defaultValue={itemSku}
              onChange={(e) => (itemSku = e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Lot / Batch #</label>
            <input
              type="text"
              defaultValue={lotNumber}
              onChange={(e) => (lotNumber = e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        </div>
        <div>
          <label className="font-semibold text-slate-700 block mb-1">Item Description</label>
          <input
            type="text"
            defaultValue={itemName}
            onChange={(e) => (itemName = e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Held Quantity</label>
            <input
              type="number"
              defaultValue={quantityKg}
              onChange={(e) => (quantityKg = Number(e.target.value) || 0)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">UOM</label>
            <select
              defaultValue={uom}
              onChange={(e) => (uom = e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            >
              <option value="KG">KG</option>
              <option value="PCS">PCS</option>
              <option value="BAGS">BAGS</option>
            </select>
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Hold Cage Bin</label>
            <input
              type="text"
              defaultValue={currentBin}
              onChange={(e) => (currentBin = e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        </div>
        <div>
          <label className="font-semibold text-slate-700 block mb-1">Hold Reason</label>
          <select
            defaultValue={holdReason}
            onChange={(e) => (holdReason = e.target.value as QuarantineLotRecord['holdReason'])}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          >
            <option value="MFI Out of Spec">MFI Out of Spec</option>
            <option value="High Moisture Contamination">High Moisture Contamination</option>
            <option value="Color Tone Mismatch">Color Tone Mismatch</option>
            <option value="Flash / Dimensional Burr">Flash / Dimensional Burr</option>
            <option value="Damaged Packaging Bags">Damaged Packaging Bags</option>
            <option value="Vendor Quality Recall">Vendor Quality Recall</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-slate-700 block mb-1">Origin Source (GRN / Machine)</label>
            <input
              type="text"
              defaultValue={originSource}
              onChange={(e) => (originSource = e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="font-semibold text-slate-700 block mb-1">QC Inspector</label>
            <input
              type="text"
              defaultValue={qcInspector}
              onChange={(e) => (qcInspector = e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
            />
          </div>
        </div>
        <div>
          <label className="font-semibold text-slate-700 block mb-1">Containment Notes</label>
          <textarea
            rows={2}
            defaultValue={note}
            onChange={(e) => (note = e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
          />
        </div>
      </div>,
      <div className="flex items-center justify-end gap-2 w-full">
        <button
          onClick={closeDrawer}
          className="px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold"
        >
          Cancel
        </button>
        <button
          onClick={() => {
            const newLot: QuarantineLotRecord = {
              id: `qrn-${Date.now()}`,
              quarantineNumber: `QRN-2026-00${quarantineList.length + 43}`,
              itemSku,
              itemName,
              lotNumber,
              quantityKg,
              uom,
              currentBin,
              holdDate: new Date().toISOString().slice(0, 10),
              holdReason,
              originSource,
              qcInspector,
              dispositionStatus: 'pending_disposition',
              dispositionActionNote: note,
            };
            setQuarantineList((prev) => [newLot, ...prev]);
            closeDrawer();
            showToast(`Quarantine Hold ${newLot.quarantineNumber} logged in ${currentBin}`);
          }}
          className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-lg text-xs font-semibold"
        >
          Confirm Quarantine Hold
        </button>
      </div>
    );
  };

  const openDispositionDrawer = (lot: QuarantineLotRecord) => {
    let disposition: QuarantineDisposition = 'released_to_production';
    let authNote = 'Material Review Board approved conditional release with 5% virgin ratio adjustment.';
    let authorizedBy = 'VP Technical & Quality';

    openDrawer(
      `MRB Disposition Decision &mdash; ${lot.quarantineNumber}`,
      <div className="space-y-4 text-xs">
        <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl space-y-1">
          <div className="font-bold text-purple-900 text-sm">{lot.itemName}</div>
          <div className="text-purple-700 font-mono">
            Lot: {lot.lotNumber} &bull; Qty: {lot.quantityKg.toLocaleString()} {lot.uom}
          </div>
          <div className="text-purple-800 font-semibold">Hold Reason: {lot.holdReason}</div>
          <div className="text-purple-600 text-[11px]">Origin: {lot.originSource} &bull; Inspector: {lot.qcInspector}</div>
        </div>

        <div className="space-y-1">
          <label className="font-semibold text-slate-700">MRB Disposition Verdict</label>
          <select
            defaultValue={disposition}
            onChange={(e) => (disposition = e.target.value as QuarantineDisposition)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-purple-600 outline-none"
          >
            <option value="released_to_production">Release to Production (Conditional Deviation Waiver)</option>
            <option value="returned_to_vendor">Return to Vendor (RTV Memo + Debit Note)</option>
            <option value="send_to_regrind">Downcycle to Regrind Granulator Silo</option>
            <option value="scrap_destroy">Scrap &amp; Write-Off Destroy</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="font-semibold text-slate-700">Technical Justification / Waiver Note</label>
          <textarea
            rows={3}
            defaultValue={authNote}
            onChange={(e) => (authNote = e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-purple-600 outline-none"
          />
        </div>

        <div className="space-y-1">
          <label className="font-semibold text-slate-700">Authorized Officer</label>
          <input
            type="text"
            defaultValue={authorizedBy}
            onChange={(e) => (authorizedBy = e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-1 focus:ring-purple-600 outline-none"
          />
        </div>
      </div>,
      <div className="flex items-center justify-end gap-2 w-full">
        <button
          onClick={closeDrawer}
          className="px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold"
        >
          Cancel
        </button>
        <button
          onClick={() => {
            const updated: QuarantineLotRecord = {
              ...lot,
              dispositionStatus: disposition,
              dispositionActionNote: authNote,
              authorizedBy,
              closureDate: new Date().toISOString().slice(0, 10),
            };
            setQuarantineList((prev) => prev.map((l) => (l.id === lot.id ? updated : l)));
            if (onUpdateLot) onUpdateLot(updated);
            closeDrawer();
            showToast(`MRB disposition posted for ${lot.quarantineNumber}: ${disposition.replace(/_/g, ' ')}`);
          }}
          className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-lg text-xs font-semibold"
        >
          Authorize &amp; Execute Disposition
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100 text-purple-800 border border-purple-300 uppercase tracking-wider">
              Quality Hold &middot; MRB Governance
            </span>
          </div>
          <h1 className="text-xl font-bold font-['Space_Grotesk'] text-[#14213D]">
            Quarantine &amp; Non-Conforming Stock Hold
          </h1>
          <p className="text-xs text-slate-500">
            Material Review Board (MRB) dispositions, vendor RTV debit notes, and off-spec polymer containment
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => onNavigate('qualityDash')}
            className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold shadow-sm transition"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#0F8B8D]" /> Quality Command Center
          </button>
          <button
            onClick={() => onNavigate('stockList')}
            className="flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold shadow-sm transition"
          >
            Stock Overview
          </button>
          <button
            onClick={() => onNavigate('binMap')}
            className="flex items-center gap-1.5 px-3 py-2 bg-[#14213D] hover:bg-[#1f325c] text-white rounded-lg text-xs font-semibold shadow-sm transition"
          >
            Hold Cage Bin Location
          </button>
          <button
            onClick={openNewQuarantineDrawer}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-lg text-xs font-semibold shadow-sm transition"
          >
            <Plus className="w-3.5 h-3.5" /> + Log Quarantine Hold
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div
          onClick={() => setStatusFilter('ALL')}
          className={`p-3.5 bg-white rounded-xl border shadow-sm cursor-pointer transition ${
            statusFilter === 'ALL' ? 'border-purple-600 ring-1 ring-purple-600/20' : 'border-slate-200 hover:border-purple-300'
          }`}
        >
          <div className="text-[10px] font-bold uppercase text-slate-500">Total Quarantine Lots</div>
          <div className="text-xl font-bold font-mono text-[#14213D] mt-1">{quarantineList.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Active &amp; historical holds</div>
        </div>
        <div
          onClick={() => setStatusFilter('pending_disposition')}
          className={`p-3.5 bg-white rounded-xl border shadow-sm cursor-pointer transition ${
            statusFilter === 'pending_disposition' ? 'border-amber-600 ring-1 ring-amber-600/20' : 'border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="text-[10px] font-bold uppercase text-amber-700">Pending MRB Disposition</div>
          <div className="text-xl font-bold font-mono text-amber-700 mt-1">{pendingCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Awaiting engineering / QC review</div>
        </div>
        <div
          onClick={() => setStatusFilter('released_to_production')}
          className={`p-3.5 bg-white rounded-xl border shadow-sm cursor-pointer transition ${
            statusFilter === 'released_to_production' ? 'border-emerald-600 ring-1 ring-emerald-600/20' : 'border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="text-[10px] font-bold uppercase text-emerald-700">Released to Production</div>
          <div className="text-xl font-bold font-mono text-emerald-700 mt-1">{releasedCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Conditional deviation / pre-dried</div>
        </div>
        <div
          onClick={() => setStatusFilter('returned_to_vendor')}
          className={`p-3.5 bg-white rounded-xl border shadow-sm cursor-pointer transition ${
            statusFilter === 'returned_to_vendor' ? 'border-rose-600 ring-1 ring-rose-600/20' : 'border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="text-[10px] font-bold uppercase text-rose-700">RTV / Scrap / Regrind</div>
          <div className="text-xl font-bold font-mono text-rose-700 mt-1">{rtvOrScrapCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Vendor debit note or downcycled</div>
        </div>
      </div>

      {/* Cards List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredLots.map((lot) => (
          <div
            key={lot.id}
            className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4 hover:border-purple-300 transition flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-xs text-purple-900">{lot.quarantineNumber}</span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
                    {lot.currentBin}
                  </span>
                </div>
                <WarehouseStatusBadge status={lot.dispositionStatus} size="xs" />
              </div>

              <div>
                <h3 className="font-bold text-sm text-[#14213D]">{lot.itemName}</h3>
                <div className="text-xs font-mono text-[#0F8B8D] mt-0.5">SKU: {lot.itemSku}</div>
                <div className="text-xs text-slate-500 font-mono mt-0.5">
                  Lot: <span className="font-bold text-slate-800">{lot.lotNumber}</span> &bull; Held Qty: <span className="font-bold text-purple-700">{lot.quantityKg.toLocaleString()} {lot.uom}</span>
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1 text-xs">
                <div className="text-rose-700 font-semibold flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> Hold Reason: {lot.holdReason}
                </div>
                <div className="text-slate-500 text-[11px]">
                  Origin: {lot.originSource} &bull; Inspector: {lot.qcInspector} &bull; Date: {lot.holdDate}
                </div>
                {lot.dispositionActionNote && (
                  <div className="text-slate-700 text-[11px] pt-1 border-t border-slate-200 mt-1">
                    <span className="font-bold">MRB Note:</span> {lot.dispositionActionNote}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              {lot.dispositionStatus === 'pending_disposition' ? (
                <button
                  onClick={() => openDispositionDrawer(lot)}
                  className="w-full py-2 bg-purple-700 hover:bg-purple-800 text-white rounded-xl text-xs font-semibold transition flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <UserCheck className="w-3.5 h-3.5" /> MRB Disposition Action
                </button>
              ) : (
                <div className="w-full text-center py-1.5 text-[11px] font-semibold text-purple-800 bg-purple-50 rounded-xl border border-purple-200">
                  Closed on {lot.closureDate || '2026-08-28'} &bull; Auth: {lot.authorizedBy}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
