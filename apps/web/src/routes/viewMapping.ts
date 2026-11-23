// ============================================================================
// CANONICAL ROUTE & VIEW MAPPINGS
// SP-PLASTECH ERP — frontend/src/routes/viewMapping.ts
// ============================================================================

export const CANONICAL_PATH_TO_VIEW_MAP: Record<string, string> = {
  '/': 'home',
  '/home': 'home',
  '/masterdata/items': 'itemList',
  '/masterdata/boms': 'bomList',
  '/masterdata/machines': 'machineList',
  '/sales/orders': 'soList',
  '/sales/dashboard': 'salesDash',
  '/sales/reports': 'salesReportsHub',
  '/procurement/reports': 'purchaseReportsHub',
  '/finance/reports': 'financeReportsHub',
  '/warehouse/stock': 'stockList',
  '/warehouse/grn': 'grnList',
  '/quality/dashboard': 'qualityDash',
  '/quality/ncrs': 'ncrList',
  '/admin/dashboard': 'adminDash',
  '/procurement/dashboard': 'procurementDash',
  '/manufacturing/dashboard': 'mfgDash',
  '/analytics': 'analyticsDash',
};

export const VIEW_TO_PATH_MAP: Record<string, string> = {
  home: '/',
  financeReportsHub: '/finance/reports',
  salesReportsHub: '/sales/reports',
  purchaseReportsHub: '/procurement/reports',
  salesDash: '/sales/dashboard',
  itemList: '/masterdata/items',
  bomList: '/masterdata/boms',
  machineList: '/masterdata/machines',
  soList: '/sales/orders',
  stockList: '/warehouse/stock',
  grnList: '/warehouse/grn',
  qualityDash: '/quality/dashboard',
  ncrList: '/quality/ncrs',
  adminDash: '/admin/dashboard',
  procurementDash: '/procurement/dashboard',
  mfgDash: '/manufacturing/dashboard',
  analyticsDash: '/analytics',
};

export const VIEW_ALIAS_MAP: Record<string, string> = {
  items: 'itemList',
  item: 'itemList',
  itemlist: 'itemList',
  boms: 'bomList',
  bom: 'bomList',
  bomlist: 'bomList',
  orders: 'soList',
  salesorders: 'soList',
  solist: 'soList',
  stock: 'stockList',
  inventory: 'stockList',
  stocklist: 'stockList',
  machines: 'machineList',
  machinelist: 'machineList',
  ncrs: 'ncrList',
  ncrlist: 'ncrList',
  capas: 'capaList',
  capalist: 'capaList',
};

export function resolveViewFromLocation(pathname: string, search: string): string {
  const urlParams = new URLSearchParams(search);
  const v = urlParams.get('view');
  if (v && v.trim()) {
    const raw = v.trim();
    return VIEW_ALIAS_MAP[raw.toLowerCase()] || raw;
  }
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  if (CANONICAL_PATH_TO_VIEW_MAP[cleanPath]) {
    return CANONICAL_PATH_TO_VIEW_MAP[cleanPath];
  }
  const stripped = cleanPath.replace(/^\//, '');
  if (stripped) {
    return VIEW_ALIAS_MAP[stripped.toLowerCase()] || stripped;
  }
  return 'home';
}

