import React from 'react';
import {
  ItemMaster,
  BomMaster,
  BomLine,
  ApprovalStatus,
  getBomDisplayCode,
} from '@/src/types';
import {
  Plus,
  Trash2,
  ArrowLeft,
  Layers,
  Fingerprint,
} from 'lucide-react';
import { masterDataGovernanceService } from '../api/masterDataGovernanceService';

export interface BomMasterViewsProps {
  view: string;
  items: ItemMaster[];
  boms: BomMaster[];
  selectedId?: string;
  isSuperAdmin: boolean;
  canCreateBom: boolean;
  canEditBom: boolean;
  onNavigate: (view: string, param?: any, isNavTraversing?: boolean | string) => void;
  onUpdateBom: (bom: BomMaster) => void;
  onDeleteBom: (id: string) => void;
  onCreateBom: (bom: BomMaster) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  showToast: (msg: string) => void;
  handleOpenMfgBomWizard: (item: ItemMaster) => void;
  renderApprovalBadge: (approval: ApprovalStatus, itm?: ItemMaster) => React.ReactNode;
}

export const BomMasterViews: React.FC<BomMasterViewsProps> = ({
  view,
  items,
  boms,
  selectedId,
  isSuperAdmin,
  canCreateBom,
  canEditBom,
  onNavigate,
  onUpdateBom,
  onDeleteBom,
  onCreateBom,
  openDrawer,
  closeDrawer,
  openConfirm,
  showToast,
  handleOpenMfgBomWizard,
  renderApprovalBadge,
}) => {
  if (view === 'bomList') {
    const openCreateBomModal = () => {
      if (!isSuperAdmin && !canCreateBom) {
        showToast('Admin permission required to create BOM recipes.');
        return;
      }
      const fgItems = items.filter(
        (i) =>
          (i.type === 'Finished Good' || (i.type as string) === 'Finished Goods') &&
          (i.approval === 'approved' || i.status === 'active')
      );
      // Raw materials / masterbatch available to compose the recipe.
      const rawMaterials = items.filter(
        (i) =>
          (i.type === 'Raw Material' || i.type === 'Masterbatch') &&
          (i.approval === 'approved' || i.status === 'active')
      );
      // Assembly / semi-finished components that can be consumed by the recipe.
      const assyItems = items.filter(
        (i) =>
          (i.type === 'Semi-Finished Good' ||
            (i.type as string) === 'Semi-Finished' ||
            (i.type as string) === 'WIP' ||
            (i.type as string) === 'Assembly') &&
          (i.approval === 'approved' || i.status === 'active')
      );

      let parent = fgItems.length > 0 ? fgItems[0].code : '';
      let version = 'v1';
      // Default to ALL available raw materials (the requirement is >2 RM per BOM).
      const selectedRm = new Set<string>(rawMaterials.map((rm) => rm.code));
      // Default to the first assembly item when one exists.
      let assyCode = assyItems.length > 0 ? assyItems[0].code : '';

      const handleSave = () => {
        const parentItem = items.find((i) => i.code === parent);
        const rmLines = rawMaterials
          .filter((rm) => selectedRm.has(rm.code))
          .map((rm) => ({
            item: rm.code,
            name: rm.name,
            qty: 1,
            uom: rm.baseUOM || 'KG',
            scrap: 0,
            cost: 0,
          }));
        const assyLine = assyCode
          ? (() => {
              const a = items.find((i) => i.code === assyCode);
              return a
                ? [{ item: a.code, name: a.name, qty: 1, uom: a.baseUOM || 'PCS', scrap: 0, cost: 0 }]
                : [];
            })()
          : [];
        const lines = [...rmLines, ...assyLine];

        if (rmLines.length < 3) {
          showToast('A BOM must contain more than 2 raw materials. Select at least 3.');
          return;
        }
        if (assyLine.length === 0) {
          showToast('Add at least one assembly / semi-finished component to the BOM.');
          return;
        }

        const newBom: BomMaster = {
          id: `BOM-${1050 + boms.length}`,
          parent: parent || 'NEW-FG-RECIPE',
          parentName: parentItem?.name || parent || 'New Product Recipe',
          version,
          status: 'released',
          updated: 'Today',
          lines,
        };
        onCreateBom(newBom);
        closeDrawer();
        showToast(`BOM ${newBom.id} created for ${newBom.parentName} (${rmLines.length} RM + ${assyLine.length} assy)`);
      };

      openDrawer(
        'Create New BOM / Recipe',
        <div className="space-y-4">
          <div className="field">
            <label>Parent Finished Good</label>
            <select defaultValue={parent} onChange={(e) => (parent = e.target.value)}>
              {fgItems.map((i) => (
                <option key={i.code} value={i.code}>
                  {i.code} &mdash; {i.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Version Tag</label>
            <input defaultValue={version} onChange={(e) => (version = e.target.value)} />
          </div>
          <div className="field">
            <label>Raw Materials ({selectedRm.size} selected &mdash; minimum 3)</label>
            <div className="max-h-40 overflow-y-auto border border-[#E4E0D6] rounded-md p-2 space-y-1">
              {rawMaterials.length === 0 ? (
                <div className="text-xs text-[#9CA3AF]">No approved raw materials available.</div>
              ) : (
                rawMaterials.map((rm) => (
                  <label key={rm.code} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      defaultChecked
                      onChange={(e) => {
                        if (e.target.checked) selectedRm.add(rm.code);
                        else selectedRm.delete(rm.code);
                      }}
                    />
                    <span className="font-mono">{rm.code}</span>
                    <span className="text-[#6B7280]">{rm.name}</span>
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="field">
            <label>Assembly / Semi-Finished Component</label>
            <select defaultValue={assyCode} onChange={(e) => (assyCode = e.target.value)}>
              <option value="">&mdash; none &mdash;</option>
              {assyItems.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code} &mdash; {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>,
        <div className="flex justify-end gap-2 w-full">
          <button className="btn btn-sm btn-ghost" onClick={closeDrawer}>
            Cancel
          </button>
          <button className="btn btn-sm btn-primary" onClick={handleSave}>
            Create BOM
          </button>
        </div>
      );
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#0F8B8D] font-bold">
              Master Data &middot; Engineering
            </div>
            <h1 className="text-xl font-bold text-[#14213D]">BOM / Formula Master</h1>
            <p className="text-xs text-[#6B7280]">
              Multi-level recipes, resin, masterbatch and regrind blending ratios.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="btn btn-sm btn-primary flex items-center gap-1.5 shadow-sm"
              onClick={() => {
                if (!isSuperAdmin && !canCreateBom) {
                  showToast('Admin permission required to create/modify Manufacturing BOMs.');
                  return;
                }
                const defaultParent =
                  items.find(
                    (i) =>
                      ((i.type as string) === 'Finished Goods' || i.type === 'Finished Good') &&
                      (i.approval === 'approved' || i.status === 'active')
                  ) || null;
                if (defaultParent) {
                  handleOpenMfgBomWizard(defaultParent);
                } else {
                  showToast('Please approve a Finished Good item first in Item Master before building a BOM.');
                }
              }}
            >
              <Layers className="w-3.5 h-3.5" /> Create Manufacturing BOM
            </button>
            <button className="btn btn-sm btn-ghost border-[#E4E0D6]" onClick={openCreateBomModal}>
              <Plus className="w-3.5 h-3.5" /> Quick BOM
            </button>
          </div>
        </div>

        <div className="kpi-row">
          <div className="kpi-card"><div className="lbl">Total BOMs</div><div className="val">{boms.length}</div></div>
          <div className="kpi-card"><div className="lbl">Released</div><div className="val">{boms.filter((b) => b.status === 'released').length}</div></div>
          <div className="kpi-card"><div className="lbl">Under Review</div><div className="val">{boms.filter((b) => b.status === 'under_review').length}</div></div>
          <div className="kpi-card"><div className="lbl">Drafts</div><div className="val">{boms.filter((b) => b.status === 'draft').length}</div></div>
        </div>

        <div className="panel">
          <table>
            <thead>
              <tr>
                <th>BOM ID</th>
                <th>Parent Product</th>
                <th>Version</th>
                <th>Lines</th>
                <th>Rollup Cost</th>
                <th>Status</th>
                <th>Last Updated</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {boms.length > 0 ? (
                boms.map((b) => {
                  const totalCost = (b.lines || []).reduce((s, l) => s + (l.cost || 0), 0);
                  return (
                    <tr key={b.id} onClick={() => onNavigate('bomDetail', b.id)}>
                      <td><span className="cell-code">{getBomDisplayCode(b)}</span></td>
                      <td className="cell-name"><b>{b.parentName}</b><div className="cell-sub">{b.parent}</div></td>
                      <td>{b.version}</td>
                      <td>{(b.lines || []).length} components</td>
                      <td className="font-mono font-bold">₹{totalCost.toFixed(2)}</td>
                      <td>{renderApprovalBadge(b.status)}</td>
                      <td className="mono text-xs text-[#6B7280]">{b.updated}</td>
                      <td>
                        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                          <button
                            className="row-ic danger"
                            onClick={() => {
                              if (!isSuperAdmin && !canEditBom) {
                                showToast('Admin permission required to delete BOM records.');
                                return;
                              }
                              openConfirm(`Delete ${b.id}?`, `Delete recipe for ${b.parentName}?`, () => {
                                onDeleteBom(b.id);
                                showToast(`BOM ${b.id} deleted`);
                              });
                            }}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-xs text-[#6B7280]">
                    No Bill of Materials configured yet. Click 'Create Manufacturing BOM' to get started.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (view === 'bomDetail') {
    const bom = boms.find((b) => b.id === selectedId) || (boms.length > 0 ? boms[0] : null);
    if (!bom) {
      return (
        <div className="space-y-5">
          <div className="back-link" onClick={() => onNavigate('bomList')}>
            <ArrowLeft className="w-3.5 h-3.5" /> Back to BOM Master
          </div>
          <div className="p-12 text-center bg-white rounded-xl border border-[#E4E0D6]">
            <h3 className="text-sm font-bold text-[#14213D] mb-1">BOM Not Found</h3>
            <p className="text-xs text-[#6B7280] mb-4">The requested Bill of Materials record does not exist.</p>
            <button className="btn btn-sm btn-primary" onClick={() => onNavigate('bomList')}>
              Return to BOM List
            </button>
          </div>
        </div>
      );
    }
    const totalCost = (bom.lines || []).reduce((s, l) => s + (l.cost || 0), 0);

    const recipeCode =
      bom.recipeCode ||
      bom.formulaCode ||
      masterDataGovernanceService.generateFormulaRecipeId(bom.parent || bom.id, bom.parentName, bom.version);
    const cleanVersion = (bom.version || '1.0').trim().replace(/^[vV]+/, '');

    const isAuxiliaryLine = (line: BomLine) => {
      const code = (line.item || '').toUpperCase();
      const cat = (line.category || '').toUpperCase();
      const uom = (line.uom || '').toUpperCase();
      // Assembly / sub-assembly items are real core components, never auxiliaries.
      if (code.startsWith('ASSY-') || cat.includes('ASSEMBLY') || cat.includes('SUB-ASSEMBLY')) {
        return false;
      }
      return (
        code.startsWith('BOP-') ||
        code.startsWith('CON-') ||
        code.startsWith('PK-') ||
        code.startsWith('PCK-') ||
        cat.includes('PACK') ||
        cat.includes('BOUGHT') ||
        cat.includes('CONSUMABLE') ||
        cat.includes('HARDWARE') ||
        uom === 'PCS' ||
        uom === 'SET' ||
        uom === 'BOX' ||
        uom === 'ROLL'
      );
    };

    const getLineRoleBadge = (line: BomLine) => {
      const code = (line.item || '').toUpperCase();
      const cat = (line.category || '').toUpperCase();
      if (code.startsWith('ASSY-') || cat.includes('ASSEMBLY') || cat.includes('SUB-ASSEMBLY')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-50 text-cyan-700 border border-cyan-200">ASSY &middot; Assembly</span>;
      }
      if (code.startsWith('PK-') || code.startsWith('PCK-') || cat.includes('PACK')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">PCK &middot; Packaging</span>;
      }
      if (code.startsWith('BOP-') || cat.includes('BOUGHT') || cat.includes('HARDWARE')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">BOP &middot; Bought Out</span>;
      }
      if (code.startsWith('CON-') || cat.includes('CONSUMABLE')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">CON &middot; Consumable</span>;
      }
      if (code.startsWith('MB-')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">MB &middot; Masterbatch</span>;
      }
      if (code.startsWith('AD-')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200">AD &middot; Additive</span>;
      }
      if (code.startsWith('RG-')) {
        return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">RG &middot; Regrind</span>;
      }
      return <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">RM &middot; Core Resin</span>;
    };

    const coreMaterialLines = (bom.lines || []).filter((l) => !isAuxiliaryLine(l));
    const auxiliaryLines = (bom.lines || []).filter((l) => isAuxiliaryLine(l));
    const totalMaterialUnitQty = coreMaterialLines.reduce((sum, l) => sum + (Number(l.qty) || 0), 0);
    const totalMaterialBatchQty = totalMaterialUnitQty * (bom.batchSize || 1000);
    const materialUom = coreMaterialLines[0]?.uom || 'KG';

    return (
      <div className="space-y-5">
        <div className="back-link" onClick={() => onNavigate('bomList')}>
          <ArrowLeft className="w-3.5 h-3.5" /> Back to BOM Master
        </div>

        <div className="detail-header">
          <div className="dh-left">
            <div className="item-thumb" style={{ background: 'linear-gradient(135deg, var(--teal), #12a3a5)' }}>
              🏷
            </div>
            <div>
              <div className="dh-title">
                <h2>{bom.parentName}</h2>
                {renderApprovalBadge(bom.status)}
              </div>
              <div className="dh-meta">
                <div className="m">BOM ID: <b>{getBomDisplayCode(bom)}</b></div>
                <div className="m">Version: <b>{bom.version}</b></div>
                <div className="m">Parent Item: <b>{bom.parent}</b></div>
                <div className="m">Last Updated: <b>{bom.updated}</b></div>
              </div>
            </div>
          </div>
          <div className="dh-actions">
            {bom.status !== 'released' && (
              <button
                className="btn btn-sm btn-primary"
                onClick={() => {
                  if (!isSuperAdmin && !canEditBom) {
                    showToast('Admin permission required to release BOM to production.');
                    return;
                  }
                  onUpdateBom({ ...bom, status: 'released' });
                  showToast(`BOM ${bom.id} approved & released`);
                }}
              >
                Release to Production
              </button>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="p-4 bg-gradient-to-r from-blue-50/80 via-emerald-50/60 to-teal-50/70 border border-blue-200 rounded-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-blue-100 pb-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 px-3 py-1 bg-white border border-blue-300 rounded-lg text-xs font-mono font-bold text-blue-900 shadow-2xs">
                  <Fingerprint className="w-3.5 h-3.5 text-blue-600" />
                  <span>RECIPE / FORMULA ID: {recipeCode}</span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-100/70 text-blue-800 border border-blue-200">
                  Linked to BOM {getBomDisplayCode(bom)}
                </span>
              </div>
              <div className="text-xs text-gray-600 font-medium">
                Batch Size: <strong className="text-[#14213D] font-mono">{bom.batchSize || 1000} {bom.baseUOM || 'PCS'}</strong>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 bg-white/95 rounded-lg border border-blue-100 shadow-2xs">
                <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">
                  Core Material Sum Unit Qty
                </span>
                <span className="font-mono text-base font-bold text-blue-900">
                  {totalMaterialUnitQty.toFixed(4)} {materialUom} <span className="text-[10px] text-gray-400 font-normal">/ PC</span>
                </span>
              </div>
              <div className="p-2.5 bg-white/95 rounded-lg border border-emerald-100 shadow-2xs">
                <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">
                  Core Material Sum Batch Qty
                </span>
                <span className="font-mono text-base font-bold text-emerald-800">
                  {totalMaterialBatchQty.toFixed(2)} {materialUom} <span className="text-[10px] text-gray-400 font-normal">/ Batch</span>
                </span>
              </div>
              <div className="p-2.5 bg-white/95 rounded-lg border border-teal-100 shadow-2xs">
                <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">
                  Core Formulation Blend
                </span>
                <span className="font-mono text-base font-bold text-teal-800">
                  {coreMaterialLines.length} Material{coreMaterialLines.length !== 1 ? 's' : ''} (100%)
                </span>
              </div>
              <div className="p-2.5 bg-white/95 rounded-lg border border-amber-100 shadow-2xs">
                <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">
                  Excluded Auxiliaries
                </span>
                <span className="font-mono text-base font-bold text-amber-800">
                  {auxiliaryLines.length} Items (BOP/CON/PCK)
                </span>
              </div>
            </div>
          </div>

          <div className="panel bg-white border border-[#E4E0D6] rounded-xl overflow-hidden shadow-xs">
            <div className="panel-head p-4 bg-[#F9F8F5] border-b border-[#E4E0D6] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#0F8B8D]" /> Formula &amp; Recipe Components ({bom.lines?.length || 0})
              </h3>
              <span className="text-xs font-mono font-bold text-[#E8622C]">Unit Material Cost: ₹{totalCost.toFixed(2)}</span>
            </div>
            <div className="panel-body p-0">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#F6F4EF] text-[#14213D] border-b border-[#E4E0D6] font-semibold">
                    <th className="py-2.5 px-3">Component Item</th>
                    <th className="py-2.5 px-3">Role / Classification</th>
                    <th className="py-2.5 px-3 text-right">Quantity / Unit</th>
                    <th className="py-2.5 px-3 text-center">UOM</th>
                    <th className="py-2.5 px-3 text-right">Formula %</th>
                    <th className="py-2.5 px-3 text-right">Scrap Factor %</th>
                    <th className="py-2.5 px-3 text-right">Line Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {bom.lines.map((line, idx) => {
                    const isAux = isAuxiliaryLine(line);
                    const formulaPct =
                      !isAux && totalMaterialUnitQty > 0
                        ? ((Number(line.qty) / totalMaterialUnitQty) * 100).toFixed(1)
                        : null;

                    return (
                      <tr
                        key={idx}
                        onClick={() => onNavigate('itemDetail', line.item)}
                        className={`hover:bg-gray-50 cursor-pointer ${isAux ? 'bg-amber-50/20' : ''}`}
                      >
                        <td className="py-2.5 px-3">
                          <span className="cell-code font-bold text-[#0F8B8D]">{line.item}</span>
                          <div className="cell-sub text-gray-600">{line.name}</div>
                        </td>
                        <td className="py-2.5 px-3">{getLineRoleBadge(line)}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-right text-[#14213D]">{line.qty}</td>
                        <td className="py-2.5 px-3 text-center font-mono text-gray-600">{line.uom}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {formulaPct ? (
                            <span className="text-blue-700">{formulaPct}%</span>
                          ) : (
                            <span className="text-gray-400 text-[10px]">N/A (BOP)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-600">{line.scrap}%</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-right text-gray-800">₹{line.cost.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-[#F9F8F5] border-t-2 border-[#E4E0D6] font-semibold text-xs text-[#14213D]">
                  <tr className="bg-blue-50/50">
                    <td colSpan={2} className="py-2.5 px-3 text-blue-900 font-bold">
                      Core Material Formula Sum (Excl. BOP / CON / PCK):
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-900">
                      {totalMaterialUnitQty.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-blue-900">{materialUom}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-900">100.0%</td>
                    <td className="py-2.5 px-3 text-right text-[11px] text-gray-500">Net Resin</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-800">
                      ₹{coreMaterialLines.reduce((s, l) => s + (l.cost || 0), 0).toFixed(2)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
};

