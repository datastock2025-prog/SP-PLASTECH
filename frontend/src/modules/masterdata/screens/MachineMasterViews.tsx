import React, { useState } from 'react';
import {
  MachineMaster,
  ApprovalStatus,
  ItemMaster,
} from '@/src/types';
import {
  Search,
  Plus,
  Trash2,
} from 'lucide-react';
import { PaginationBar } from '@/src/components/common/PaginationBar';

export interface MachineMasterViewsProps {
  machines: MachineMaster[];
  onCreateMachine: (machine: MachineMaster) => void;
  onDeleteMachine: (id: string) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  showToast: (msg: string) => void;
  renderApprovalBadge: (approval: ApprovalStatus, itm?: ItemMaster) => React.ReactNode;
}

export const MachineMasterViews: React.FC<MachineMasterViewsProps> = ({
  machines,
  onCreateMachine,
  onDeleteMachine,
  openDrawer,
  closeDrawer,
  openConfirm,
  showToast,
  renderApprovalBadge,
}) => {
  const [machSearch, setMachSearch] = useState('');
  const [machStatusFilter, setMachStatusFilter] = useState('all');
  const [machinePage, setMachinePage] = useState<number>(1);
  const [machinePageSize, setMachinePageSize] = useState<number>(10);

  const filteredMachines = machines.filter((m) => {
    const matchQ =
      m.id.toLowerCase().includes(machSearch.toLowerCase()) ||
      m.name.toLowerCase().includes(machSearch.toLowerCase()) ||
      m.line.toLowerCase().includes(machSearch.toLowerCase()) ||
      m.type.toLowerCase().includes(machSearch.toLowerCase());
    if (!matchQ) return false;
    if (machStatusFilter !== 'all' && m.status !== machStatusFilter) return false;
    return true;
  });

  const totalMachinePages = Math.ceil(filteredMachines.length / machinePageSize) || 1;
  const pagedMachines = filteredMachines.slice(
    (machinePage - 1) * machinePageSize,
    machinePage * machinePageSize
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-[#0F8B8D] font-bold">
            Master Data &middot; Plant Assets
          </div>
          <h1 className="text-xl font-bold text-[#14213D]">Machines &amp; Molds</h1>
          <p className="text-xs text-[#6B7280]">
            Injection molding machines, extrusion lines, molds/tooling and granulators.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              let id = `IMM-250T-0${machines.length + 1}`;
              let name = 'Injection Molding Machine 250T';
              let line = 'Line 4';
              let tonnage = '250T';

              openDrawer(
                'Register New Plant Machine / Mold',
                <div className="space-y-4">
                  <div className="field"><label>Asset ID</label><input defaultValue={id} onChange={(e) => (id = e.target.value)} /></div>
                  <div className="field"><label>Asset Name</label><input defaultValue={name} onChange={(e) => (name = e.target.value)} /></div>
                  <div className="field"><label>Line Location</label><input defaultValue={line} onChange={(e) => (line = e.target.value)} /></div>
                  <div className="field"><label>Tonnage / Specification</label><input defaultValue={tonnage} onChange={(e) => (tonnage = e.target.value)} /></div>
                </div>,
                <div className="flex justify-end gap-2 w-full">
                  <button className="btn btn-sm btn-ghost" onClick={closeDrawer}>Cancel</button>
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      onCreateMachine({
                        id,
                        name,
                        type: 'Injection Molding Machine',
                        line,
                        status: 'idle',
                        job: '—',
                        lastPM: 'Today',
                        nextPM: 'In 30 days',
                        tonnage,
                        approval: 'approved',
                        createdOn: 'Today',
                      });
                      closeDrawer();
                      showToast(`Asset ${id} registered`);
                    }}
                  >
                    Register Asset
                  </button>
                </div>
              );
            }}
          >
            <Plus className="w-3.5 h-3.5" /> Add Machine / Mold
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-[#E4E0D6] shadow-xs">
        <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-[#9CA3AF]" />
          <input
            type="text"
            placeholder="Search asset ID, machine name, line location..."
            value={machSearch}
            onChange={(e) => {
              setMachSearch(e.target.value);
              setMachinePage(1);
            }}
            className="w-full bg-[#F6F4EF] border border-[#E4E0D6] rounded-lg px-3 py-1.5 text-xs text-[#14213D] focus:outline-none focus:border-[#0F8B8D]"
          />
        </div>
        <div className="flex items-center gap-2">
          <select
            value={machStatusFilter}
            onChange={(e) => {
              setMachStatusFilter(e.target.value);
              setMachinePage(1);
            }}
            className="bg-[#F6F4EF] border border-[#E4E0D6] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#14213D] focus:outline-none focus:border-[#0F8B8D]"
          >
            <option value="all">Status: All Assets</option>
            <option value="running">Status: Running</option>
            <option value="idle">Status: Idle</option>
            <option value="breakdown">Status: Breakdown / Alert</option>
          </select>
        </div>
      </div>

      <div className="panel bg-white rounded-xl border border-[#E4E0D6] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F6F4EF] border-b border-[#E4E0D6] text-[#4B5563] font-bold text-[11px] uppercase tracking-wider">
                <th className="p-3">Asset ID</th>
                <th className="p-3">Asset Name</th>
                <th className="p-3">Type</th>
                <th className="p-3">Line Location</th>
                <th className="p-3">Current Job</th>
                <th className="p-3">Next PM Due</th>
                <th className="p-3">Status</th>
                <th className="p-3">Approval</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E0D6]">
              {pagedMachines.length > 0 ? (
                pagedMachines.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F0F6FF] transition-colors">
                    <td className="p-3"><span className="cell-code">{m.id}</span></td>
                    <td className="p-3 cell-name"><b>{m.name}</b><div className="cell-sub">{m.tonnage !== '—' ? m.tonnage : m.type}</div></td>
                    <td className="p-3"><span className="type-pill">{m.type}</span></td>
                    <td className="p-3">{m.line}</td>
                    <td className="p-3 mono text-xs">{m.job}</td>
                    <td className="p-3 mono text-xs text-[#6B7280]">{m.nextPM}</td>
                    <td className="p-3">
                      <span className={`badge ${m.status === 'running' ? 'green' : m.status === 'breakdown' ? 'red' : 'gray'}`}>
                        {m.status}
                      </span>
                    </td>
                    <td className="p-3">{renderApprovalBadge(m.approval)}</td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          className="p-1 text-[#6B7280] hover:text-rose-600 hover:bg-rose-50 rounded"
                          title="Delete Asset"
                          onClick={() => {
                            openConfirm(`Delete asset ${m.id}?`, `Remove from registry?`, () => {
                              onDeleteMachine(m.id);
                              showToast(`Asset ${m.id} deleted`);
                            });
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-xs text-[#9CA3AF]">
                    No machines or molds found matching criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          currentPage={machinePage}
          totalPages={totalMachinePages}
          pageSize={machinePageSize}
          totalItems={filteredMachines.length}
          onPageChange={setMachinePage}
          onPageSizeChange={setMachinePageSize}
          itemName="machines"
        />
      </div>
    </div>
  );
};

