import { SupplierMaster } from '../../types/procurement';
import { memoryStorage } from '../../shared/memoryStore';
import { api } from '@/src/shared/api/http';
import { adminEventBus } from '@/src/services/adminEventBus';

const STORAGE_KEY = 'reboot_erp_procurement_suppliers_catalog';

const DUMMY_SUPPLIER_IDS = new Set([
  'SUP-001', 'SUP-002', 'SUP-003', 'SUP-004', 'SUP-005',
  'SUP-006', 'SUP-007', 'SUP-008', 'SUP-009', 'SUP-010',
]);

/**
 * Map a raw API row (snake_case wire contract) to the camelCase `SupplierMaster`
 * shape the UI reads. Without this, `banking_tax` never becomes `bankingTax` and
 * `SupplierDetailView` crashes on `supplier.bankingTax.taxId`.
 */
export function normalizeSupplier(row: any): SupplierMaster {
  const bankingTax = row?.bankingTax ?? row?.banking_tax ?? {};
  return {
    ...row,
    createdDate: row?.createdDate ?? row?.created_at ?? '',
    paymentTerms: row?.paymentTerms ?? row?.payment_terms ?? '',
    deliveryTerms: row?.deliveryTerms ?? row?.delivery_terms ?? '',
    leadTimeDays: row?.leadTimeDays ?? row?.lead_time_days ?? 0,
    minimumOrderValue: row?.minimumOrderValue ?? row?.minimum_order_value ?? 0,
    openPOsCount: row?.openPOsCount ?? row?.open_pos_count ?? 0,
    openPOValue: row?.openPOValue ?? row?.open_po_value ?? 0,
    outstandingBalance: row?.outstandingBalance ?? row?.outstanding_balance ?? 0,
    riskLevel: row?.riskLevel ?? row?.risk_level ?? 'Low',
    bankingTax: {
      bankName: bankingTax.bankName ?? bankingTax.bank_name ?? '',
      accountNumber: bankingTax.accountNumber ?? bankingTax.account_number ?? '',
      ifscOrSwift: bankingTax.ifscOrSwift ?? bankingTax.ifsc_or_swift ?? '',
      branch: bankingTax.branch ?? '',
      paymentMethod: bankingTax.paymentMethod ?? bankingTax.payment_method ?? 'NEFT/RTGS',
      taxId: bankingTax.taxId ?? bankingTax.tax_id ?? '',
      panNumber: bankingTax.panNumber ?? bankingTax.pan_number ?? '',
      msmeRegistered: bankingTax.msmeRegistered ?? bankingTax.msme_registered ?? false,
      msmeNumber: bankingTax.msmeNumber ?? bankingTax.msme_number,
      withholdingTaxPct: bankingTax.withholdingTaxPct ?? bankingTax.withholding_tax_pct ?? 0,
      eInvoicingEnabled: bankingTax.eInvoicingEnabled ?? bankingTax.e_invoicing_enabled ?? false,
    },
    contacts: Array.isArray(row?.contacts) ? row.contacts : [],
    addresses: Array.isArray(row?.addresses) ? row.addresses : [],
    itemsSupplied: Array.isArray(row?.itemsSupplied) ? row.itemsSupplied : [],
    priceLists: Array.isArray(row?.priceLists) ? row.priceLists : [],
    documents: Array.isArray(row?.documents) ? row.documents : [],
    activityHistory: Array.isArray(row?.activityHistory) ? row.activityHistory : [],
  } as SupplierMaster;
}

export interface SupplierPage {
  data: SupplierMaster[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function loadLocalSuppliers(): SupplierMaster[] {
  try {
    const raw = memoryStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((s: SupplierMaster) => !DUMMY_SUPPLIER_IDS.has(s.id) && !DUMMY_SUPPLIER_IDS.has(s.code));
      }
    }
  } catch {
    // Fail open
  }
  return [];
}

function saveLocalSuppliers(suppliers: SupplierMaster[]) {
  try {
    memoryStorage.setItem(STORAGE_KEY, JSON.stringify(suppliers));
  } catch {
    // Fail open
  }
}

class SupplierService {
  private cache: SupplierMaster[] = loadLocalSuppliers();

  public getSuppliersSync(): SupplierMaster[] {
    return this.cache;
  }

  public async getSuppliers(): Promise<SupplierMaster[]> {
    try {
      const res = await api.get<any>('/suppliers', {
        params: { limit: 100, sortBy: 'name', sortOrder: 'asc', includeTotal: true },
      });
      const rows = res?.data?.data || res?.data;
      if (Array.isArray(rows)) {
        this.cache = rows
          .map(normalizeSupplier)
          .filter((s: SupplierMaster) => !DUMMY_SUPPLIER_IDS.has(s.id));
        saveLocalSuppliers(this.cache);
        return this.cache;
      }
    } catch (e) {
      console.debug('[SupplierService.getSuppliers] REST note:', e);
    }
    return this.cache;
  }

  /**
   * Server-paginated supplier fetch. Pushes search/sort/paging to the backend
   * (`listPage` runs SELECT + COUNT in parallel) instead of pulling the whole
   * catalog and slicing in memory.
   */
  public async getSuppliersPage(params: {
    page?: number;
    limit?: number;
    search?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  } = {}): Promise<SupplierPage> {
    const page = params.page ?? 1;
    const limit = params.limit ?? 20;
    try {
      const res = await api.get<any>('/suppliers', {
        params: {
          page,
          limit,
          search: params.search || undefined,
          sortBy: params.sortBy ?? 'name',
          sortOrder: params.sortOrder ?? 'asc',
          includeTotal: true,
        },
      });
      const payload = res?.data?.data ?? res?.data;
      const rows = Array.isArray(payload) ? payload : payload?.data;
      const meta = res?.data?.meta ?? payload?.meta ?? {};
      if (Array.isArray(rows)) {
        const data = rows
          .map(normalizeSupplier)
          .filter((s: SupplierMaster) => !DUMMY_SUPPLIER_IDS.has(s.id));
        return {
          data,
          total: Number(meta.total ?? data.length),
          page: Number(meta.page ?? page),
          limit: Number(meta.limit ?? limit),
          totalPages: Number(meta.totalPages ?? Math.max(1, Math.ceil((meta.total ?? data.length) / limit))),
        };
      }
    } catch (e) {
      console.debug('[SupplierService.getSuppliersPage] REST note:', e);
    }
    return { data: this.cache, total: this.cache.length, page, limit, totalPages: 1 };
  }

  public async saveSupplier(supplier: SupplierMaster): Promise<SupplierMaster> {
    const enrichedSupplier: SupplierMaster = {
      ...supplier,
      id: supplier.id || `SUP-${supplier.code}`,
      status: supplier.status || 'active',
      createdDate: supplier.createdDate || new Date().toISOString().split('T')[0],
    };

    if (enrichedSupplier.id) {
      try {
        const res = await api.patch<any>(`/suppliers/${encodeURIComponent(enrichedSupplier.id)}`, enrichedSupplier);
        const row = res?.data?.data || res?.data;
        if (row && typeof row === 'object') return row;
      } catch {
        try {
          const res = await api.post<any>('/suppliers', enrichedSupplier);
          const row = res?.data?.data || res?.data;
          if (row && typeof row === 'object') return row;
        } catch {}
      }
    }

    const existingIdx = this.cache.findIndex((s) => s.id === enrichedSupplier.id || s.code === enrichedSupplier.code);
    if (existingIdx >= 0) {
      this.cache[existingIdx] = enrichedSupplier;
    } else {
      this.cache.unshift(enrichedSupplier);
    }

    saveLocalSuppliers(this.cache);

    adminEventBus.emit('NOTIFICATION_PUBLISHED', {
      title: 'Supplier Master Updated',
      message: `Supplier ${enrichedSupplier.code} (${enrichedSupplier.name}) saved in live catalog.`,
      level: 'INFO',
      timestamp: new Date().toISOString(),
    });

    return enrichedSupplier;
  }

  public async updateSupplier(supplier: SupplierMaster): Promise<SupplierMaster> {
    return this.saveSupplier(supplier);
  }

  public async syncLiveCatalog(): Promise<number> {
    const list = await this.getSuppliers();
    return list.length;
  }
}

export const supplierService = new SupplierService();
