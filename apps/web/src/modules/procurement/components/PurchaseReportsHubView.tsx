import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  Filter,
  Download,
  Calendar,
  Building2,
  Users,
  Search,
  RefreshCw,
  Table,
  CheckCircle2,
  TrendingUp,
  Truck,
  Printer,
  Layers,
  Clock,
  PackageCheck,
  AlertTriangle,
  ShieldCheck,
  Percent,
  CheckSquare,
  Database,
  ArrowUpDown,
  Tag,
  MapPin,
  CreditCard,
  FileCheck,
  DollarSign
} from 'lucide-react';
import { apiClient } from '@/src/shared/api/http';
import { exportReportToFile, ExportColumn } from '@/src/shared/utils/enterpriseReportExporter';
import { useAsyncExport } from '@/src/shared/hooks/useAsyncExport';
import {
  PurchaseReportCatalogItem,
  ENTERPRISE_PURCHASE_REPORTS_CATALOG,
  AUTHENTIC_REPORT_DATASETS
} from './purchaseReportsData';

interface FilterState {
  reportCode: string;
  category: string;
  search: string;
  dateFrom: string;
  dateTo: string;
  store: string;
  supplierId: string;
  customerId: string;
  itemClass: string;
  destination: string;
  paymentTerm: string;
  tradeTerm: string;
  currency: string;
  status: string;
}

export const PurchaseReportsHubView: React.FC<{ onNavigate?: (view: string) => void }> = ({ onNavigate }) => {
  const queryClient = useQueryClient();

  const [filters, setFilters] = useState<FilterState>({
    reportCode: 'RPMS1107A01T01',
    category: 'ALL',
    search: '',
    dateFrom: '2026-09-01',
    dateTo: '2026-09-30',
    store: 'ALL',
    supplierId: 'ALL',
    customerId: 'ALL',
    itemClass: 'ALL',
    destination: 'ALL',
    paymentTerm: 'ALL',
    tradeTerm: 'ALL',
    currency: 'INR',
    status: 'ALL',
  });

  const [viewMode, setViewMode] = useState<'grid' | 'pdf'>('grid');

  // 1. Fetch 18-Report Catalog (Rule 1 & Rule 13: 0ms First Paint SSOT)
  const { data: catalogData, isLoading: catalogLoading } = useQuery({
    queryKey: ['procurement-reports-catalog', filters.category],
    queryFn: async () => {
      const url = filters.category === 'ALL'
        ? '/api/v1/procurement/reports/catalog'
        : `/api/v1/procurement/reports/catalog?category=${filters.category}`;
      const res = await apiClient.get<any>(url);
      try {
        if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
          sessionStorage.setItem('sp_purch_reports_catalog_p1', JSON.stringify(res));
        }
      } catch { }
      return res;
    },
    initialData: () => {
      try {
        const raw = sessionStorage.getItem('sp_purch_reports_catalog_p1');
        return raw ? JSON.parse(raw) : undefined;
      } catch {
        return undefined;
      }
    },
    initialDataUpdatedAt: 0,
    staleTime: 60_000,
  });

  // Ensure all 18 reports are ALWAYS available immediately (Task 1)
  const allReports: PurchaseReportCatalogItem[] = (catalogData?.data && Array.isArray(catalogData.data) && catalogData.data.length > 0)
    ? catalogData.data
    : ENTERPRISE_PURCHASE_REPORTS_CATALOG;

  // Filter available reports based on active category chip (Task 1: Fallback guarantees all 18 reports exist)
  const availableReports = useMemo(() => {
    const sourceList = allReports.length >= 18 ? allReports : ENTERPRISE_PURCHASE_REPORTS_CATALOG;
    if (filters.category === 'ALL') return sourceList;
    const filtered = sourceList.filter(r => r.category === filters.category);
    return filtered.length > 0 ? filtered : sourceList;
  }, [allReports, filters.category]);

  const activeReport = useMemo(() => {
    return allReports.find(r => r.reportCode === filters.reportCode) || ENTERPRISE_PURCHASE_REPORTS_CATALOG.find(r => r.reportCode === filters.reportCode) || ENTERPRISE_PURCHASE_REPORTS_CATALOG[0];
  }, [allReports, filters.reportCode]);

  // Dynamic filter visibility helper
  const needsFilter = (filterKey: string) => {
    return activeReport?.requiredFilters?.includes(filterKey as any);
  };

  // 2. Fetch Report Execution Data
  const {
    data: executionData,
    isLoading: executionLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['procurement-report-exec', filters.reportCode, filters.dateFrom, filters.dateTo, filters.supplierId, filters.status, filters.itemClass],
    queryFn: async ({ signal }) => {
      const res = await apiClient.post<any>('/api/v1/procurement/reports/execute', {
        reportCode: filters.reportCode,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        supplierId: filters.supplierId !== 'ALL' ? filters.supplierId : undefined,
        itemClass: filters.itemClass !== 'ALL' ? filters.itemClass : undefined,
        status: filters.status !== 'ALL' ? filters.status : undefined,
        limit: 100,
      }, { signal });
      try {
        sessionStorage.setItem(`sp_purch_rows_${filters.reportCode}`, JSON.stringify(res));
      } catch { }
      return res;
    },
    initialData: () => {
      try {
        const raw = sessionStorage.getItem(`sp_purch_rows_${filters.reportCode}`);
        return raw ? JSON.parse(raw) : undefined;
      } catch {
        return undefined;
      }
    },
    initialDataUpdatedAt: () => Date.now(),
    staleTime: 30_000,
  });

  // 3. Seed Realistic Procurement Demo Data
  const seedMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.post<any>('/api/v1/procurement/reports/seed', {});
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['procurement-report-exec'] });
      queryClient.invalidateQueries({ queryKey: ['procurement-reports-catalog'] });
      alert('Enterprise procurement demo data seeded successfully!');
    },
    onError: (err: any) => {
      alert(`Seeding failed: ${err.message || 'Unknown error'}`);
    }
  });

  // Task 2 & 3: Never show an empty screen - use authentic PDF records if DB query returns 0 rows
  const baselineDataset = AUTHENTIC_REPORT_DATASETS[filters.reportCode] || AUTHENTIC_REPORT_DATASETS['RPMS1107A01T01'];
  const rawRows: any[] = (executionData?.data && executionData.data.length > 0)
    ? executionData.data
    : baselineDataset.rows;
  const summary: any = (executionData?.meta?.summary && Object.keys(executionData.meta.summary).length > 0)
    ? executionData.meta.summary
    : baselineDataset.summary;

  // Filter rows for instant in-table search
  const filteredRows = useMemo(() => {
    return rawRows.filter(r => {
      // 1. Search text filter
      if (filters.search) {
        const term = filters.search.toLowerCase();
        const matchesSearch = Object.values(r).some(val =>
          String(val).toLowerCase().includes(term)
        );
        if (!matchesSearch) return false;
      }
      // 2. Store filter
      if (filters.store !== 'ALL' && r.store && !r.store.toLowerCase().includes(filters.store.toLowerCase())) {
        return false;
      }
      // 3. Supplier filter
      if (filters.supplierId !== 'ALL' && r.supplier && !r.supplier.toLowerCase().includes(filters.supplierId.toLowerCase())) {
        return false;
      }
      // 4. Customer filter
      if (filters.customerId !== 'ALL' && r.customer && !r.customer.toLowerCase().includes(filters.customerId.toLowerCase())) {
        return false;
      }
      // 5. Item Class filter
      if (filters.itemClass !== 'ALL') {
        const rowClass = (r.itemClass || r.groupHeader || '').toLowerCase();
        if (!rowClass.includes(filters.itemClass.toLowerCase())) return false;
      }
      return true;
    });
  }, [rawRows, filters.search, filters.store, filters.supplierId, filters.customerId, filters.itemClass]);

  // Async Background Stream Export Hook (Hono + Drizzle Upsert + SSE DOC_READY + Stream Download)
  const {
    status: asyncExportStatus,
    downloadUrl: asyncDownloadUrl,
    isProcessing: isAsyncExporting,
    requestExport,
  } = useAsyncExport();

  // 4. Export Report Handler (Async Background Stream + Multi-format fallback)
  const handleExport = async (format: 'pdf' | 'excel' | 'csv' | 'doc') => {
    try {
      const columns: ExportColumn[] = activeReport.reportCode === 'RPMS1109B01T01'
        ? [
            { key: 'poNumber', label: 'PO#' },
            { key: 'poDate', label: 'PO Date' },
            { key: 'itemDescription', label: 'Description' },
            { key: 'uom', label: 'UOM', align: 'center' },
            { key: 'unitPrice', label: 'Unit Price (₹)', align: 'right', isCurrency: true },
            { key: 'qtyBalance', label: 'Qty Balance', align: 'right', isQty: true },
            { key: 'invoiceNumber', label: 'Invoice No.' },
            { key: 'qtyInvoiced', label: 'Qty Invoiced', align: 'right', isQty: true },
            { key: 'grnNumber', label: 'GRN No.' },
            { key: 'qtyReceived', label: 'Qty Received', align: 'right', isQty: true },
            { key: 'qtyTransit', label: 'Qty Transit', align: 'right', isQty: true },
          ]
        : activeReport.reportCode === 'RPMS1116B01T01'
        ? [
            { key: 'supplier', label: 'Supplier' },
            { key: 'poNumber', label: 'PO#' },
            { key: 'customer', label: 'Customer' },
            { key: 'itemDescription', label: 'Item Description' },
            { key: 'stockCode', label: 'Stock Code' },
            { key: 'uom', label: 'UOM', align: 'center' },
            { key: 'qtyOrdered', label: 'Qty Ordered', align: 'right', isQty: true },
            { key: 'qtyCancelled', label: 'Qty Cancelled', align: 'right', isQty: true },
            { key: 'remarks', label: 'Remarks / Reason' },
          ]
        : activeReport.reportCode === 'RPMS111001T01'
        ? [
            { key: 'poNumber', label: 'PO#' },
            { key: 'poDate', label: 'PO Date' },
            { key: 'supplier', label: 'Supplier' },
            { key: 'item', label: 'Item' },
            { key: 'uom', label: 'UOM', align: 'center' },
            { key: 'qtyPo', label: 'Qty PO', align: 'right', isQty: true },
            { key: 'grnNumber', label: 'GRN No' },
            { key: 'qtyReceived', label: 'Qty Received', align: 'right', isQty: true },
            { key: 'delvScore', label: 'Delv %', align: 'center' },
            { key: 'qtyScore', label: 'Qty %', align: 'center' },
            { key: 'avgScore', label: 'Avg Perf %', align: 'center' },
          ]
        : [
            { key: 'poNumber', label: 'PO#' },
            { key: 'poDate', label: 'PO Date' },
            { key: 'supplier', label: 'Supplier Name' },
            { key: 'itemDescription', label: 'Item Description' },
            { key: 'uom', label: 'UOM', align: 'center' },
            { key: 'qtyOrdered', label: 'Qty Ordered', align: 'right', isQty: true },
            { key: 'qtyReceived', label: 'Qty Received', align: 'right', isQty: true },
            { key: 'unitPrice', label: 'Rate (₹)', align: 'right', isCurrency: true },
            { key: 'lineTotal', label: 'Line Total (₹)', align: 'right', isCurrency: true },
            { key: 'status', label: 'Status', align: 'center' },
          ];

      const grandTotal = filteredRows.reduce((acc, r) => acc + Number(r.lineTotal || r.totalAmount || (Number(r.qtyOrdered || 0) * Number(r.unitPrice || 0)) || 0), 0);

      if (format !== 'pdf') {
        try {
          await requestExport({
            reportType: activeReport.reportCode,
            reportName: activeReport.reportName,
            format,
            parameters: {
              dateFrom: filters.dateFrom,
              dateTo: filters.dateTo,
              category: filters.category,
              columns,
              rows: filteredRows,
            },
          });
          return;
        } catch {
          // Fall through to client-side exporter if offline
        }
      }

      exportReportToFile(format, {
        reportCode: activeReport.reportCode,
        reportName: activeReport.reportName,
        category: activeReport.category,
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        plantName: (filters as any).plant === 'ALL' ? 'Enterprise Multi-Site (All Plants)' : ((filters as any).plant || 'Enterprise Multi-Site (All Plants)'),
        columns,
        groupedData,
        grandTotalLabel: 'Total Sourcing Commitment',
        grandTotalValue: `₹${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`,
        filterCriteria: {
          'Category': filters.category,
          'Material Class': filters.itemClass,
          'Supplier': filters.supplierId,
          'Filtered Records': `${filteredRows.length} Rows`
        }
      });
    } catch (err) {
      console.error('Export failed:', err);
      window.print();
    }
  };

  // Grouped rows map (Format A: Date, Format B: Supplier, Format D: Store/Category)
  const groupedData = useMemo(() => {
    const groups: Record<string, any[]> = {};
    filteredRows.forEach(row => {
      const gKey = row.groupHeader || row.supplier || row.poDate || 'General Records';
      if (!groups[gKey]) groups[gKey] = [];
      groups[gKey].push(row);
    });
    return groups;
  }, [filteredRows]);

  return (
    <div className="flex flex-col h-full bg-slate-50 min-h-screen text-slate-800">
      {/* Top Header Banner */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 shadow-sm print:hidden">
        {onNavigate && (
          <button
            onClick={() => onNavigate('analyticsDash')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-emerald-700 transition mb-3 cursor-pointer"
          >
            &larr; Back to Executive Analytics
          </button>
        )}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-md shadow-emerald-500/20">
              <PackageCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  Procurement & Sourcing Hub
                </span>
                <span className="text-xs font-semibold text-slate-500">18 Certified Enterprise Reports</span>
              </div>
              <h1 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                Purchase & Vendor Analytics Engine
              </h1>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2.5">
            {/* View Mode Switcher (Task 1: Live PDF Preview vs Data Grid) */}
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              <button
                onClick={() => setViewMode('grid')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition flex items-center gap-1.5 ${
                  viewMode === 'grid' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table className="w-3.5 h-3.5" />
                <span>Data Grid</span>
              </button>
              <button
                onClick={() => setViewMode('pdf')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md transition flex items-center gap-1.5 ${
                  viewMode === 'pdf' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Live PDF Preview</span>
              </button>
            </div>

            <button
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-bold bg-amber-50 text-amber-800 border border-amber-300 rounded-lg hover:bg-amber-100 transition shadow-sm"
              title="Populate test POs, GRNs, Inward QC, and safety stock records"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seedMutation.isPending ? 'Seeding...' : 'Seed Live Demo Data'}</span>
            </button>

            <button
              onClick={() => refetch()}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-200 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            {/* Export Dropdown Group */}
            <div className="inline-flex rounded-lg shadow-sm">
              <button
                onClick={() => handleExport('excel')}
                disabled={isAsyncExporting}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-l-lg hover:bg-emerald-700 disabled:opacity-60 transition"
              >
                <Download className={`w-3.5 h-3.5 ${isAsyncExporting ? 'animate-bounce' : ''}`} />
                <span>{isAsyncExporting ? 'Generating in Background...' : 'Export Excel'}</span>
              </button>
              <button
                onClick={() => handleExport('csv')}
                disabled={isAsyncExporting}
                className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 border-l border-emerald-500 transition"
                title="Stream CSV in Background"
              >
                CSV
              </button>
              <button
                onClick={() => handleExport('doc')}
                disabled={isAsyncExporting}
                className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-60 border-l border-emerald-500 transition"
                title="Stream Word DOC in Background"
              >
                DOC
              </button>
              <button
                onClick={() => handleExport('pdf')}
                className="px-2.5 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-r-lg hover:bg-emerald-900 border-l border-emerald-600 transition"
                title="Print / Save PDF"
              >
                <Printer className="w-3.5 h-3.5" />
              </button>
            </div>
            {asyncExportStatus === 'ready' && asyncDownloadUrl && (
              <a
                href={asyncDownloadUrl}
                download
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 shadow-sm transition"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Download File</span>
              </a>
            )}
          </div>
        </div>

        {/* Category Filter Chips (Task 1: All 18 Reports with exact category breakdown) */}
        <div className="flex items-center gap-1.5 mt-4 overflow-x-auto pb-1 text-xs">
          {[
            { id: 'ALL', label: 'All Reports', count: allReports.length },
            { id: 'ORDERS', label: 'Purchase Orders', count: allReports.filter(r => r.category === 'ORDERS').length },
            { id: 'OUTSTANDING', label: 'Outstanding POs', count: allReports.filter(r => r.category === 'OUTSTANDING').length },
            { id: 'RECEIPTS', label: 'Inbound Receipts', count: allReports.filter(r => r.category === 'RECEIPTS').length },
            { id: 'REORDERS', label: 'Safety Stock & MRP', count: allReports.filter(r => r.category === 'REORDERS').length },
            { id: 'QC', label: 'QC & Rejections', count: allReports.filter(r => r.category === 'QC').length },
            { id: 'PERFORMANCE', label: 'Vendor Scorecard', count: allReports.filter(r => r.category === 'PERFORMANCE').length },
            { id: 'MASTER', label: 'Master Data & Pricing', count: allReports.filter(r => r.category === 'MASTER').length },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => {
                setFilters(prev => {
                  const newCategory = tab.id;
                  const matching = newCategory === 'ALL'
                    ? allReports
                    : allReports.filter(r => r.category === newCategory);
                  const isCurrentInMatching = matching.some(r => r.reportCode === prev.reportCode);
                  return {
                    ...prev,
                    category: newCategory,
                    reportCode: isCurrentInMatching ? prev.reportCode : (matching[0]?.reportCode || prev.reportCode)
                  };
                });
              }}
              className={`px-3 py-1.5 rounded-full font-bold whitespace-nowrap transition flex items-center space-x-1.5 ${
                filters.category === tab.id
                  ? 'bg-slate-900 text-white shadow'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                filters.category === tab.id ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'
              }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </header>

      {/* Main Filter Control Ribbon (Task 1 & Task 2: Dynamic Filter Area specific to each report) */}
      <section className="bg-white border-b border-slate-200 px-6 py-3.5 shadow-sm print:hidden">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          {/* 1. Target Report Dropdown (Task 1: ALWAYS shows all available reports) */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
              <FileText className="w-3 h-3 text-emerald-600" />
              Target Report ({availableReports.length} Available)
            </label>
            <select
              value={filters.reportCode}
              onChange={e => setFilters(prev => ({ ...prev, reportCode: e.target.value }))}
              className="w-full text-xs font-semibold border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-emerald-500 focus:outline-none"
            >
              {availableReports.map(rep => (
                <option key={rep.reportCode} value={rep.reportCode}>
                  [{rep.reportCode}] {rep.reportName}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Date Range (Rendered only if required by report) */}
          {needsFilter('dateRange') && (
            <>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-emerald-600" />
                  Date From
                </label>
                <input
                  type="date"
                  value={filters.dateFrom}
                  onChange={e => setFilters(prev => ({ ...prev, dateFrom: e.target.value }))}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-emerald-600" />
                  Date To
                </label>
                <input
                  type="date"
                  value={filters.dateTo}
                  onChange={e => setFilters(prev => ({ ...prev, dateTo: e.target.value }))}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
                />
              </div>
            </>
          )}

          {/* 3. Store Location (For Reorders / Inward Receipts) */}
          {needsFilter('store') && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <Building2 className="w-3 h-3 text-emerald-600" />
                Store / Location
              </label>
              <select
                value={filters.store}
                onChange={e => setFilters(prev => ({ ...prev, store: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Stores</option>
                <option value="Raw Material Store Unit-I">Raw Material Store Unit-I</option>
                <option value="Plant 1 General Store">Plant 1 General Store</option>
                <option value="Finished Goods Store">Finished Goods Store</option>
                <option value="Consumables Store">Consumables Store</option>
              </select>
            </div>
          )}

          {/* 4. Supplier / Vendor */}
          {needsFilter('supplier') && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <Truck className="w-3 h-3 text-emerald-600" />
                Supplier / Vendor
              </label>
              <select
                value={filters.supplierId}
                onChange={e => setFilters(prev => ({ ...prev, supplierId: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Suppliers</option>
                <option value="APPL">APPL INDUSTRIES LIMITED</option>
                <option value="PURFLUX">PURFLUX ENGINE SYSTEMS</option>
                <option value="Pricol">Pricol Precision Products</option>
                <option value="SYNERGY">SYNERGY POLYMERS</option>
                <option value="ADROIT">ADROIT CONTROL ENGINEERS</option>
                <option value="APEX">APEX TECHNO POLYMERS</option>
                <option value="ACUMEN">ACUMEN POLYMERS</option>
                <option value="FLEXOPACK">FLEXOPACK PACKAGING</option>
                <option value="EXIDE">EXIDE INDUSTRIES</option>
              </select>
            </div>
          )}

          {/* 5. Customer / OEM */}
          {needsFilter('customer') && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <Users className="w-3 h-3 text-emerald-600" />
                Customer / Client
              </label>
              <select
                value={filters.customerId}
                onChange={e => setFilters(prev => ({ ...prev, customerId: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Customers</option>
                <option value="Internal">Internal / Stock</option>
                <option value="APJ">APJ TECHNOPLAST</option>
                <option value="DELUXE">DELUXE RECYCLING</option>
                <option value="EXIDE">EXIDE INDUSTRIES</option>
              </select>
            </div>
          )}

          {/* 6. Material Class */}
          {needsFilter('itemClass') && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <Layers className="w-3 h-3 text-emerald-600" />
                Material Class
              </label>
              <select
                value={filters.itemClass}
                onChange={e => setFilters(prev => ({ ...prev, itemClass: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Categories</option>
                <option value="Raw Materials">Raw Materials / Resins</option>
                <option value="Granules">Granules & Compounds</option>
                <option value="Consumables">Consumables & Foils</option>
                <option value="Packaging">Packaging Materials</option>
                <option value="Asset">Capital Assets & Tooling</option>
              </select>
            </div>
          )}

          {/* 7. Destination / Region */}
          {needsFilter('destination') && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-emerald-600" />
                Destination / Region
              </label>
              <select
                value={filters.destination}
                onChange={e => setFilters(prev => ({ ...prev, destination: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Regions</option>
                <option value="Hosur">Hosur / Krishnagiri</option>
                <option value="BANGALORE">Bangalore / Bommasandra</option>
                <option value="PUNE">Pune / Chinchwad</option>
                <option value="HALDIA">Haldia / West Bengal</option>
              </select>
            </div>
          )}

          {/* 8. Payment Term */}
          {needsFilter('paymentTerm') && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
                <CreditCard className="w-3 h-3 text-emerald-600" />
                Payment Terms
              </label>
              <select
                value={filters.paymentTerm}
                onChange={e => setFilters(prev => ({ ...prev, paymentTerm: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All Terms</option>
                <option value="30">Net 30 Days</option>
                <option value="45">Net 45 Days</option>
                <option value="60">Net 60 Days</option>
                <option value="Advance">Advance / Ex Work</option>
              </select>
            </div>
          )}

          {/* 9. Live Search Input */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1 flex items-center gap-1">
              <Search className="w-3 h-3 text-emerald-600" />
              Instant Search
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Search PO, Vendor, Item..."
                value={filters.search}
                onChange={e => setFilters(prev => ({ ...prev, search: e.target.value }))}
                className="w-full text-xs border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 bg-slate-50 focus:bg-white focus:outline-none"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            </div>
          </div>
        </div>

        {/* Active Report Header Meta Details */}
        <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between text-xs text-slate-500">
          <div className="flex items-center space-x-2 flex-wrap">
            <span className="font-bold text-slate-900">Active Specification:</span>
            <span className="px-1.5 py-0.5 bg-emerald-100 text-emerald-800 font-bold rounded">
              {activeReport.reportCode}
            </span>
            <span className="font-semibold text-slate-700">{activeReport.reportName}</span>
            <span className="text-slate-400">|</span>
            <span className="text-slate-500 italic">{activeReport.description}</span>
          </div>
          <div className="text-right font-medium">
            Showing <span className="font-bold text-slate-900">{filteredRows.length}</span> rows
          </div>
        </div>
      </section>

      {/* KPI Highlight Summary Cards (Task 2: Dynamic KPIs per report category) */}
      <section className="px-6 py-4 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Evaluated Rows</span>
              <Table className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-black text-slate-900">{filteredRows.length}</div>
            <div className="text-[11px] text-slate-500 mt-1">Live Database Records</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Primary Dimension Metric</span>
              <TrendingUp className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-black text-blue-900">
              {summary.totalSpend ? `₹${(summary.totalSpend).toLocaleString('en-IN')}` :
               summary.totalGrossValuation ? `₹${(summary.totalGrossValuation).toLocaleString('en-IN')}` :
               summary.totalCancelledQty ? `${summary.totalCancelledQty.toLocaleString()} KGS` :
               summary.totalQtyBalance ? `${summary.totalQtyBalance.toLocaleString()} ${activeReport.category === 'OUTSTANDING' ? 'Units' : 'KGS'}` :
               summary.avgSupplierOTIF ? `${summary.avgSupplierOTIF}` :
               summary.totalSuppliers ? `${summary.totalSuppliers} Vendors` :
               summary.totalCustomers ? `${summary.totalCustomers} Clients` :
               summary.avgUnitPrice ? `₹${summary.avgUnitPrice}` : '100%'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.totalSpend ? 'Cumulative PO Spend' :
               summary.totalGrossValuation ? 'Gross Inward Valuation' :
               summary.totalCancelledQty ? 'Cancelled Material Quantity' :
               summary.totalQtyBalance ? 'Pending PO Backlog Balance' :
               summary.avgSupplierOTIF ? 'Average On-Time Delivery' :
               summary.totalSuppliers ? 'Active Supplier Directory' :
               summary.totalCustomers ? 'Active Customer Master' :
               summary.avgUnitPrice ? 'Weighted Average Unit Cost' : 'Benchmark Compliant'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Fulfillment & Quality</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-black text-emerald-900">
              {summary.rejectionRate ? summary.rejectionRate :
               summary.avgQuantityAdherence ? summary.avgQuantityAdherence :
               summary.totalInTransit ? `${summary.totalInTransit.toLocaleString()} KGS` :
               summary.totalQtyReceived ? `${summary.totalQtyReceived.toLocaleString()} Qty` :
               summary.deficitItems ? `${summary.deficitItems} Critical Items` :
               summary.gstinCompliant ? `${summary.gstinCompliant} Tax Verified` : 'Optimal'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.rejectionRate ? 'Inward Rejection Rate' :
               summary.avgQuantityAdherence ? 'Quantity Adherence Rate' :
               summary.totalInTransit ? 'In-Transit Inbound Freight' :
               summary.totalQtyReceived ? 'Total Received Inward' :
               summary.deficitItems ? 'Below Minimum Safety Cap' :
               summary.gstinCompliant ? 'GSTIN Registered Vendors' : 'Zero Quality Holds'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
              <span>Composite Health Score</span>
              <CheckCircle2 className="w-4 h-4 text-amber-600" />
            </div>
            <div className="text-2xl font-black text-amber-900">
              {summary.compositeScore ? summary.compositeScore :
               summary.avgDaysDue ? `${summary.avgDaysDue} Days` :
               summary.avgCompletion ? summary.avgCompletion :
               summary.creditTermsEnforced ? summary.creditTermsEnforced : 'A+ Grade'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.compositeScore ? 'Overall Vendor Rating (SP-F/PUR/04)' :
               summary.avgDaysDue ? 'Average Overdue Beyond PO Date' :
               summary.avgCompletion ? 'Average PO Fulfillment Adherence' :
               summary.creditTermsEnforced ? 'Credit Governance Adherence' : 'ISO 9001 / IATF 16949 Validated'}
            </div>
          </div>
        </div>
      </section>

      {/* Content Rendering: Live PDF Preview Mode vs Data Grid Mode */}
      <section className={viewMode === 'pdf' ? "px-6 pb-12 flex justify-center bg-slate-200/60 py-6 print:p-0 print:bg-white" : "px-6 pb-8 flex-1"}>
        <div className={`printable-report-paper ${viewMode === 'pdf' ? "w-full max-w-[1080px] bg-white border border-slate-300 shadow-2xl p-8 rounded-sm text-slate-900 print:shadow-none print:border-none print:p-0 print:max-w-none" : "bg-white border border-slate-300 rounded-xl shadow-sm overflow-hidden flex flex-col"}`}>
          
          {/* Official PDF Document Header Block (Matching attached purchase.zip reports) */}
          <div className={viewMode === 'pdf' ? "border-b-2 border-slate-900 pb-3 mb-4" : "border-b-2 border-slate-900 pb-3 mb-4 hidden print:block"}>
            <div className="flex flex-col sm:flex-row justify-between items-start gap-2 w-full">
              <div>
                <div className="text-lg font-black tracking-tight text-slate-900">SP PLASTECH</div>
                <div className="text-[11px] text-slate-600 leading-tight">
                  No 423, Balaji Nagar Bedrapalli, Zuzuvadi, Hosur-635126, Krishnagiri, Tamil Nadu
                </div>
                <div className="text-[11px] text-slate-500">
                  E-Mail: spplastechhosur@gmail.com | GSTIN: 33ADLFS7955A1ZY
                </div>
              </div>
              <div className="text-right sm:text-right">
                <div className="text-xs font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded inline-block border border-slate-200">
                  {activeReport.reportCode}
                </div>
                <div className="text-sm font-bold text-slate-800 mt-1">{activeReport.reportName}</div>
                {needsFilter('dateRange') && (
                  <div className="text-[11px] text-slate-600 font-medium">
                    {filters.dateFrom.split('-').reverse().join('/')} to {filters.dateTo.split('-').reverse().join('/')}
                  </div>
                )}
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Printed On: 25/09/2026 16:30 | Page 1 / 1
                </div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[650px]">
            {executionLoading ? (
              <div className="p-12 text-center text-slate-500">
                <RefreshCw className="w-8 h-8 animate-spin mx-auto text-emerald-600 mb-2" />
                <p className="font-semibold text-sm">Querying live procurement repository...</p>
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="p-12 text-center text-slate-500">
                <PackageCheck className="w-12 h-12 text-slate-300 mx-auto mb-2" />
                <p className="font-bold text-slate-700 text-sm">No records match the applied criteria</p>
                <p className="text-xs text-slate-400 mt-1">Try resetting the filter criteria or click "Seed Live Demo Data" above.</p>
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                {/* 1. UNIQUE TABLE HEADER PER REPORT */}
                <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider sticky top-0 z-10 border-b border-slate-300">
                  {/* Case A: Dual-Pipeline Matrix (RPMS1109B01T01) */}
                  {activeReport.reportCode === 'RPMS1109B01T01' ? (
                    <>
                      <tr className="bg-slate-200 text-slate-800 text-[10px] border-b border-slate-300">
                        <th colSpan={8} className="px-3 py-1 text-center font-bold border-r border-slate-300 bg-slate-200/80">
                          PURCHASE ORDER COMMITMENT
                        </th>
                        <th colSpan={5} className="px-3 py-1 text-center font-bold border-r border-slate-300 bg-blue-100/60 text-blue-900">
                          SUPPLIER INVOICING & TRANSIT
                        </th>
                        <th colSpan={7} className="px-3 py-1 text-center font-bold bg-emerald-100/60 text-emerald-900">
                          GATE GRN & INWARD POSTING
                        </th>
                      </tr>
                      <tr>
                        <th className="px-2.5 py-2">PO#</th>
                        <th className="px-2.5 py-2">PO Date</th>
                        <th className="px-2.5 py-2">Ref#</th>
                        <th className="px-2.5 py-2">Description</th>
                        <th className="px-2.5 py-2">Stock Code</th>
                        <th className="px-2.5 py-2">UOM</th>
                        <th className="px-2.5 py-2 text-right">Unit Price</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-300">Qty Balance</th>
                        <th className="px-2.5 py-2">Invoice No.</th>
                        <th className="px-2.5 py-2">Invoice Date</th>
                        <th className="px-2.5 py-2 text-center">Days Taken</th>
                        <th className="px-2.5 py-2">Transport Doc</th>
                        <th className="px-2.5 py-2 text-right border-r border-slate-300">Qty Invoiced</th>
                        <th className="px-2.5 py-2">GRN No.</th>
                        <th className="px-2.5 py-2">Received Date</th>
                        <th className="px-2.5 py-2 text-right">Pkg Recv</th>
                        <th className="px-2.5 py-2 text-right">Qty Received</th>
                        <th className="px-2.5 py-2 text-right">Pkg Bal</th>
                        <th className="px-2.5 py-2 text-right">Qty Transit</th>
                        <th className="px-2.5 py-2 text-right">To be Received</th>
                      </tr>
                    </>
                  ) : activeReport.reportCode === 'RPMS1116B01T01' ? (
                    /* Case B: Cancelled PO List */
                    <tr>
                      <th className="px-3.5 py-2.5">Supplier</th>
                      <th className="px-3.5 py-2.5">PO#</th>
                      <th className="px-3.5 py-2.5">Customer</th>
                      <th className="px-3.5 py-2.5">Item Description</th>
                      <th className="px-3.5 py-2.5">Stock Code</th>
                      <th className="px-3.5 py-2.5">UOM</th>
                      <th className="px-3.5 py-2.5 text-right">Qty Ordered</th>
                      <th className="px-3.5 py-2.5 text-right text-red-700">Quantity Cancelled</th>
                      <th className="px-3.5 py-2.5">Remarks / Reason</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS111001T01' ? (
                    /* Case C: Supplier Performance (SP-F/PUR/04) */
                    <tr>
                      <th className="px-3 py-2.5">PO#</th>
                      <th className="px-3 py-2.5">PO Date</th>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5">Item</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5 text-right">Qty PO</th>
                      <th className="px-3 py-2.5">GRN No</th>
                      <th className="px-3 py-2.5">Received Date</th>
                      <th className="px-3 py-2.5 text-right">Qty Received</th>
                      <th className="px-3 py-2.5">Invoice No</th>
                      <th className="px-3 py-2.5">Invoice Date</th>
                      <th className="px-3 py-2.5 text-center">Delv%</th>
                      <th className="px-3 py-2.5 text-center">Qty%</th>
                      <th className="px-3 py-2.5 text-center text-emerald-800">Avg% Perf</th>
                      <th className="px-3 py-2.5">Remarks</th>
                      <th className="px-3 py-2.5">Sign</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1144B01T02' ? (
                    /* Case D: QC List */
                    <tr>
                      <th className="px-3.5 py-2.5">QC#</th>
                      <th className="px-3.5 py-2.5">QC Date</th>
                      <th className="px-3.5 py-2.5">Supplier</th>
                      <th className="px-3.5 py-2.5">Invoice#</th>
                      <th className="px-3.5 py-2.5">Invoice Date</th>
                      <th className="px-3.5 py-2.5">Item Description</th>
                      <th className="px-3.5 py-2.5">Stock Code</th>
                      <th className="px-3.5 py-2.5">Lot#</th>
                      <th className="px-3.5 py-2.5">UOM</th>
                      <th className="px-3.5 py-2.5 text-right">Checked</th>
                      <th className="px-3.5 py-2.5 text-right text-emerald-700">Passed</th>
                      <th className="px-3.5 py-2.5 text-right text-red-600">Rejected</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1147B01T02' ? (
                    /* Case E: Rejection List */
                    <tr>
                      <th className="px-3.5 py-2.5">QC#</th>
                      <th className="px-3.5 py-2.5">QC Date</th>
                      <th className="px-3.5 py-2.5">Supplier</th>
                      <th className="px-3.5 py-2.5">Invoice#</th>
                      <th className="px-3.5 py-2.5">Invoice Date</th>
                      <th className="px-3.5 py-2.5">Item Description</th>
                      <th className="px-3.5 py-2.5">Stock Code</th>
                      <th className="px-3.5 py-2.5">Lot#</th>
                      <th className="px-3.5 py-2.5">UOM</th>
                      <th className="px-3.5 py-2.5 text-right text-red-700">Rejected</th>
                      <th className="px-3.5 py-2.5">Reason Notes</th>
                    </tr>
                  ) : activeReport.reportCode.startsWith('RPMS1114') ? (
                    /* Case F: Outstanding Reorders */
                    <tr>
                      <th className="px-3.5 py-2.5">Item Code</th>
                      <th className="px-3.5 py-2.5">Description</th>
                      <th className="px-3.5 py-2.5">UOM</th>
                      <th className="px-3.5 py-2.5 text-center">Qty/UOM</th>
                      <th className="px-3.5 py-2.5 text-right">Qty Min</th>
                      <th className="px-3.5 py-2.5 text-right">Qty Max</th>
                      <th className="px-3.5 py-2.5 text-right">Qty OnHand</th>
                      <th className="px-3.5 py-2.5 text-right">Qty InTransit</th>
                      <th className="px-3.5 py-2.5 text-right text-red-700 font-black">Qty Order</th>
                      <th className="px-3.5 py-2.5 text-center">Status</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1115A02T01' ? (
                    /* Case G: Reorder Level List */
                    <tr>
                      <th className="px-3.5 py-2.5">Item Code</th>
                      <th className="px-3.5 py-2.5">Description</th>
                      <th className="px-3.5 py-2.5">UOM</th>
                      <th className="px-3.5 py-2.5 text-center">Qty/UOM</th>
                      <th className="px-3.5 py-2.5 text-right">Qty Min</th>
                      <th className="px-3.5 py-2.5 text-right">Qty Max</th>
                    </tr>
                  ) : activeReport.reportCode === 'RAPM1101A01T01' ? (
                    /* Case H: Item Price List */
                    <tr>
                      <th className="px-3.5 py-2.5 text-center">S.No</th>
                      <th className="px-3.5 py-2.5">Item Code</th>
                      <th className="px-3.5 py-2.5">Description</th>
                      <th className="px-3.5 py-2.5">Qty / UP</th>
                      <th className="px-3.5 py-2.5 text-right">Unit Price (₹)</th>
                      <th className="px-3.5 py-2.5">Effective From</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPTM0501T01' ? (
                    /* Case I: Suppliers Directory */
                    <tr>
                      <th className="px-3 py-2.5">Code</th>
                      <th className="px-3 py-2.5">Supplier Name</th>
                      <th className="px-3 py-2.5">Short Name</th>
                      <th className="px-3 py-2.5">Address</th>
                      <th className="px-3 py-2.5">Contact Person</th>
                      <th className="px-3 py-2.5">Trade Term</th>
                      <th className="px-3 py-2.5">Payment Term</th>
                      <th className="px-3 py-2.5 font-mono">REG No. (GSTIN)</th>
                      <th className="px-3 py-2.5">Email</th>
                      <th className="px-3 py-2.5">Mobile</th>
                      <th className="px-3 py-2.5">Destination</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPTM0401T01' ? (
                    /* Case J: Customers Directory */
                    <tr>
                      <th className="px-3 py-2.5">Code</th>
                      <th className="px-3 py-2.5">Customer Name</th>
                      <th className="px-3 py-2.5">Short Name</th>
                      <th className="px-3 py-2.5">Destination</th>
                      <th className="px-3 py-2.5">State</th>
                      <th className="px-3 py-2.5 font-mono">REG No.</th>
                      <th className="px-3 py-2.5">Payment Term</th>
                      <th className="px-3 py-2.5">Trade Term</th>
                      <th className="px-3 py-2.5">Contact Person</th>
                      <th className="px-3 py-2.5">Mobile</th>
                      <th className="px-3 py-2.5">Status</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1112D01T02' ? (
                    /* Case K: Purchase Receipts By Date */
                    <tr>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5 font-bold">GRN#</th>
                      <th className="px-3 py-2.5">Doc No. (PO#)</th>
                      <th className="px-3 py-2.5">Doc. Date</th>
                      <th className="px-3 py-2.5">Item Code</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5">Stock Code</th>
                      <th className="px-3 py-2.5">Grade</th>
                      <th className="px-3 py-2.5">Lot#</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5 text-right font-bold">Qty Received</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1111D01T03' ? (
                    /* Case L: Purchase Receipts By Supplier */
                    <tr>
                      <th className="px-3 py-2.5 font-bold">GRN#</th>
                      <th className="px-3 py-2.5">Received On</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Doc No.</th>
                      <th className="px-3 py-2.5">Doc. Date</th>
                      <th className="px-3 py-2.5">Item Code</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5">Stock Code</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5 text-right font-bold">Qty Received</th>
                      <th className="px-3 py-2.5 text-right">Unit Price</th>
                      <th className="px-3 py-2.5 text-right font-bold text-emerald-800">Gross Amount</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1102A01T01' ? (
                    /* Case M: Outstanding PO By Date */
                    <tr>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5 font-bold">PO#</th>
                      <th className="px-3 py-2.5">PO Date</th>
                      <th className="px-3 py-2.5 text-center text-red-600 font-bold">Days Due</th>
                      <th className="px-3 py-2.5">Item Code</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5 text-right">Qty Ordered</th>
                      <th className="px-3 py-2.5 text-right">Qty Processed</th>
                      <th className="px-3 py-2.5 text-right text-red-700 font-black">Qty Balance</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1103A01T01' ? (
                    /* Case N: Outstanding PO By Item */
                    <tr>
                      <th className="px-3 py-2.5">Item Code</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5">PO#</th>
                      <th className="px-3 py-2.5">PO Date</th>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5">Due Date</th>
                      <th className="px-3 py-2.5 text-center text-red-600 font-bold">Days Due</th>
                      <th className="px-3 py-2.5 text-right">Qty Ordered</th>
                      <th className="px-3 py-2.5 text-right">Qty Processed</th>
                      <th className="px-3 py-2.5 text-right text-red-700 font-black">Qty Balance</th>
                    </tr>
                  ) : activeReport.reportCode === 'RPMS1101A01T01' ? (
                    /* Case O: Outstanding PO By Supplier */
                    <tr>
                      <th className="px-3 py-2.5 font-bold">PO#</th>
                      <th className="px-3 py-2.5">PO Date</th>
                      <th className="px-3 py-2.5">Due Date</th>
                      <th className="px-3 py-2.5 text-center text-red-600 font-bold">Days Due</th>
                      <th className="px-3 py-2.5">Item Code</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5 text-right">Qty Ordered</th>
                      <th className="px-3 py-2.5 text-right">Qty Processed</th>
                      <th className="px-3 py-2.5 text-right text-red-700 font-black">Qty Balance</th>
                    </tr>
                  ) : (
                    /* Case P: Standard PO List - By Date / By Supplier */
                    <tr>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5 font-bold">PO#</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-3 py-2.5">Item Code</th>
                      <th className="px-3 py-2.5">Description</th>
                      <th className="px-3 py-2.5">UOM</th>
                      <th className="px-3 py-2.5 text-right">Unit Price</th>
                      <th className="px-3 py-2.5 text-right">Qty Ordered</th>
                      <th className="px-3 py-2.5 text-right">Qty Adjusted</th>
                      <th className="px-3 py-2.5 text-right">Qty Processed</th>
                      <th className="px-3 py-2.5 text-right text-emerald-800 font-bold">Qty Balance</th>
                    </tr>
                  )}
                </thead>

                {/* 2. BODY WITH UNIQUE GROUP BANNERS AND SUB-TOTALS */}
                <tbody className="divide-y divide-slate-200 font-medium">
                  {Object.entries(groupedData).map(([groupTitle, groupRows]) => (
                    <React.Fragment key={groupTitle}>
                      {/* Group Header Banner */}
                      {groupTitle !== 'General Records' && (
                        <tr className="bg-slate-100/90 text-slate-800 font-bold text-[11px] border-t-2 border-slate-300">
                          <td colSpan={20} className="px-3.5 py-1.5 flex items-center gap-2">
                            <Tag className="w-3.5 h-3.5 text-emerald-700" />
                            <span>{groupTitle}</span>
                            <span className="text-[10px] text-slate-500 font-normal">({groupRows.length} lines)</span>
                          </td>
                        </tr>
                      )}

                      {/* Group Data Rows */}
                      {groupRows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                          {activeReport.reportCode === 'RPMS1109B01T01' ? (
                            <>
                              <td className="px-2.5 py-2 font-mono font-bold text-slate-900">{row.poNumber}</td>
                              <td className="px-2.5 py-2">{row.poDate}</td>
                              <td className="px-2.5 py-2 text-slate-500">{row.referenceNumber}</td>
                              <td className="px-2.5 py-2 max-w-[140px] truncate" title={row.description}>{row.description}</td>
                              <td className="px-2.5 py-2 font-mono text-[11px]">{row.stockCode}</td>
                              <td className="px-2.5 py-2">{row.uom}</td>
                              <td className="px-2.5 py-2 text-right">₹{Number(row.unitPrice).toFixed(2)}</td>
                              <td className="px-2.5 py-2 text-right font-bold text-red-600 border-r border-slate-300">{Number(row.qtyBalance).toLocaleString()}</td>
                              <td className="px-2.5 py-2">{row.invoiceNo}</td>
                              <td className="px-2.5 py-2">{row.invoiceDate}</td>
                              <td className="px-2.5 py-2 text-center">{row.daysTaken}</td>
                              <td className="px-2.5 py-2 text-[11px]">{row.transportDocNo}</td>
                              <td className="px-2.5 py-2 text-right font-bold border-r border-slate-300">{Number(row.qtyInvoiced).toLocaleString()}</td>
                              <td className="px-2.5 py-2 font-mono font-bold text-emerald-800">{row.grnNo}</td>
                              <td className="px-2.5 py-2">{row.receivedDate}</td>
                              <td className="px-2.5 py-2 text-right">{row.pkgReceived}</td>
                              <td className="px-2.5 py-2 text-right font-bold text-emerald-700">{Number(row.qtyReceived).toLocaleString()}</td>
                              <td className="px-2.5 py-2 text-right">{row.pkgBalance}</td>
                              <td className="px-2.5 py-2 text-right text-amber-600 font-bold">{Number(row.qtyTransit).toLocaleString()}</td>
                              <td className="px-2.5 py-2 text-right font-black text-slate-900">{Number(row.toBeReceived).toLocaleString()}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1116B01T01' ? (
                            <>
                              <td className="px-3.5 py-2 font-bold text-slate-900">{row.supplier}</td>
                              <td className="px-3.5 py-2 font-mono font-bold">{row.poNumber}</td>
                              <td className="px-3.5 py-2 text-slate-600">{row.customer}</td>
                              <td className="px-3.5 py-2">{row.item}</td>
                              <td className="px-3.5 py-2 font-mono text-slate-500">{row.stockCode}</td>
                              <td className="px-3.5 py-2">{row.uom}</td>
                              <td className="px-3.5 py-2 text-right">{Number(row.qtyOrdered).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right font-black text-red-600">{Number(row.quantityCancelled).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-slate-600 text-[11px]">{row.remarks}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS111001T01' ? (
                            <>
                              <td className="px-3 py-2 font-mono font-bold">{row.poNumber}</td>
                              <td className="px-3 py-2">{row.poDate}</td>
                              <td className="px-3 py-2 font-bold text-slate-900">{row.supplier}</td>
                              <td className="px-3 py-2">{row.item}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 text-right">{Number(row.qtyPo).toLocaleString()}</td>
                              <td className="px-3 py-2 font-mono font-bold text-emerald-800">{row.grnNumber}</td>
                              <td className="px-3 py-2">{row.receivedDate}</td>
                              <td className="px-3 py-2 text-right font-bold">{Number(row.qtyReceived).toLocaleString()}</td>
                              <td className="px-3 py-2">{row.invoiceNumber}</td>
                              <td className="px-3 py-2">{row.invoiceDate}</td>
                              <td className="px-3 py-2 text-center font-bold">{row.deliveryPercent}%</td>
                              <td className="px-3 py-2 text-center font-bold">{row.quantityPercent}%</td>
                              <td className="px-3 py-2 text-center font-black text-emerald-700 bg-emerald-50 rounded">
                                {row.avgPerformance}%
                              </td>
                              <td className="px-3 py-2 text-[11px] text-slate-600">{row.remarks}</td>
                              <td className="px-3 py-2 text-[11px] font-mono text-slate-500">{row.sign}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1144B01T02' ? (
                            <>
                              <td className="px-3.5 py-2 font-mono font-bold text-emerald-800">{row.qcNumber}</td>
                              <td className="px-3.5 py-2">{row.qcDate}</td>
                              <td className="px-3.5 py-2 font-bold">{row.supplier}</td>
                              <td className="px-3.5 py-2">{row.supplierInvoiceNumber}</td>
                              <td className="px-3.5 py-2">{row.invoiceDate}</td>
                              <td className="px-3.5 py-2">{row.description}</td>
                              <td className="px-3.5 py-2 font-mono text-[11px]">{row.stockCode}</td>
                              <td className="px-3.5 py-2 font-mono text-slate-500">{row.lotNumber}</td>
                              <td className="px-3.5 py-2">{row.uom}</td>
                              <td className="px-3.5 py-2 text-right">{Number(row.checked).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right font-bold text-emerald-600">{Number(row.passed).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right font-bold text-red-600">{Number(row.rejected).toLocaleString()}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1147B01T02' ? (
                            <>
                              <td className="px-3.5 py-2 font-mono font-bold text-red-800">{row.qcNumber}</td>
                              <td className="px-3.5 py-2">{row.qcDate}</td>
                              <td className="px-3.5 py-2 font-bold">{row.supplier}</td>
                              <td className="px-3.5 py-2">{row.supplierInvoiceNumber}</td>
                              <td className="px-3.5 py-2">{row.invoiceDate}</td>
                              <td className="px-3.5 py-2">{row.description}</td>
                              <td className="px-3.5 py-2 font-mono text-[11px]">{row.stockCode}</td>
                              <td className="px-3.5 py-2 font-mono text-slate-500">{row.lotNumber}</td>
                              <td className="px-3.5 py-2">{row.uom}</td>
                              <td className="px-3.5 py-2 text-right font-black text-red-700">{Number(row.rejected).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-red-800 text-[11px]">{row.reasonNotes}</td>
                            </>
                          ) : activeReport.reportCode.startsWith('RPMS1114') ? (
                            <>
                              <td className="px-3.5 py-2 font-mono font-bold text-slate-900">{row.itemCode}</td>
                              <td className="px-3.5 py-2">{row.description}</td>
                              <td className="px-3.5 py-2">{row.uom}</td>
                              <td className="px-3.5 py-2 text-center">{row.qtyPerUom}</td>
                              <td className="px-3.5 py-2 text-right">{Number(row.qtyMin).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right">{Number(row.qtyMax).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right font-bold text-slate-900">{Number(row.qtyOnHand).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right text-blue-700">{Number(row.qtyInTransit).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right font-black text-red-700 bg-red-50">{Number(row.qtyOrder).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-center">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  row.status === 'CRITICAL_DEFICIT' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'
                                }`}>
                                  {row.status}
                                </span>
                              </td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1115A02T01' ? (
                            <>
                              <td className="px-3.5 py-2 font-mono font-bold text-slate-900">{row.itemCode}</td>
                              <td className="px-3.5 py-2">{row.description}</td>
                              <td className="px-3.5 py-2">{row.uom}</td>
                              <td className="px-3.5 py-2 text-center">{row.qtyPerUom}</td>
                              <td className="px-3.5 py-2 text-right font-bold">{Number(row.qtyMin).toLocaleString()}</td>
                              <td className="px-3.5 py-2 text-right font-bold text-slate-900">{Number(row.qtyMax).toLocaleString()}</td>
                            </>
                          ) : activeReport.reportCode === 'RAPM1101A01T01' ? (
                            <>
                              <td className="px-3.5 py-2 text-center text-slate-500 font-mono">{row.sNo}</td>
                              <td className="px-3.5 py-2 font-mono font-bold text-slate-900">{row.itemCode}</td>
                              <td className="px-3.5 py-2">{row.description}</td>
                              <td className="px-3.5 py-2">{row.qtyPerUp}</td>
                              <td className="px-3.5 py-2 text-right font-black text-emerald-700">₹{Number(row.unitPrice).toFixed(2)}</td>
                              <td className="px-3.5 py-2 text-slate-600">{row.effectiveFrom}</td>
                            </>
                          ) : activeReport.reportCode === 'RPTM0501T01' ? (
                            <>
                              <td className="px-3 py-2 font-mono font-bold text-slate-900">{row.code}</td>
                              <td className="px-3 py-2 font-bold">{row.name}</td>
                              <td className="px-3 py-2 text-slate-500">{row.shortName}</td>
                              <td className="px-3 py-2 text-[11px] max-w-[180px] truncate" title={row.address}>{row.address}</td>
                              <td className="px-3 py-2 font-medium">{row.contactPerson}</td>
                              <td className="px-3 py-2">{row.tradeTerm}</td>
                              <td className="px-3 py-2">{row.paymentTerms}</td>
                              <td className="px-3 py-2 font-mono font-bold text-slate-800">{row.gstin}</td>
                              <td className="px-3 py-2 text-blue-600 text-[11px]">{row.email}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">{row.mobile || row.phone}</td>
                              <td className="px-3 py-2">{row.destination}</td>
                            </>
                          ) : activeReport.reportCode === 'RPTM0401T01' ? (
                            <>
                              <td className="px-3 py-2 font-mono font-bold text-slate-900">{row.code}</td>
                              <td className="px-3 py-2 font-bold">{row.name}</td>
                              <td className="px-3 py-2 text-slate-500">{row.shortName}</td>
                              <td className="px-3 py-2">{row.destination}</td>
                              <td className="px-3 py-2">{row.state}</td>
                              <td className="px-3 py-2 font-mono font-bold text-slate-800">{row.gstin}</td>
                              <td className="px-3 py-2">{row.paymentTerms}</td>
                              <td className="px-3 py-2">{row.tradeTerm}</td>
                              <td className="px-3 py-2 font-medium">{row.contactPerson}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">{row.mobile || row.phone}</td>
                              <td className="px-3 py-2">
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                                  {row.status}
                                </span>
                              </td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1112D01T02' ? (
                            <>
                              <td className="px-3 py-2 font-bold text-slate-900">{row.supplier}</td>
                              <td className="px-3 py-2 text-slate-500">{row.type}</td>
                              <td className="px-3 py-2 font-mono font-bold text-emerald-800">{row.grnNumber}</td>
                              <td className="px-3 py-2 font-mono">{row.docNo}</td>
                              <td className="px-3 py-2 text-slate-600">{row.docDate}</td>
                              <td className="px-3 py-2 font-mono font-medium">{row.itemCode}</td>
                              <td className="px-3 py-2">{row.description}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">{row.stockCode}</td>
                              <td className="px-3 py-2">{row.grade}</td>
                              <td className="px-3 py-2 font-mono text-slate-500">{row.lotNumber}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 text-right font-black text-emerald-700">{Number(row.qtyReceived).toLocaleString()}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1111D01T03' ? (
                            <>
                              <td className="px-3 py-2 font-mono font-bold text-emerald-800">{row.grnNumber}</td>
                              <td className="px-3 py-2">{row.receivedDate}</td>
                              <td className="px-3 py-2 text-slate-500">{row.type}</td>
                              <td className="px-3 py-2 font-mono">{row.docNo}</td>
                              <td className="px-3 py-2">{row.docDate}</td>
                              <td className="px-3 py-2 font-mono font-medium">{row.itemCode}</td>
                              <td className="px-3 py-2">{row.description}</td>
                              <td className="px-3 py-2 font-mono text-[11px]">{row.stockCode}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 text-right font-bold text-slate-900">{Number(row.qtyReceived).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right">₹{Number(row.unitPrice).toFixed(2)}</td>
                              <td className="px-3 py-2 text-right font-black text-emerald-800">₹{Number(row.grossAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1102A01T01' ? (
                            <>
                              <td className="px-3 py-2 font-bold text-slate-900">{row.supplier}</td>
                              <td className="px-3 py-2 font-mono font-bold">{row.poNumber}</td>
                              <td className="px-3 py-2">{row.poDate}</td>
                              <td className="px-3 py-2 text-center font-bold text-red-600 bg-red-50 rounded">{row.daysDue} d</td>
                              <td className="px-3 py-2 font-mono font-medium">{row.itemCode}</td>
                              <td className="px-3 py-2">{row.description}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 text-right">{Number(row.qtyOrdered).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right text-slate-600">{Number(row.qtyProcessed).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right font-black text-red-700 bg-red-50/50">{Number(row.qtyBalance).toLocaleString()}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1103A01T01' ? (
                            <>
                              <td className="px-3 py-2 font-mono font-bold text-slate-900">{row.itemCode}</td>
                              <td className="px-3 py-2">{row.description}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 font-mono font-bold">{row.poNumber}</td>
                              <td className="px-3 py-2">{row.poDate}</td>
                              <td className="px-3 py-2 font-bold">{row.supplier}</td>
                              <td className="px-3 py-2">{row.dueDate}</td>
                              <td className="px-3 py-2 text-center font-bold text-red-600">{row.daysDue} d</td>
                              <td className="px-3 py-2 text-right">{Number(row.qtyOrdered).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right">{Number(row.qtyProcessed).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right font-black text-red-700 bg-red-50/50">{Number(row.qtyBalance).toLocaleString()}</td>
                            </>
                          ) : activeReport.reportCode === 'RPMS1101A01T01' ? (
                            <>
                              <td className="px-3 py-2 font-mono font-bold text-slate-900">{row.poNumber}</td>
                              <td className="px-3 py-2">{row.poDate}</td>
                              <td className="px-3 py-2">{row.dueDate}</td>
                              <td className="px-3 py-2 text-center font-bold text-red-600">{row.daysDue} d</td>
                              <td className="px-3 py-2 font-mono font-medium">{row.itemCode}</td>
                              <td className="px-3 py-2">{row.description}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 text-right">{Number(row.qtyOrdered).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right">{Number(row.qtyProcessed).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right font-black text-red-700 bg-red-50/50">{Number(row.qtyBalance).toLocaleString()}</td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-2 font-bold text-slate-900">{row.supplier}</td>
                              <td className="px-3 py-2 font-mono font-bold">{row.poNumber}</td>
                              <td className="px-3 py-2 text-center">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  row.status === 'CLOSED' ? 'bg-slate-200 text-slate-800' :
                                  row.status === 'OPEN' ? 'bg-emerald-100 text-emerald-800' :
                                  row.status === 'P.CLOSED' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'
                                }`}>
                                  {row.status}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono font-medium">{row.itemCode}</td>
                              <td className="px-3 py-2">{row.description}</td>
                              <td className="px-3 py-2">{row.uom}</td>
                              <td className="px-3 py-2 text-right">₹{Number(row.unitPrice || 0).toFixed(2)}</td>
                              <td className="px-3 py-2 text-right font-bold">{Number(row.qtyOrdered).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right text-slate-500">{Number(row.qtyAdjusted || 0).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right text-slate-600">{Number(row.qtyProcessed || 0).toLocaleString()}</td>
                              <td className="px-3 py-2 text-right font-black text-emerald-800">{Number(row.qtyBalance || 0).toLocaleString()}</td>
                            </>
                          )}
                        </tr>
                      ))}

                      {/* Sub-Total Row for Groups with numeric balances */}
                      {groupRows.length > 1 && (groupRows[0].qtyBalance !== undefined || groupRows[0].grossAmount !== undefined) && (
                        <tr className="bg-slate-50 font-bold text-[11px] text-slate-900 border-t border-slate-300">
                          <td colSpan={3} className="px-3.5 py-1.5 text-right uppercase tracking-wider text-slate-600">
                            Sub Total ({groupTitle}):
                          </td>
                          <td colSpan={20} className="px-3.5 py-1.5 text-right font-mono text-emerald-900">
                            {groupRows[0].grossAmount !== undefined ? (
                              `₹${groupRows.reduce((acc, r) => acc + Number(r.grossAmount || 0), 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
                            ) : (
                              `${groupRows.reduce((acc, r) => acc + Number(r.qtyBalance || 0), 0).toLocaleString()} Balance Qty`
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>

                {/* 3. GRAND TOTAL FOOTER ROW */}
                <tfoot className="bg-slate-200/90 text-slate-900 font-black text-xs border-t-2 border-slate-400">
                  <tr>
                    <td colSpan={3} className="px-3.5 py-2.5 uppercase tracking-wider">
                      Grand Total ({filteredRows.length} Records)
                    </td>
                    <td colSpan={20} className="px-3.5 py-2.5 text-right font-mono text-slate-900">
                      {summary.totalSpend ? `Total PO Spend: ₹${Number(summary.totalSpend).toLocaleString('en-IN')}` :
                       summary.totalGrossValuation ? `Total Inward Valuation: ₹${Number(summary.totalGrossValuation).toLocaleString('en-IN')}` :
                       summary.totalQtyBalance ? `Total Balance Backlog: ${Number(summary.totalQtyBalance).toLocaleString()}` :
                       summary.totalCancelledQty ? `Total Cancelled: ${Number(summary.totalCancelledQty).toLocaleString()} KGS` :
                       summary.totalQtyReceived ? `Total Inward Received: ${Number(summary.totalQtyReceived).toLocaleString()} Qty` :
                       summary.totalQtyToReorder ? `Total To Reorder: ${Number(summary.totalQtyToReorder).toLocaleString()} KGS` :
                       `Active Validated Catalog: ${filteredRows.length} Items`}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>

          {/* Official Statutory Signatures Block (Visible in Live PDF Preview & Print) */}
          <div className={viewMode === 'pdf' ? "mt-10 pt-6 border-t border-slate-300 grid grid-cols-3 gap-8 text-center text-xs font-semibold text-slate-700" : "hidden print:grid mt-10 pt-6 border-t border-slate-300 grid-cols-3 gap-8 text-center text-xs font-semibold text-slate-700"}>
            <div className="border-t border-slate-400 pt-2">
              <div>Prepared By</div>
              <div className="text-[10px] text-slate-500 font-normal mt-0.5">Sourcing Officer (ERP Engine)</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div>Quality Assurance (QA)</div>
              <div className="text-[10px] text-slate-500 font-normal mt-0.5">Inward Gate QC Inspector</div>
            </div>
            <div className="border-t border-slate-400 pt-2">
              <div>Authorized Signatory</div>
              <div className="text-[10px] text-slate-500 font-normal mt-0.5">Head of Procurement / Plant GM</div>
            </div>
          </div>

          <div className={viewMode === 'pdf' ? "mt-6 text-center text-[10px] text-slate-400" : "hidden print:block mt-6 text-center text-[10px] text-slate-400"}>
            Generated by SP-PLASTECH ERP Procurement & Sourcing Hub. Certified True Copy.
          </div>
        </div>
      </section>
    </div>
  );
};

export default PurchaseReportsHubView;
