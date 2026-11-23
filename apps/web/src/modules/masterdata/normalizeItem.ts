// ============================================================================
// normalizeItemMaster — shared item-master normaliser (CIRC-001)
// ----------------------------------------------------------------------------
// Extracted from `screens/MasterDataViews.tsx` so that `screens/ItemDetailView.tsx`
// can import it WITHOUT importing `MasterDataViews` (which lazily imports
// `ItemDetailView`). That mutual import was a circular dependency
// (MasterDataViews -> ItemDetailView -> MasterDataViews). Both screens now import
// this leaf module instead, breaking the cycle.
// ============================================================================
import {
  ItemMaster,
  ApprovalStatus,
  ItemType,
  ITEM_TYPES,
  normalizeItemType,
} from '@/src/types';

const VALID_ITEM_TYPES: readonly ItemType[] = ITEM_TYPES;

export function normalizeItemMaster(i: any): ItemMaster {
  if (!i || i._normalized === true) return i;
  const meta = (typeof i.metadata === 'object' && i.metadata !== null) ? i.metadata : {};
  const cycle = Number(i.standardCycleTime ?? i.standard_cycle_time ?? i.cycleTime ?? i.cycle_time ?? i.cycleTimeSeconds ?? i.cycle_time_seconds ?? meta.standardCycleTime ?? meta.cycleTime ?? 0);
  const cavities = Number(i.cavityCount ?? i.cavity_count ?? meta.cavityCount ?? 1);
  const partWt = Number(i.partWeightGrams ?? i.part_weight_grams ?? i.netWeightGrams ?? meta.partWeightGrams ?? meta.netWeightGrams ?? 0);
  const runnerWt = Number(i.runnerWeightGrams ?? i.runner_weight_grams ?? meta.runnerWeightGrams ?? 0);
  const shotWt = Number(i.shotWeightGrams ?? i.shot_weight_grams ?? meta.shotWeightGrams ?? ((partWt * cavities) + runnerWt));
  const resin = i.resinType || i.resin_type || meta.resinType || i.polymerGrade || i.polymer_grade || meta.polymerGrade || '';
  const costVal = Number(i.standardCost ?? i.standard_cost ?? i.cost ?? meta.standardCost ?? meta.cost ?? 0);
  const salesPriceVal = Number(i.standardSalesPrice ?? i.sellingPrice ?? i.selling_price ?? meta.standardSalesPrice ?? meta.sellingPrice ?? 0);

  const validTypes = VALID_ITEM_TYPES;

  const rawTypeCandidate = String(meta.type || i.type || i.item_type || i.entityType || i.entity_type || '').trim();
  let itemType: ItemType = 'Finished Good';

  if ((validTypes as readonly string[]).includes(rawTypeCandidate)) {
    itemType = rawTypeCandidate as ItemType;
  } else if (rawTypeCandidate === 'Finished Molded Component') {
    itemType = 'Finished Good';
  } else if (rawTypeCandidate === 'Polymer Resin Item') {
    itemType = 'Raw Material';
  } else if (rawTypeCandidate === 'Color Masterbatch') {
    itemType = 'Masterbatch';
  } else if (rawTypeCandidate === 'Tooling & Mold Asset') {
    itemType = 'Spare Part';
  } else {
    const catStr = String(i.cat || i.category || meta.cat || '').toUpperCase();
    const codeStr = String(i.code || i.item_code || '').toUpperCase();
    if (codeStr.startsWith('RM-') || catStr.includes('RESIN') || catStr.includes('RAW MATERIAL') || catStr.includes('VIRGIN')) {
      itemType = 'Raw Material';
    } else if (codeStr.startsWith('MB-') || catStr.includes('MASTERBATCH') || catStr.includes('COLOR')) {
      itemType = 'Masterbatch';
    } else if (codeStr.startsWith('RG-') || catStr.includes('REGRIND')) {
      itemType = 'Regrind';
    } else if (catStr.includes('SPARE') || catStr.includes('TOOLING') || catStr.includes('CONSUMABLE')) {
      itemType = 'Spare Part';
    } else if (catStr.includes('PACKAGING')) {
      itemType = normalizeItemType('Packaging');
    } else {
      itemType = 'Finished Good';
    }
  }

  const whVal = i.wh || i.defaultWarehouse || i.default_warehouse || i.warehouse || meta.wh || meta.defaultWarehouse || (itemType === 'Raw Material' ? 'RM-WH-01' : 'FG-WH-01');
  const plantVal = i.plant || meta.plant || 'Plant 1 - Pimpri Auto-Hub';
  const moldVal = i.moldToolId || i.mold_tool_id || i.moldCode || i.mold_code || meta.moldToolId || meta.machineCompat || i.machineCompat || 'MOLD-001';
  const uomVal = i.baseUOM || i.base_uom || i.unit || meta.baseUOM || (itemType === 'Raw Material' ? 'KG' : 'PCS');
  const safetyVal = String(i.safetyStock ?? i.safety_stock ?? meta.safetyStock ?? '0');
  const reorderVal = String(i.reorderLevel ?? i.reorder_level ?? i.reorderPoint ?? i.reorder_point ?? meta.reorderLevel ?? '0');
  const leadVal = i.leadTime || i.lead_time || meta.leadTime || (i.leadTimeDays ? `${i.leadTimeDays}d` : (i.lead_time_days ? `${i.lead_time_days}d` : '7d'));
  const mfiVal = i.mfi || i.melt_flow_index || meta.mfi || '11.0 g/10min';
  const densityVal = i.density || i.specific_density || meta.density || '0.905 g/cm³';
  const moistureSens = Boolean(i.moistureSensitive ?? meta.moistureSensitive ?? false);
  const moistureLim = i.moistureLimit || meta.moistureLimit || (moistureSens ? '< 0.02% (Pre-Dry 80°C)' : '< 0.05% Standard');
  const samplingVal = i.samplingPlan || meta.samplingPlan || 'ISO 2859-1 Level II Normal';
  const labVal = i.approvedLab || meta.approvedLab || 'In-House Spectrophotometer & MFI Lab';
  const supplierVal = i.supplier || meta.supplier || 'Reliance Industries (Jamnagar)';
  const hsnVal = i.hsnCode || i.hsn_code || i.hsCode || meta.hsnCode || meta.hsCode || '39269099';

  const normalized: ItemMaster = {
    ...meta,
    ...i,
    code: (i.code || i.item_code || '').trim(),
    name: (i.name || i.item_name || '').trim(),
    type: itemType,
    cat: i.cat || i.category || meta.cat || 'Automotive Exterior',
    itemGroup: i.itemGroup || i.item_group || meta.itemGroup || 'Automotive Assemblies',
    wh: whVal,
    locationCode: i.locationCode || i.defaultBin || i.default_bin || meta.locationCode || 'BIN-A01',
    plant: plantVal,
    desc: i.desc || i.description || meta.desc || '',
    stock: String(i.stock ?? i.on_hand_stock ?? '0'),
    avail: String(i.avail ?? i.available_stock ?? '0'),
    baseUOM: uomVal,
    purchaseUOM: i.purchaseUOM || meta.purchaseUOM || uomVal,
    salesUOM: i.salesUOM || meta.salesUOM || uomVal,
    stockUOM: i.stockUOM || meta.stockUOM || uomVal,
    productionUOM: i.productionUOM || meta.productionUOM || uomVal,
    conversions: Array.isArray(i.conversions) ? i.conversions : (Array.isArray(meta.conversions) ? meta.conversions : []),
    standardCycleTime: cycle > 0 ? cycle : 0,
    cycleTime: cycle > 0 ? cycle : 0,
    cavityCount: cavities,
    partWeightGrams: partWt > 0 ? partWt : undefined,
    runnerWeightGrams: runnerWt > 0 ? runnerWt : undefined,
    shotWeightGrams: shotWt > 0 ? shotWt : undefined,
    netWeightGrams: partWt > 0 ? partWt : undefined,
    resinType: resin || 'PP Homo-Polymer',
    polymerGrade: i.polymerGrade || meta.polymerGrade || resin || 'Repol H110MA',
    color: i.color || meta.color || 'Natural / Black',
    processingMethod: i.processingMethod || i.processing_method || meta.processingMethod || 'Injection Molding',
    mfi: mfiVal,
    density: densityVal,
    moistureSensitive: moistureSens,
    moistureLimit: moistureLim,
    safetyStock: safetyVal,
    reorderLevel: reorderVal,
    leadTime: leadVal,
    supplier: supplierVal,
    hsnCode: hsnVal,
    hsCode: hsnVal,
    standardCost: costVal,
    cost: costVal,
    standardSalesPrice: salesPriceVal,
    sellingPrice: salesPriceVal,
    priceTier: i.priceTier || meta.priceTier || 'Tier 1 OEM Standard',
    moldToolId: moldVal,
    machineCompat: i.machineCompat || meta.machineCompat || moldVal,
    samplingPlan: samplingVal,
    approvedLab: labVal,
    qualityTestParams: Array.isArray(i.qualityTestParams) ? i.qualityTestParams : (Array.isArray(meta.qualityTestParams) ? meta.qualityTestParams : ['Melt Flow Index (ASTM D1238)', 'Density Gradient (ASTM D792)']),
    coaRequired: Boolean(i.coaRequired ?? meta.coaRequired ?? i.qc ?? false),
    workflowRoute: i.workflowRoute || meta.workflowRoute || 'Multi-Tier: Engineering Author -> QA Lead -> Plant Operations Manager',
    workflowPriority: i.workflowPriority || meta.workflowPriority || 'Normal',
    imageUrl: i.imageUrl || i.image_url || meta.imageUrl || '',
    technicalDocUrl: i.technicalDocUrl || i.technical_doc_url || meta.technicalDocUrl || '',
    documents: Array.isArray(i.documents) ? i.documents : (Array.isArray(meta.documents) ? meta.documents : []),
    approval: (i.approval || i.approval_status || 'draft') as ApprovalStatus,
    status: (i.status || (i.approval === 'approved' ? 'active' : 'inactive')) as any,
    lot: i.lot ?? i.lotControlled ?? i.lot_controlled ?? true,
    qc: i.qc ?? i.iqcMandatory ?? i.iqc_mandatory ?? false,
    icon: i.icon || (itemType === 'Finished Good' ? '📦' : itemType === 'Raw Material' ? '🧪' : '◇'),
    createdOn: i.createdOn || i.created_at || 'Today',
  };
  Object.defineProperty(normalized, '_normalized', { value: true, enumerable: false });
  return normalized;
}
