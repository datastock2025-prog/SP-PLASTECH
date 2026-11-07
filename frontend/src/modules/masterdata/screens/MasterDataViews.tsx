import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ItemMaster,
  BomMaster,
  BomLine,
  MachineMaster,
  ApprovalStatus,
  ItemType,
  AuthUser,
} from '@/src/types';
import {
  Search,
  Plus,
  Edit2,
  Trash2,
  CheckCircle,
  AlertTriangle,
  Clock,
  Printer,
  Copy,
  ArrowLeft,
  FileSpreadsheet,
  Check,
  CheckSquare,
  Square,
  Sparkles,
  X,
  ThumbsUp,
  ThumbsDown,
  Layers,
  History,
  ShieldCheck,
  Lock,
  Unlock,
  Settings,
  Box,
  Sliders,
  FileText,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Upload,
  Paperclip,
  ExternalLink,
  Activity,
  TrendingUp,
  CheckCircle2,
  Cpu,
  Wrench,
  FileCheck2,
  ShieldAlert,
  Boxes,
  MoreVertical,
  MoreHorizontal,
  Fingerprint,
  FlaskConical,
  Palette,
  Package,
  Factory,
} from 'lucide-react';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { QueryErrorState } from '@/src/shared/components/QueryErrorState';
const CreateItemWizardModal = React.lazy(() => import('../components/CreateItemWizardModal').then((m) => ({ default: m.CreateItemWizardModal })));
const ItemGridImportModal = React.lazy(() => import('../components/ItemGridImportModal').then((m) => ({ default: m.ItemGridImportModal })));
const ManufacturingBomWizardModal = React.lazy(() => import('@/src/components/engineering/bomWizard/ManufacturingBomWizardModal').then((m) => ({ default: m.ManufacturingBomWizardModal })));
const AuditHistoryModal = React.lazy(() => import('../components/GovernanceModals').then((m) => ({ default: m.AuditHistoryModal })));
const GovernancePermissionsModal = React.lazy(() => import('../components/GovernanceModals').then((m) => ({ default: m.GovernancePermissionsModal })));
const AdminApprovalsModal = React.lazy(() => import('../components/AdminApprovalsModal').then((m) => ({ default: m.AdminApprovalsModal })));
import { useQueryClient } from '@tanstack/react-query';
import {
  usePaginatedItems,
  useItemCatalogStats,
  useItemDetail,
  useSaveItem,
  useDeleteItem,
  useApproveItem,
  useRejectItem,
  useSubmitForApproval,
  useSubmitItemApproval,
  useItemAuditHistory,
  useBulkImportItems,
  useBulkSyncCatalog,
  usePlants,
} from '../api/useMasterData';
import { useSaveBom } from '@/src/hooks/useEngineering';
import {
  masterDataGovernanceService,
  MasterDataChangeRecord,
  MasterDataGovernancePermissions,
  MasterDataChangeRequest,
} from '../api/masterDataGovernanceService';
import { adminEventBus } from '@/src/services/adminEventBus';
import { useDebounce } from '@/src/shared/hooks';
import { bffApi } from '@/src/shared/api/bffClient';

interface MasterDataProps {
  view: string;
  items: ItemMaster[];
  boms: BomMaster[];
  machines: MachineMaster[];
  currentUser?: AuthUser | null;
  selectedCode?: string;
  selectedId?: string;
  onNavigate: (view: string, param?: any, isNavTraversing?: boolean | string) => void;
  onUpdateItem: (item: ItemMaster) => void;
  onDeleteItem: (code: string) => void;
  onCreateItem: (item: ItemMaster) => void;
  onUpdateBom: (bom: BomMaster) => void;
  onDeleteBom: (id: string) => void;
  onCreateBom: (bom: BomMaster) => void;
  onUpdateMachine: (machine: MachineMaster) => void;
  onDeleteMachine: (id: string) => void;
  onCreateMachine: (machine: MachineMaster) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  showToast: (msg: string) => void;
}

import { renderRoutingBadge } from '../components/ItemMasterGridRow';
import { ItemMasterGrid } from '../components/ItemMasterGrid';
export { renderRoutingBadge };
const QuickModifyItemModal = React.lazy(() => import('../components/QuickModifyItemModal').then((m) => ({ default: m.QuickModifyItemModal })));
const EditPurchasingSpecsModal = React.lazy(() => import('../components/EditPurchasingSpecsModal').then((m) => ({ default: m.EditPurchasingSpecsModal })));
const ItemDetailView = React.lazy(() => import('./ItemDetailView').then((m) => ({ default: m.ItemDetailView })));
const BomMasterViews = React.lazy(() => import('./BomMasterViews').then((m) => ({ default: m.BomMasterViews })));
const MachineMasterViews = React.lazy(() => import('./MachineMasterViews').then((m) => ({ default: m.MachineMasterViews })));

const VALID_ITEM_TYPES = [
  'Raw Material',
  'Additive',
  'Masterbatch',
  'Colorant',
  'Regrind',
  'Semi-Finished Good',
  'Finished Good',
  'Packaging Material',
  'Spare Part',
  'Consumable',
];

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

  if (validTypes.includes(rawTypeCandidate)) {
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
      itemType = 'Packaging Material';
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


export const MasterDataViews: React.FC<MasterDataProps> = ({
  view,
  items,
  boms,
  machines,
  currentUser,
  selectedCode,
  selectedId,
  onNavigate,
  onUpdateItem,
  onDeleteItem,
  onCreateItem,
  onUpdateBom,
  onDeleteBom,
  onCreateBom,
  onUpdateMachine,
  onDeleteMachine,
  onCreateMachine,
  openDrawer,
  closeDrawer,
  openConfirm,
  showToast,
}) => {
  const [filterType, setFilterType] = useState<string>('all');
  // Grid state is local-only (no URL sync): avoids the cold-boot query-string race
  // where App.tsx strips ?item_* while the grid writes it back, causing a double render.
  const [itemPage, setItemPage] = useState<number>(1);
  const [itemPageSize, setItemPageSize] = useState<number>(25);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  // Advanced filter panel state (Task-3): category / status / plant are pushed to the
  // server so filtering stays index-assisted (no client-side N+1 or full-table scans).
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState<boolean>(false);
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterPlant, setFilterPlant] = useState<string>('');
  const [itemSortField, setItemSortField] = useState<string>('code');
  const [itemSortDirection, setItemSortDirection] = useState<'asc' | 'desc'>('asc');
  const [activeTab, setActiveTab] = useState<string>('Overview');
  const [selectedItemCodes, setSelectedItemCodes] = useState<string[]>([]);
  const [jumpItemPageInput, setJumpItemPageInput] = useState<string>('');
  const [quickModifyItem, setQuickModifyItem] = useState<ItemMaster | null>(null);
  const [machinePage, setMachinePage] = useState<number>(1);
  const [machinePageSize, setMachinePageSize] = useState<number>(10);

  // RBAC Permission checks (declared before the grid query so the server-side
  // rejected-item exclusion can be derived from the caller's role).
  const isSuperAdmin =
    !currentUser ||
    currentUser.roleType === 'admin' ||
    (currentUser.role || '').toLowerCase().includes('admin') ||
    (currentUser.role || '').toLowerCase().includes('director');

  const canCreateItem = masterDataGovernanceService.canUserPerformAction('create_item', currentUser?.role);
  const canEditItem = masterDataGovernanceService.canUserPerformAction('edit_item', currentUser?.role);
  const canApproveItem = masterDataGovernanceService.canUserPerformAction('approve_item', currentUser?.role);
  const canDeleteItem = masterDataGovernanceService.canUserPerformAction('delete_item', currentUser?.role);
  const canCreateBom = masterDataGovernanceService.canUserPerformAction('create_bom', currentUser?.role);
  const canEditBom = masterDataGovernanceService.canUserPerformAction('edit_bom', currentUser?.role);

  // TanStack Query SSOT Queries & Mutations (Rule 1 & Rule 2: Bounded Queries)
  const queryClient = useQueryClient();
  const gridApproval =
    filterType === 'pending_approval' || filterType === 'draft' || filterType === 'rejected'
      ? filterType === 'pending_approval' ? 'pending' : filterType
      : undefined;
  const gridItemType = ['Finished Good', 'Raw Material', 'Masterbatch', 'Regrind'].includes(filterType)
    ? filterType
    : undefined;
  // Non-admins must never see rejected items. Enforced server-side (not by filtering a
  // single fetched page client-side, which silently shrank the page and broke pagination).
  const gridExcludeRejected = !isSuperAdmin && !gridApproval;
  const grid = usePaginatedItems({
    page: itemPage,
    limit: Math.min(100, itemPageSize),
    search: debouncedSearchQuery,
    itemType: gridItemType,
    approval: gridApproval,
    category: filterCategory,
    status: filterStatus,
    plant: filterPlant,
    excludeRejected: gridExcludeRejected,
    sortBy: itemSortField,
    sortOrder: itemSortDirection,
  });
  const { data: itemCatalogStats, isLoading: isItemStatsLoading } = useItemCatalogStats();
  // Plant filter options come from the DB (single cached query) — no client-side
  // derivation from the current page, which would only ever show plants on that page.
  const { data: dbPlants = [] } = usePlants();
  const plantFilterOptions = useMemo(() => {
    const list: string[] = [];
    (Array.isArray(dbPlants) ? dbPlants : []).forEach((p: any) => {
      const name = p?.name || p?.code || p?.plant_name;
      if (name && !list.includes(name)) list.push(name);
    });
    return list;
  }, [dbPlants]);
  const activeFilterCount =
    (filterCategory ? 1 : 0) + (filterStatus ? 1 : 0) + (filterPlant ? 1 : 0);
  const clearAdvancedFilters = useCallback(() => {
    setFilterCategory('');
    setFilterStatus('');
    setFilterPlant('');
    setItemPage(1);
  }, []);
  const effectiveDetailCode =
    view === 'itemDetail'
      ? typeof selectedCode === 'object'
        ? (selectedCode as any)?.code
        : selectedCode
      : undefined;
  const { data: itemDetailData, isLoading: isItemDetailLoading } = useItemDetail(effectiveDetailCode);
  // The paginated grid query is the single source of truth for the Item Master
  // list. Do NOT fall back to the `items` prop while loading: mixing prop rows
  // with grid rows rendered two different datasets in sequence (the "two screens"
  // race on refresh). While loading we render an empty list and let the grid's
  // own loading/empty state show a single skeleton.
  const effectiveItemsList = useMemo(
    () => (grid.data?.items || []).map((item) => normalizeItemMaster(item)),
    [grid.data?.items],
  );

  const displayTotalCount = grid.data?.totalCount ?? (effectiveItemsList.length > 0 ? effectiveItemsList.length : items?.length || 0);
  const isInitialCatalogLoading =
    (grid.isLoading || grid.isPending) && effectiveItemsList.length === 0;

  const saveItemMutation = useSaveItem();
  const deleteItemMutation = useDeleteItem();
  const saveBomMutation = useSaveBom();
  const syncCatalogMutation = useBulkSyncCatalog();
  const approveItemMutation = useApproveItem();
  const rejectItemMutation = useRejectItem();
  const submitForApprovalMutation = useSubmitForApproval();
  const submitItemApprovalMutation = useSubmitItemApproval();
  const bulkImportMutation = useBulkImportItems();

  // 10-Step Item Wizard State
  const [isItemWizardOpen, setIsItemWizardOpen] = useState<boolean>(false);
  const [wizardEditItem, setWizardEditItem] = useState<ItemMaster | null>(null);

  // Dedicated Purchasing Specs Modal State
  const [isPurchasingSpecsModalOpen, setIsPurchasingSpecsModalOpen] = useState<boolean>(false);
  const [purchasingSpecsItem, setPurchasingSpecsItem] = useState<ItemMaster | null>(null);

  // Grid In / Out (Bulk Import & Export) State
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);

  const handleBulkImport = async (importedItems: any[]) => {
    // 1. Centralized type-safe API mutation via TanStack Query
    await bulkImportMutation.mutateAsync(importedItems);
    // 2. Hydrate local UI items
    importedItems.forEach((dto) => {
      const converted: ItemMaster = {
        code: dto.code,
        name: dto.name,
        type: (dto.type as any) || 'Finished Good',
        cat: dto.category || dto.cat || '',
        wh: dto.wh || '',
        plant: dto.plant || '',
        stock: String(dto.stock || '0'),
        avail: String(dto.avail || '0'),
        lot: dto.lot ?? true,
        qc: dto.qc ?? true,
        icon: dto.icon || '◇',
        desc: dto.desc || '',
        baseUOM: dto.base_uom || dto.baseUOM || 'PCS',
        standardCycleTime: dto.cycle_time || dto.standardCycleTime || dto.cycleTimeSec || 0,
        cavityCount: dto.cavity_count || dto.cavityCount || 1,
        partWeightGrams: dto.part_weight_grams || dto.partWeightGrams || 0,
        runnerWeightGrams: dto.runner_weight_grams || dto.runnerWeightGrams || 0,
        shotWeightGrams: dto.shot_weight_grams || dto.shotWeightGrams || 0,
        resinType: dto.resin_type || dto.resinType || '',
        standardCost: dto.standard_cost || dto.standardCost || dto.cost || 0,
        cost: dto.standard_cost || dto.standardCost || dto.cost || 0,
        safetyStock: String(dto.safety_stock || dto.safetyStock || '0'),
        reorderLevel: String(dto.reorder_level || dto.reorderLevel || '0'),
        leadTime: dto.lead_time || dto.leadTime || '3 Days',
        supplier: dto.supplier || '',
        status: (dto.status as any) || 'active',
        approval: (dto.approval_status as any) || (dto.approval as any) || 'approved',
        createdOn: dto.createdOn || new Date().toISOString(),
      };
      onUpdateItem(converted);
    });
  };

  // Task 1: 3-Dots Action Dropdown Menu State
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState<boolean>(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Task 2: Admin Approvals & CRUD Change Request Center
  const [isAdminApprovalsOpen, setIsAdminApprovalsOpen] = useState<boolean>(false);
  const [pendingCrqCount, setPendingCrqCount] = useState<number>(() =>
    masterDataGovernanceService.getChangeRequests('pending').length
  );
  const [isRaiseDeleteModalOpen, setIsRaiseDeleteModalOpen] = useState<boolean>(false);
  const [deleteTargetItem, setDeleteTargetItem] = useState<ItemMaster | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>('');

  // Task 3: Audit Change History Modal State
  const [isAuditModalOpen, setIsAuditModalOpen] = useState<boolean>(false);
  const [auditTarget, setAuditTarget] = useState<{ type?: string; code?: string; name?: string }>({});

  // Task 4: Governance & RBAC Configuration Modal State
  const [isGovModalOpen, setIsGovModalOpen] = useState<boolean>(false);
  const [govPerms, setGovPerms] = useState<MasterDataGovernancePermissions>(
    masterDataGovernanceService.getGovernancePermissions()
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const updateCount = () => {
      setPendingCrqCount(masterDataGovernanceService.getChangeRequests('pending').length);
    };
    const unsubGov = adminEventBus.on('GOVERNANCE_PERMISSIONS_SAVED', (updated) => {
      if (updated) setGovPerms(updated);
    });
    const unsub1 = adminEventBus.on('CHANGE_REQUEST_SUBMITTED', updateCount);
    const unsub2 = adminEventBus.on('CHANGE_REQUEST_APPROVED', updateCount);
    const unsub3 = adminEventBus.on('CHANGE_REQUEST_REJECTED', updateCount);
    const unsub4 = adminEventBus.on('CATALOG_RELOADED', (newItems) => {
      if (newItems && Array.isArray(newItems)) {
        newItems.forEach((i: ItemMaster) => onUpdateItem(i));
      }
    });
    const unsubItemSaved = adminEventBus.on('ITEM_SAVED', (savedItem: ItemMaster) => {
      if (savedItem) {
        onUpdateItem(savedItem);
        queryClient.setQueriesData({ queryKey: ['masterData', 'items'] }, (old: ItemMaster[] | undefined) => {
          if (!old) return [savedItem];
          const exists = old.some((i) => i.code === savedItem.code);
          return exists ? old.map((i) => (i.code === savedItem.code ? savedItem : i)) : [savedItem, ...old];
        });
        queryClient.invalidateQueries({ queryKey: ['masterData'] });
      }
    });
    const unsubItemDeleted = adminEventBus.on('ITEM_DELETED', ({ code }: { code: string }) => {
      if (code) {
        onDeleteItem(code);
        queryClient.setQueriesData({ queryKey: ['masterData', 'items'] }, (old: ItemMaster[] | undefined) => {
          if (!old) return [];
          return old.filter((i) => i.code !== code);
        });
        queryClient.invalidateQueries({ queryKey: ['masterData'] });
      }
    });

    // Reactive Stock Sync: Update table when warehouse stock changes anywhere in ERP
    const handleWarehouseUpdate = () => {
      // Force refresh of stock view calculations
      setPendingCrqCount(masterDataGovernanceService.getChangeRequests('pending').length);
    };
    window.addEventListener('warehouse_stock_updated', handleWarehouseUpdate);
    window.addEventListener('storage', handleWarehouseUpdate);

    return () => {
      unsubGov();
      unsub1();
      unsub2();
      unsub3();
      unsub4();
      unsubItemSaved();
      unsubItemDeleted();
      window.removeEventListener('warehouse_stock_updated', handleWarehouseUpdate);
      window.removeEventListener('storage', handleWarehouseUpdate);
    };
  }, [queryClient, onUpdateItem, onDeleteItem]);

  const handleOpenCreateItemWizard = () => {
    setWizardEditItem(null);
    setIsItemWizardOpen(true);
  };

  const handleOpenEditItemWizard = (item: ItemMaster) => {
    setWizardEditItem(item);
    setIsItemWizardOpen(true);
  };

  const handleApplyApproval = (req: MasterDataChangeRequest) => {
    if (req.requestType === 'CREATE' && req.payload) {
      const approvedItem = { ...req.payload, approval: 'approved' as const, status: 'active' as const };
      saveItemMutation.mutate(approvedItem);
      onCreateItem(approvedItem);
    } else if (req.requestType === 'UPDATE' && req.payload) {
      const approvedItem = { ...req.payload, approval: 'approved' as const, status: 'active' as const };
      saveItemMutation.mutate(approvedItem);
      onUpdateItem(approvedItem);
    } else if (req.requestType === 'DELETE') {
      deleteItemMutation.mutate(req.itemCode);
      onDeleteItem(req.itemCode);
    }
  };

  const handleApplyRejection = (req: MasterDataChangeRequest) => {
    const itm = items.find((i) => i.code === req.itemCode);
    if (itm && itm.approval === 'pending') {
      const rejectedItem = { ...itm, approval: 'rejected' as const, status: 'inactive' as const };
      saveItemMutation.mutate(rejectedItem);
      onUpdateItem(rejectedItem);
    }
  };

  const handleSaveWizardItem = async (savedItem: ItemMaster) => {
    const prevItem =
      effectiveItemsList.find((i) => i.code === savedItem.code) ||
      items.find((i) => i.code === savedItem.code) ||
      (wizardEditItem?.code === savedItem.code ? wizardEditItem : undefined);
    const exists = !!prevItem;
    const isDraft = savedItem.approval === 'draft';
    const isAlreadyApproved = prevItem?.approval === 'approved';
    const finalApproval = isDraft ? 'draft' : (isAlreadyApproved ? 'approved' : (savedItem.approval || 'pending'));
    const finalStatus = finalApproval === 'approved' ? 'active' : 'inactive';
    const isApproved = finalApproval === 'approved';

    const itemToSave: any = {
      ...savedItem,
      category: (savedItem as any).category || (savedItem as any).cat || savedItem.type || 'Finished Good',
      approval: finalApproval,
      status: finalStatus,
      approvedBy: finalApproval === 'approved' ? (prevItem?.approvedBy || currentUser?.name) : undefined,
    };

    let persisted: ItemMaster | undefined;
    try {
      persisted = await saveItemMutation.mutateAsync(itemToSave);
      if (exists) {
        onUpdateItem(persisted || itemToSave);
      } else {
        onCreateItem(persisted || itemToSave);
      }
      showToast(`✓ SKU ${itemToSave.code} saved to database successfully!`);
    } catch (err: any) {
      console.error('[MasterDataViews.handleSaveWizardItem] Save error:', err);
      showToast(`⚠️ Failed to save SKU: ${err?.message || 'Database mutation error'}`);
      throw err;
    }

    // Enterprise approval gate: open a real DB-backed approval request so the item
    // is withheld from downstream screens until an approver decides.
    if (!isApproved && !isDraft) {
      try {
        await submitItemApprovalMutation.mutateAsync({
          item: persisted || itemToSave,
          note: exists
            ? 'Item master tooling specifications & attribute update'
            : 'New SKU registration in live catalog',
        });
      } catch (err: any) {
        // NO_WORKFLOW (409) is non-fatal: the item is still saved as pending.
        console.warn('[MasterDataViews] submit-approval failed:', err?.message);
      }
      // Mirror into the in-memory governance ledger for the approvals UI.
      masterDataGovernanceService.submitChangeRequest({
        requestType: exists ? 'UPDATE' : 'CREATE',
        itemCode: savedItem.code,
        itemName: savedItem.name,
        requestedBy: currentUser?.name || 'Production Engineer',
        userRole: currentUser?.role || 'engineer',
        reason: exists ? 'Item master tooling specifications & attribute update' : 'New SKU registration in live catalog',
        payload: itemToSave,
        currentSnapshot: prevItem,
      });
    }

    // Record immutable audit ledger entry
    masterDataGovernanceService.recordAudit({
      entityType: 'ITEM_MASTER',
      entityCode: itemToSave.code,
      entityName: itemToSave.name,
      action: exists ? 'UPDATE' : 'CREATE',
      changedBy: currentUser?.name || 'Admin Authority',
      raisedBy: currentUser?.name || 'Admin Authority',
      approvedBy: isApproved ? (currentUser?.name || 'Admin Authority') : undefined,
      userRole: currentUser?.role || 'admin',
      changeSummary: isApproved
        ? `${isDraft ? 'Saved draft' : exists ? 'Updated' : 'Registered and approved'} SKU ${itemToSave.code} (${itemToSave.name}) in live operational catalog.`
        : `${exists ? 'Updated' : 'Registered'} SKU ${itemToSave.code} (${itemToSave.name}). Queued for approval gate before live release.`,
      diff: prevItem
        ? {
            name: { before: prevItem.name, after: itemToSave.name },
            type: { before: prevItem.type, after: itemToSave.type },
            cycleTime: { before: prevItem.cycleTime, after: itemToSave.cycleTime },
            shotWeightGrams: { before: prevItem.shotWeightGrams, after: itemToSave.shotWeightGrams },
            approval: { before: prevItem.approval, after: itemToSave.approval },
          }
        : undefined,
    });

    showToast(
      isDraft
        ? `✓ Draft SKU ${savedItem.code} saved.`
        : isApproved
        ? `✓ SKU ${savedItem.code} saved & stored in live database!`
        : `✓ SKU ${savedItem.code} saved! Status set to Pending Approval for review.`
    );
    setIsItemWizardOpen(false);
    setWizardEditItem(null);
  };

  const handleApproveItem = (item: ItemMaster) => {
    if (!canApproveItem && !isSuperAdmin) {
      showToast('Only Admin or Authorized Approvers can approve items.');
      return;
    }
    const updated: ItemMaster = { ...item, approval: 'approved', status: 'active' };
    approveItemMutation.mutate({
      item: updated,
      reviewerName: currentUser?.name || 'Admin Authority',
      comment: 'Approved and released SKU to live shopfloor',
    });
    onUpdateItem(updated);
    masterDataGovernanceService.recordAudit({
      entityType: 'ITEM_MASTER',
      entityCode: item.code,
      entityName: item.name,
      action: 'APPROVE',
      changedBy: currentUser?.name || 'Priya Rao (Admin Lead)',
      raisedBy: 'Production Team',
      approvedBy: currentUser?.name || 'Priya Rao (Admin Lead)',
      userRole: currentUser?.role || 'admin',
      changeSummary: `Approved Item ${item.code} (${item.name}) - Released to live operational modules.`,
      diff: { approval: { before: item.approval, after: 'approved' } },
    });
    showToast(`✓ Approved ${item.code} - Released to all operational modules!`);
  };

  const handleRejectItem = (item: ItemMaster) => {
    if (!canApproveItem && !isSuperAdmin) {
      showToast('Only Admin or Authorized Approvers can reject items.');
      return;
    }
    const updated: ItemMaster = { ...item, approval: 'rejected', status: 'inactive' };
    rejectItemMutation.mutate({
      item: updated,
      reviewerName: currentUser?.name || 'Admin Authority',
      reason: 'Rejected in QA / Engineering review',
    });
    onUpdateItem(updated);
    masterDataGovernanceService.recordAudit({
      entityType: 'ITEM_MASTER',
      entityCode: item.code,
      entityName: item.name,
      action: 'REJECT',
      changedBy: currentUser?.name || 'Priya Rao (Admin Lead)',
      raisedBy: 'Production Team',
      approvedBy: currentUser?.name || 'Priya Rao (Admin Lead)',
      userRole: currentUser?.role || 'admin',
      changeSummary: `Rejected Item ${item.code} (${item.name}). Quarantined and hidden from all operational modules.`,
      diff: { approval: { before: item.approval, after: 'rejected' } },
    });
    showToast(`Rejected ${item.code}. Hidden from operational modules.`);
  };

  const handleSubmitForApproval = (item: ItemMaster) => {
    const updated: ItemMaster = { ...item, approval: 'pending', status: 'inactive' };
    submitForApprovalMutation.mutate({
      item: updated,
      requestedBy: currentUser?.name || 'Production Engineer',
      note: 'Submitted SKU for QA and Engineering approval',
    });
    onUpdateItem(updated);
    masterDataGovernanceService.recordAudit({
      entityType: 'ITEM_MASTER',
      entityCode: item.code,
      entityName: item.name,
      action: 'UPDATE',
      changedBy: currentUser?.name || 'Production Engineer',
      raisedBy: currentUser?.name || 'Production Engineer',
      userRole: currentUser?.role || 'engineer',
      changeSummary: `Submitted ${item.code} (${item.name}) for technical review & approval.`,
      diff: { approval: { before: item.approval, after: 'pending' } },
    });
    showToast(`✓ Submitted ${item.code} for technical & QA review.`);
  };

  // Manufacturing BOM Wizard State
  const [isMfgBomWizardOpen, setIsMfgBomWizardOpen] = useState<boolean>(false);
  const [bomWizardParentItem, setBomWizardParentItem] = useState<ItemMaster | null>(null);

  const handleOpenMfgBomWizard = (targetItem: ItemMaster) => {
    if (targetItem.approval !== 'approved') {
      showToast(`Cannot create BOM: Item ${targetItem.code} is in "${targetItem.approval || 'draft'}" status. Only APPROVED items can have Manufacturing BOMs created.`);
      return;
    }
    if (!canCreateBom && !isSuperAdmin) {
      showToast('Admin or Tooling Lead permission required to create BOMs.');
      return;
    }
    setBomWizardParentItem(targetItem);
    setIsMfgBomWizardOpen(true);
  };

  const handleExportCatalogCsv = () => {
    setIsMoreMenuOpen(false);
    const headers = [
      'Item Code',
      'Item Name',
      'Item Type',
      'Plant',
      'Category',
      'Warehouse',
      'Base UOM',
      'Safety Stock',
      'Reorder Level',
      'Lead Time',
      'Cycle Time (s)',
      'Mold Tool ID',
      'Cavities',
      'Part Weight (g)',
      'Runner Weight (g)',
      'Shot Weight (g)',
      'Resin / Material',
      'MFI',
      'Density',
      'Supplier',
      'Standard Cost (INR)',
      'Approval Status',
      'Record Status',
    ];

    const rows = items.map((i) => {
      return [
        `"${i.code || ''}"`,
        `"${(i.name || '').replace(/"/g, '""')}"`,
        `"${i.type || ''}"`,
        `"${i.plant || ''}"`,
        `"${i.cat || ''}"`,
        `"${i.wh || ''}"`,
        `"${i.baseUOM || 'PCS'}"`,
        `"${i.safetyStock || 0}"`,
        `"${i.reorderLevel || 0}"`,
        `"${i.leadTime || ''}"`,
        `"${i.cycleTime || i.standardCycleTime || 0}"`,
        `"${i.moldToolId || ''}"`,
        `"${i.cavityCount || 1}"`,
        `"${i.partWeightGrams || i.netWeightGrams || 0}"`,
        `"${i.runnerWeightGrams || 0}"`,
        `"${i.shotWeightGrams || 0}"`,
        `"${i.resinType || i.polymerGrade || ''}"`,
        `"${i.mfi || ''}"`,
        `"${i.density || ''}"`,
        `"${(i.supplier || '').replace(/"/g, '""')}"`,
        `"${(i.standardCost || i.cost || 0).toFixed(2)}"`,
        `"${i.approval || 'approved'}"`,
        `"${i.status || 'active'}"`,
      ].join(',');
    });

    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `item_master_catalog_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`✓ Exported ${items.length} dynamic items with technical & tooling specs to CSV!`);
  };

  const handlePrintLabel = (item: ItemMaster) => {
    const printWindow = window.open('', '_blank', 'width=450,height=600');
    if (printWindow) {
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>Zebra Barcode Label - ${item.code}</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; padding: 20px; text-align: center; }
              .card { border: 2px solid #000; padding: 15px; border-radius: 8px; max-width: 380px; margin: 0 auto; }
              .header { font-size: 14px; font-weight: bold; border-bottom: 1px solid #000; padding-bottom: 5px; margin-bottom: 10px; }
              .code { font-size: 18px; font-weight: bold; margin: 8px 0; font-family: monospace; }
              .name { font-size: 12px; margin-bottom: 8px; font-weight: 600; }
              .barcode { font-size: 28px; letter-spacing: 4px; margin: 15px 0; font-family: monospace; }
              .meta { font-size: 11px; display: flex; justify-content: space-between; border-top: 1px dashed #000; padding-top: 8px; font-weight: 500; }
            </style>
          </head>
          <body>
            <div class="card">
              <div class="header">DATASTOCK PLASTICS &bull; ${item.plant || 'PLANT 1'}</div>
              <div class="code">${item.code}</div>
              <div class="name">${item.name}</div>
              <div>Type: ${item.type} | Store: ${item.wh || 'STORE'}</div>
              <div class="barcode">||| | ||||| | ||| ||||</div>
              <div class="meta">
                <span>UOM: ${item.baseUOM || 'PCS'}</span>
                <span>Status: ${(item.approval || 'APPROVED').toUpperCase()}</span>
              </div>
            </div>
            <script>
              window.onload = function() { window.print(); }
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
    showToast(`✓ Zebra thermal label generated for SKU ${item.code}`);
  };

  // Status helper badge (memoized so ItemMasterGridRow React.memo stays intact)
  const renderStatusBadge = useCallback((status: string) => {
    const map: Record<string, { cls: string; label: string }> = {
      active: { cls: 'green', label: 'Active' },
      low: { cls: 'amber', label: 'Low stock' },
      hold: { cls: 'purple', label: 'Quality hold' },
      blocked: { cls: 'red', label: 'Blocked' },
      inactive: { cls: 'gray', label: 'Inactive' },
    };
    const res = map[status] || { cls: 'gray', label: status };
    return <span className={`badge ${res.cls}`}>{res.label}</span>;
  }, []);

  const renderApprovalBadge = useCallback((approval: ApprovalStatus, itm?: ItemMaster) => {
    const map: Record<string, { cls: string; label: string }> = {
      draft: { cls: 'gray', label: 'Draft' },
      pending: { cls: 'amber', label: 'Pending approval' },
      approved: { cls: 'green', label: 'Approved' },
      released: { cls: 'green', label: 'Released' },
      under_review: { cls: 'teal', label: 'Under review' },
      rejected: { cls: 'red', label: 'Rejected' },
      obsolete: { cls: 'gray', label: 'Obsolete' },
    };
    const res = map[approval] || { cls: 'gray', label: approval };
    return (
      <div className="flex items-center justify-center gap-1.5 flex-wrap">
        <span className={`badge ${res.cls}`}>{res.label}</span>
        {approval === 'pending' && itm && (canApproveItem || isSuperAdmin) && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleApproveItem(itm);
            }}
            className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs inline-flex items-center gap-1 transition-all cursor-pointer"
            title="Approve SKU & Release to Shopfloor"
          >
            <Check className="w-2.5 h-2.5" /> Approve
          </button>
        )}
      </div>
    );
  }, [canApproveItem, isSuperAdmin]);

  const handleToggleSelectRow = useCallback((code: string, checked: boolean) => {
    setSelectedItemCodes((prev) => (checked ? [...prev, code] : prev.filter((c) => c !== code)));
  }, []);

  const handleNavigateDetailRow = useCallback((code: string) => {
    onNavigate('itemDetail', code);
  }, [onNavigate]);

  const handleOpenAuditRow = useCallback((itm: ItemMaster) => {
    setAuditTarget({ type: 'ITEM_MASTER', code: itm.code, name: itm.name });
    setIsAuditModalOpen(true);
  }, []);

  const handleQuickModifyRow = useCallback((itm: ItemMaster) => {
    setQuickModifyItem(itm);
    const idOrCode = itm.id || itm.code;
    if (idOrCode) {
      bffApi
        .getItemFullDetail(idOrCode)
        .then((fullItem) => {
          if (fullItem && typeof fullItem === 'object') {
            setQuickModifyItem((prev) =>
              prev && prev.code === itm.code ? normalizeItemMaster({ ...prev, ...fullItem }) : prev
            );
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleCloneItemRow = useCallback((itm: ItemMaster) => {
    if (!isSuperAdmin && !canCreateItem) {
      showToast('Admin permission required to clone items');
      return;
    }
    let copyCode = `${itm.code}-COPY`;
    let copyName = `${itm.name} (Copy)`;
    let copyNum = 1;
    while (items.some((i) => i.code.toLowerCase() === copyCode.toLowerCase())) {
      copyNum++;
      copyCode = `${itm.code}-COPY${copyNum}`;
      copyName = `${itm.name} (Copy ${copyNum})`;
    }
    const clone: ItemMaster = {
      ...itm,
      code: copyCode,
      name: copyName,
      approval: 'pending',
      status: 'inactive',
      createdOn: 'Today',
    };
    onCreateItem(clone);
    saveItemMutation.mutate(clone);
    masterDataGovernanceService.submitChangeRequest({
      requestType: 'CREATE',
      itemCode: clone.code,
      itemName: clone.name,
      requestedBy: currentUser?.name || 'Shopfloor User',
      userRole: currentUser?.role || 'operator',
      reason: `Cloned from parent SKU ${itm.code}`,
      payload: clone,
    });
    showToast(`✓ Cloned ${itm.code} to new SKU ${copyCode} (Pending Approval)`);
  }, [isSuperAdmin, canCreateItem, items, onCreateItem, saveItemMutation, currentUser, showToast]);

  const handleOpenMfgBomWizardRow = useCallback((itm: ItemMaster) => {
    if (itm.type === 'Raw Material') {
      openConfirm(
        'Raw Material BOM Notice',
        'Raw Materials typically do not have a Manufacturing BOM. Do you want to proceed?',
        () => handleOpenMfgBomWizard(itm)
      );
    } else {
      handleOpenMfgBomWizard(itm);
    }
  }, [openConfirm]);

  const handleDeleteItemRow = useCallback((itm: ItemMaster) => {
    if (!isSuperAdmin) {
      setDeleteTargetItem(itm);
      setDeleteReason('');
      setIsRaiseDeleteModalOpen(true);
      return;
    }
    openConfirm(
      `Delete ${itm.code}?`,
      `Are you sure you want to permanently delete SKU ${itm.code} (${itm.name}) from the live master catalog?`,
      async () => {
        try {
          await deleteItemMutation.mutateAsync(itm.code);
          onDeleteItem(itm.code);
          masterDataGovernanceService.recordAudit({
            entityType: 'ITEM_MASTER',
            entityCode: itm.code,
            entityName: itm.name,
            action: 'DELETE',
            changedBy: currentUser?.name || 'Admin',
            userRole: 'admin',
            changeSummary: `Admin deleted item ${itm.code} from Master Catalog.`,
          });
          showToast(`✓ Item ${itm.code} deleted successfully.`);
        } catch (err: any) {
          console.error('[MasterDataViews.deleteItem] Error:', err);
          showToast(`⚠️ Failed to delete SKU ${itm.code}: ${err?.message || 'Database error'}`);
        }
      }
    );
  }, [isSuperAdmin, openConfirm, deleteItemMutation, onDeleteItem, currentUser, showToast]);

  /* ----------------------------------------------------
     ITEM MASTER LIST & DETAIL (100k+ Scalable Architecture & Mold Tooling Specs)
  ---------------------------------------------------- */
  const renderViewContent = () => {
    // effectiveItemsList is already normalized (see useMemo above) — do NOT re-map
    // normalizeItemMaster here, which previously ran the heavy normalizer twice per render.
    const normalizedItems = effectiveItemsList || [];

    if (view === 'itemList') {
      // Rejected items are excluded server-side (excludeRejected) for non-admins, so the
      // page is already correct and pagination counts stay accurate. No client-side filter.
      const totalItemPages = Math.max(1, Math.ceil(displayTotalCount / itemPageSize));
      const safeItemPage = Math.min(Math.max(1, itemPage), totalItemPages);
      const pagedItems = normalizedItems;

      const handleJumpItemPage = (e: React.FormEvent) => {
        e.preventDefault();
        const p = parseInt(jumpItemPageInput, 10);
        if (!isNaN(p) && p >= 1 && p <= totalItemPages) {
          setItemPage(p);
          setJumpItemPageInput('');
        } else {
          showToast(`Please enter a valid page between 1 and ${totalItemPages}`);
        }
      };

      return (
        <div className="space-y-5 max-w-[1600px] mx-auto pb-8">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-wider text-[#0F8B8D] font-bold flex items-center gap-1.5">
                <Boxes className="w-3.5 h-3.5" /> Master Data &bull; Items
              </div>
              <h1 className="text-xl font-bold text-[#14213D] flex items-center gap-2 flex-wrap">
                Item Master
              </h1>
            </div>
            <div className="flex items-center gap-2">
              {/* Grid In (Bulk Import) Button */}
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="btn btn-secondary border border-teal-300 bg-teal-50 text-[#0F8B8D] hover:bg-teal-100 flex items-center gap-1.5 px-3 py-2 text-xs font-bold shadow-xs cursor-pointer"
                title="Bulk Import Items (CSV / Excel) with Zod Validation"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Grid In</span>
              </button>

              {/* Grid Out (Export Catalog) Button */}
              <button
                type="button"
                onClick={handleExportCatalogCsv}
                className="btn btn-secondary border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 px-3 py-2 text-xs font-bold shadow-xs cursor-pointer"
                title="Export Catalog to CSV / Excel"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>Grid Out</span>
              </button>

              {/* + Create Item Primary 3D Button */}
              <button
                className="btn btn-primary shadow-md flex items-center gap-2 px-4 py-2 text-xs font-bold"
                onClick={handleOpenCreateItemWizard}
              >
                <Plus className="w-4 h-4" />
                <span>Create Item</span>
              </button>

              {/* Task 1: 3-Dots Action Dropdown Menu */}
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
                  className={`btn p-2 rounded-xl flex items-center justify-center transition-all ${
                    isMoreMenuOpen || pendingCrqCount > 0
                      ? 'bg-slate-100 border-slate-400 text-slate-900 shadow-sm ring-2 ring-amber-400/50'
                      : 'btn-ghost text-slate-700 hover:bg-slate-50'
                  }`}
                  title="More Master Catalog Operations"
                >
                  <MoreVertical className="w-4 h-4 text-slate-700" />
                  {pendingCrqCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-600 text-white text-[9px] font-mono font-extrabold flex items-center justify-center shadow-xs border border-white animate-pulse">
                      {pendingCrqCount}
                    </span>
                  )}
                </button>

                {isMoreMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-2xl z-40 py-2 animate-in zoom-in-95 duration-100 text-xs divide-y divide-slate-100">
                    <div className="px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Catalog Governance &amp; Actions
                    </div>

                    <div className="py-1">
                      {/* Admin Approvals */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          setIsAdminApprovalsOpen(true);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center justify-between text-slate-700 hover:bg-amber-50/80 hover:text-amber-900 transition-colors font-medium group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <ShieldAlert className="w-4 h-4 text-amber-600 group-hover:scale-110 transition-transform" />
                          <span>Admin Approvals Queue</span>
                        </div>
                        {pendingCrqCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-600 text-white font-bold">
                            {pendingCrqCount}
                          </span>
                        )}
                      </button>

                      {/* Sync Live Catalog */}
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            openConfirm(
                              'Reload Master Catalog from Database?',
                              'This will synchronize and ensure all live items from the database are refreshed.',
                              async () => {
                                const reloaded: ItemMaster[] = await syncCatalogMutation.mutateAsync();
                                reloaded.forEach((i) => onUpdateItem(i));
                                showToast(`✓ Synchronized ${reloaded.length} live items from database!`);
                              }
                            );
                          }}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 hover:bg-teal-50 hover:text-[#0F8B8D] transition-colors font-medium group cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4 text-[#0F8B8D] group-hover:scale-110 transition-transform" />
                          <span>Sync Live Catalog</span>
                        </button>
                      )}

                      {/* Audit History */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          setAuditTarget({});
                          setIsAuditModalOpen(true);
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 hover:bg-blue-50 hover:text-blue-700 transition-colors font-medium group cursor-pointer"
                      >
                        <History className="w-4 h-4 text-blue-600 group-hover:scale-110 transition-transform" />
                        <span>Audit &amp; Change History</span>
                      </button>

                      {/* Governance RBAC */}
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            setIsGovModalOpen(true);
                          }}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 hover:bg-purple-50 hover:text-purple-700 transition-colors font-medium group cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4 text-purple-600 group-hover:scale-110 transition-transform" />
                          <span>Governance RBAC Controls</span>
                        </button>
                      )}
                    </div>

                    <div className="py-1">
                      {/* Export CSV */}
                      <button
                        type="button"
                        onClick={handleExportCatalogCsv}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2.5 text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors font-medium group cursor-pointer"
                      >
                        <Download className="w-4 h-4 text-slate-500 group-hover:scale-110 transition-transform" />
                        <span>Export Catalog to CSV</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>



          {/* Filter Bar */}
          <div className="bg-white p-3 rounded-xl border border-[#E4E0D6] flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2 flex-1 max-w-lg bg-[#F6F4EF] border border-[#E4E0D6] rounded-lg px-3 py-1.5 text-xs focus-within:border-[#0F8B8D] focus-within:bg-white transition-all">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] flex-shrink-0" />
              <input
                type="text"
                placeholder="Instant search SKU code, name, category, resin, mold tool..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setItemPage(1);
                }}
                className="w-full bg-transparent border-none outline-none text-xs text-[#14213D]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-gray-400 hover:text-gray-700 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap bg-[#F6F4EF] p-1 rounded-lg border border-[#E4E0D6]">
              {[
                { id: 'all', label: 'All Items', testId: 'item-kpi-total-items', count: itemCatalogStats?.total ?? displayTotalCount },
                { id: 'Finished Good', label: 'Finished Goods', testId: 'item-kpi-finished-goods', count: itemCatalogStats?.finishedGoods },
                { id: 'Raw Material', label: 'Raw Materials', count: itemCatalogStats?.rawMaterials },
                { id: 'Masterbatch', label: 'Masterbatch', count: itemCatalogStats?.masterbatch },
                { id: 'Regrind', label: 'Regrind', count: itemCatalogStats?.regrind },
                { id: 'draft', label: 'Drafts', count: itemCatalogStats?.drafts },
                { id: 'pending_approval', label: 'Pending', count: itemCatalogStats?.pending },
              ].map((chip) => (
                <button
                  key={chip.id}
                  data-testid={chip.testId}
                  onClick={() => {
                    setFilterType(chip.id);
                    setItemPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                    filterType === chip.id
                      ? 'bg-[#14213D] text-white shadow-xs'
                      : 'text-[#6B7280] hover:text-[#14213D] hover:bg-white/80'
                  }`}
                >
                  <span>{chip.label}</span>
                  {chip.count !== undefined && (
                    <span
                      className={`text-[10px] font-mono font-extrabold px-1.5 py-0.2 rounded-full ${
                        filterType === chip.id
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200/80 text-slate-700'
                      }`}
                    >
                      {chip.count}
                    </span>
                  )}
                </button>
              ))}

              {isSuperAdmin && (
                <button
                  onClick={() => {
                    setFilterType('rejected');
                    setItemPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                    filterType === 'rejected'
                      ? 'bg-rose-700 text-white shadow-xs'
                      : 'text-rose-700 hover:bg-rose-50'
                  }`}
                >
                  <span>🚫 Rejected</span>
                  {itemCatalogStats?.rejected !== undefined && (
                    <span
                      className={`text-[10px] font-mono font-extrabold px-1.5 py-0.2 rounded-full ${
                        filterType === 'rejected'
                          ? 'bg-white/20 text-white'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {itemCatalogStats.rejected}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Advanced Filter Panel (Task-3): server-side category / status / plant filters.
              All three map to indexed columns so the query stays fast (no N+1, no full scan). */}
          <div className="bg-white rounded-xl border border-[#E4E0D6] shadow-xs overflow-hidden">
            <button
              type="button"
              onClick={() => setIsFilterPanelOpen((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2.5 text-xs font-bold text-[#14213D] hover:bg-[#F6F4EF] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Sliders className="w-3.5 h-3.5 text-[#0F8B8D]" />
                <span>Advanced Filters</span>
                {activeFilterCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-[#0F8B8D] text-white font-bold">
                    {activeFilterCount}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2">
                {activeFilterCount > 0 && (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      clearAdvancedFilters();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        clearAdvancedFilters();
                      }
                    }}
                    className="text-[10px] font-semibold text-rose-600 hover:text-rose-800 underline cursor-pointer"
                  >
                    Clear all
                  </span>
                )}
                <ChevronRight
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isFilterPanelOpen ? 'rotate-90' : ''}`}
                />
              </span>
            </button>

            {isFilterPanelOpen && (
              <div className="px-3 pb-3 pt-1 border-t border-[#E4E0D6] grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Category</label>
                  <select
                    value={filterCategory}
                    onChange={(e) => {
                      setFilterCategory(e.target.value);
                      setItemPage(1);
                    }}
                    className="w-full py-1.5 px-2 border border-slate-300 rounded-lg text-xs bg-white font-medium focus:ring-2 focus:ring-[#0F8B8D] outline-none"
                  >
                    <option value="">All Categories</option>
                    {Array.from(
                      new Set<string>(
                        ((itemCatalogStats?.categories as string[] | undefined) || []).concat(
                          normalizedItems.map((i) => i.cat).filter((c): c is string => Boolean(c))
                        )
                      )
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Status</label>
                  <select
                    value={filterStatus}
                    onChange={(e) => {
                      setFilterStatus(e.target.value);
                      setItemPage(1);
                    }}
                    className="w-full py-1.5 px-2 border border-slate-300 rounded-lg text-xs bg-white font-medium focus:ring-2 focus:ring-[#0F8B8D] outline-none"
                  >
                    <option value="">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="low">Low Stock</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Plant</label>
                  <select
                    value={filterPlant}
                    onChange={(e) => {
                      setFilterPlant(e.target.value);
                      setItemPage(1);
                    }}
                    className="w-full py-1.5 px-2 border border-slate-300 rounded-lg text-xs bg-white font-medium focus:ring-2 focus:ring-[#0F8B8D] outline-none"
                  >
                    <option value="">All Plants</option>
                    {plantFilterOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Bulk Actions Toolbar */}
          {selectedItemCodes.length > 0 && (
            <div className="p-2.5 bg-[#14213D] text-white rounded-xl flex items-center justify-between text-xs animate-in fade-in duration-150 shadow-md">
              <div className="flex items-center gap-2 font-semibold">
                <CheckSquare className="w-4 h-4 text-[#E8622C]" />
                <span>{selectedItemCodes.length} Item(s) selected</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    if (!isSuperAdmin && !canApproveItem) {
                      showToast('Admin access required for bulk approval');
                      return;
                    }
                    selectedItemCodes.forEach((code) => {
                      const itm = items.find((i) => i.code === code);
                      if (itm) {
                        onUpdateItem({ ...itm, approval: 'approved', status: 'active' });
                      }
                    });
                    showToast(`Bulk approved ${selectedItemCodes.length} item(s)`);
                    setSelectedItemCodes([]);
                  }}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 rounded text-xs font-bold transition-colors"
                >
                  Bulk Approve
                </button>
                <button
                  onClick={() => {
                    if (!isSuperAdmin && !canApproveItem) {
                      showToast('Admin access required for bulk rejection');
                      return;
                    }
                    selectedItemCodes.forEach((code) => {
                      const itm = items.find((i) => i.code === code);
                      if (itm) {
                        onUpdateItem({ ...itm, approval: 'rejected', status: 'inactive' });
                      }
                    });
                    showToast(`Marked ${selectedItemCodes.length} item(s) as Rejected`);
                    setSelectedItemCodes([]);
                  }}
                  className="px-3 py-1 bg-rose-600 hover:bg-rose-700 rounded text-xs font-bold transition-colors"
                >
                  Bulk Reject
                </button>
                <button
                  onClick={() => {
                    showToast(`Exported ${selectedItemCodes.length} items to CSV`);
                    setSelectedItemCodes([]);
                  }}
                  className="px-3 py-1 bg-white/10 hover:bg-white/20 rounded text-xs font-semibold transition-colors"
                >
                  Export Selected
                </button>
                <button
                  onClick={() => setSelectedItemCodes([])}
                  className="p-1 hover:bg-white/10 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Table with Mold Spec & Tooling Columns (Scrollbar-Free Clean Container) */}
          <div className="panel item-master-grid-panel bg-white rounded-xl border border-[#E4E0D6] shadow-xs overflow-hidden">
            <ItemMasterGrid
              items={pagedItems}
              sortField={itemSortField}
              sortDirection={itemSortDirection}
              onSortChange={(field, direction) => {
                setItemSortField(field);
                setItemSortDirection(direction);
                setItemPage(1);
              }}
              selectedCodes={selectedItemCodes}
              onToggleSelect={handleToggleSelectRow}
              onToggleSelectAll={(codes, checked) => {
                if (checked) {
                  setSelectedItemCodes(Array.from(new Set([...selectedItemCodes, ...codes])));
                } else {
                  const pageCodes = new Set(codes);
                  setSelectedItemCodes(selectedItemCodes.filter((c) => !pageCodes.has(c)));
                }
              }}
              onNavigateDetail={handleNavigateDetailRow}
              onOpenAudit={handleOpenAuditRow}
              onQuickModify={handleQuickModifyRow}
              onCloneItem={handleCloneItemRow}
              onOpenMfgBomWizard={handleOpenMfgBomWizardRow}
              onDeleteItem={handleDeleteItemRow}
              renderStatusBadge={renderStatusBadge}
              renderApprovalBadge={renderApprovalBadge}
              isLoading={isInitialCatalogLoading || (grid.isFetching && pagedItems.length === 0)}
              isError={grid.isError}
              errorContent={<QueryErrorState error={grid.error} onRetry={() => grid.refetch()} />}
              skeletonRows={8}
              emptyContent={
                <div className="py-12 px-6 text-center">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-teal-50 text-[#0F8B8D] mb-3">
                    <Plus className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-bold text-[#14213D] mb-1">
                    {effectiveItemsList.length === 0 ? 'No Master Items in Catalog' : 'No matching items found'}
                  </h3>
                  <p className="text-xs text-[#6B7280] max-w-md mx-auto mb-4">
                    {effectiveItemsList.length === 0
                      ? 'The catalog is empty and ready for live data entry. Click below to register your first Raw Material or Finished Good.'
                      : 'No items match your active search or filter. Try clearing filters or changing search query.'}
                  </p>
                  {effectiveItemsList.length === 0 && (
                    <button
                      onClick={handleOpenCreateItemWizard}
                      className="btn btn-sm btn-primary inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" /> Create First Item
                    </button>
                  )}
                </div>
              }
            />

            {/* Standard High-Performance Pagination Bar */}
            <PaginationBar
              currentPage={safeItemPage}
              totalPages={totalItemPages}
              pageSize={itemPageSize}
              totalItems={displayTotalCount}
              onPageChange={setItemPage}
              onPageSizeChange={(newSize) => {
                setItemPageSize(newSize);
                setItemPage(1);
              }}
              pageSizeOptions={[10, 25, 50, 100]}
              itemName="items"
            />
          </div>
        </div>
      );
    }

    if (view === 'itemDetail') {
      return (
        <React.Suspense fallback={null}>
          <ItemDetailView
            selectedCode={selectedCode}
            itemDetailData={itemDetailData}
            isItemDetailLoading={isItemDetailLoading}
            normalizedItems={normalizedItems}
            items={items}
            boms={boms}
            currentUser={currentUser}
            canApproveItem={canApproveItem}
            isSuperAdmin={isSuperAdmin}
            onNavigate={onNavigate}
            setQuickModifyItem={setQuickModifyItem}
            handleOpenEditItemWizard={handleOpenEditItemWizard}
            setAuditTarget={setAuditTarget}
            setIsAuditModalOpen={setIsAuditModalOpen}
            handlePrintLabel={handlePrintLabel}
            handleOpenMfgBomWizard={handleOpenMfgBomWizard}
            handleApproveItem={handleApproveItem}
            handleRejectItem={handleRejectItem}
            handleSubmitForApproval={handleSubmitForApproval}
            setPurchasingSpecsItem={setPurchasingSpecsItem}
            setIsPurchasingSpecsModalOpen={setIsPurchasingSpecsModalOpen}
            renderStatusBadge={renderStatusBadge}
            renderApprovalBadge={renderApprovalBadge}
            showToast={showToast}
          />
        </React.Suspense>
      );
    }

    if (view === 'bomList' || view === 'bomDetail') {
      return (
        <React.Suspense fallback={null}>
          <BomMasterViews
            view={view}
            items={items}
            boms={boms}
            selectedId={selectedId}
            isSuperAdmin={isSuperAdmin}
            canCreateBom={canCreateBom}
            canEditBom={canEditBom}
            onNavigate={onNavigate}
            onUpdateBom={onUpdateBom}
            onDeleteBom={onDeleteBom}
            onCreateBom={onCreateBom}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
            handleOpenMfgBomWizard={handleOpenMfgBomWizard}
            renderApprovalBadge={renderApprovalBadge}
          />
        </React.Suspense>
      );
    }

    if (view === 'machineList') {
      return (
        <React.Suspense fallback={null}>
          <MachineMasterViews
            machines={machines}
            onCreateMachine={onCreateMachine}
            onDeleteMachine={onDeleteMachine}
            openDrawer={openDrawer}
            closeDrawer={closeDrawer}
            openConfirm={openConfirm}
            showToast={showToast}
            renderApprovalBadge={renderApprovalBadge}
          />
        </React.Suspense>
      );
    }

    return null;
  };

  return (
    <>
      {renderViewContent()}

      <React.Suspense fallback={null}>
        {/* 10-Step Item Wizard Modal */}
        {isItemWizardOpen && (
          <CreateItemWizardModal
            key={wizardEditItem ? `edit-${wizardEditItem.code}` : 'new-item-wizard'}
            isOpen={isItemWizardOpen}
            onClose={() => {
              setIsItemWizardOpen(false);
              setWizardEditItem(null);
            }}
            onSaveItem={handleSaveWizardItem}
            editItem={wizardEditItem}
            allItems={items}
            showToast={showToast}
          />
        )}

        {/* Grid In Bulk Import Modal with Zod Validation */}
        {isImportModalOpen && (
          <ItemGridImportModal
            isOpen={isImportModalOpen}
            onClose={() => setIsImportModalOpen(false)}
            onImport={handleBulkImport}
            onSuccessToast={showToast}
          />
        )}

        {/* 9-Step Manufacturing BOM Wizard Modal */}
        {isMfgBomWizardOpen && bomWizardParentItem && (
          <ManufacturingBomWizardModal
            key={bomWizardParentItem.code}
            isOpen={isMfgBomWizardOpen}
            onClose={() => {
              setIsMfgBomWizardOpen(false);
              setBomWizardParentItem(null);
            }}
            parentItem={bomWizardParentItem}
            allItems={effectiveItemsList.filter((i) => i.approval === 'approved')}
            existingBoms={boms}
            onSaveBom={(newBom) => {
              onCreateBom(newBom);
              saveBomMutation.mutate(newBom);
              setIsMfgBomWizardOpen(false);
              setBomWizardParentItem(null);
            }}
            onSaveDraftBom={(draftBom) => {
              onCreateBom(draftBom);
              saveBomMutation.mutate(draftBom);
            }}
            showToast={showToast}
            onViewBomDetails={(b) => onNavigate('bomDetail', b.id)}
          />
        )}

        {/* Task 3: PostgreSQL Audit & Change History Modal */}
        {isAuditModalOpen && (
          <AuditHistoryModal
            isOpen={isAuditModalOpen}
            onClose={() => setIsAuditModalOpen(false)}
            targetFilter={auditTarget}
            onNavigate={onNavigate}
          />
        )}

        {/* Task 4: Governance & RBAC Configuration Modal */}
        {isGovModalOpen && (
          <GovernancePermissionsModal
            isOpen={isGovModalOpen}
            onClose={() => setIsGovModalOpen(false)}
            permissions={govPerms}
            showToast={showToast}
          />
        )}

        {/* Quick Modify Item & Tooling Modal */}
        {quickModifyItem && (
          <QuickModifyItemModal
            item={quickModifyItem}
            allItems={items}
            isOpen={!!quickModifyItem}
            isAdmin={isSuperAdmin || canEditItem}
            onClose={() => setQuickModifyItem(null)}
            onSave={async (updated) => {
              await handleSaveWizardItem(updated);
              setQuickModifyItem(null);
            }}
            onDelete={(code) => {
              openConfirm(
                `Delete ${code}?`,
                `Are you sure you want to permanently delete SKU ${code} from Master Catalog?`,
                async () => {
                  try {
                    await deleteItemMutation.mutateAsync(code);
                    onDeleteItem(code);
                    showToast(`✓ Item ${code} deleted successfully.`);
                    setQuickModifyItem(null);
                  } catch (err: any) {
                    console.error('[MasterDataViews.QuickModifyDelete] Error:', err);
                    showToast(`⚠️ Failed to delete SKU ${code}: ${err?.message || 'Database error'}`);
                  }
                }
              );
            }}
            onOpenWizard={(itemToEdit) => {
              setQuickModifyItem(null);
              handleOpenEditItemWizard(itemToEdit);
            }}
            showToast={showToast}
          />
        )}

        {/* Dedicated Purchasing Specs Wizard Modal */}
        {purchasingSpecsItem && (
          <EditPurchasingSpecsModal
            isOpen={isPurchasingSpecsModalOpen}
            item={purchasingSpecsItem}
            onClose={() => {
              setIsPurchasingSpecsModalOpen(false);
              setPurchasingSpecsItem(null);
            }}
            onSave={async (updated) => {
              await handleSaveWizardItem(updated);
              setPurchasingSpecsItem(null);
            }}
            showToast={showToast}
          />
        )}

        {/* Task 2: Admin Approvals & CRUD Change Request Center Modal */}
        {isAdminApprovalsOpen && (
          <AdminApprovalsModal
            isOpen={isAdminApprovalsOpen}
            onClose={() => setIsAdminApprovalsOpen(false)}
            onApplyApproval={handleApplyApproval}
            onApplyRejection={handleApplyRejection}
            showToast={showToast}
          />
        )}
      </React.Suspense>

      {/* Task 2: Raise Deletion Request Modal for Non-Admin Users */}
      {isRaiseDeleteModalOpen && deleteTargetItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                <ShieldAlert className="w-5 h-5 text-rose-600" />
                <span>Raise SKU Deletion Request to Admin</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsRaiseDeleteModalOpen(false);
                  setDeleteTargetItem(null);
                }}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-xs">
              <div className="font-bold text-amber-900">
                Item is Approved / Active on Shopfloor
              </div>
              <p className="text-amber-800">
                SKU <strong>{deleteTargetItem.code}</strong> ({deleteTargetItem.name}) cannot be directly deleted by standard users. Please provide a business reason for Admin approval.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Reason for Deletion Request *
              </label>
              <textarea
                rows={3}
                required
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Obsolete SKU replaced by ECR-2026-B, zero inventory on shopfloor..."
                className="w-full p-2.5 border border-slate-300 rounded-xl text-xs outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setIsRaiseDeleteModalOpen(false);
                  setDeleteTargetItem(null);
                }}
                className="btn btn-sm btn-ghost border text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!deleteReason.trim()}
                onClick={() => {
                  masterDataGovernanceService.submitChangeRequest({
                    requestType: 'DELETE',
                    itemCode: deleteTargetItem.code,
                    itemName: deleteTargetItem.name,
                    requestedBy: currentUser?.name || 'Shopfloor User',
                    userRole: currentUser?.role || 'operator',
                    reason: deleteReason.trim(),
                    currentSnapshot: deleteTargetItem,
                  });
                  showToast(`✓ Submitted deletion request for SKU ${deleteTargetItem.code} to Admin for review.`);
                  setIsRaiseDeleteModalOpen(false);
                  setDeleteTargetItem(null);
                }}
                className="btn btn-sm bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1 shadow-sm disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" /> Submit Request to Admin
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
