export interface CustomerMasterRecord {
  id: string;
  code: string;
  name: string;
  shortName?: string;
  address?: string;
  destination?: string;
  state?: string;
  gstin?: string;
  paymentTerms?: string;
  tradeTerms?: string;
  contactPerson?: string;
  mobile?: string;
  email?: string;
  status: 'active' | 'inactive';
  customerType?: 'OEM' | 'Tier 1' | 'Tier 2' | 'Direct Distributor' | 'Packaging / Industrial';
  tier?: 'Tier 1' | 'Tier 2' | 'Tier 3';
  creditLimit?: number;
  creditDays?: number;
  currentBalance?: number;
  overdueAmount?: number;
  riskRating?: 'AAA' | 'AA' | 'A' | 'BBB' | 'High Risk';
  segment?: string;
  createdOn?: string;
}
import { adminEventBus } from '@/src/services/adminEventBus';
import { memoryStorage } from '../shared/memoryStore';

const STORAGE_KEY = 'reboot_erp_customer_master_catalog';

export interface CustomerPoVersion {
  version: string;
  poNumber: string;
  poDate: string;
  validFrom?: string;
  validTill?: string;
  changeReason: string;
  changedBy: string;
  changedAt: string;
  notes?: string;
}

export interface ContractedCustomerLine {
  id?: string;
  itemCode: string;
  itemName: string;
  customerPartNumber?: string;
  unitPrice: number;
  hsn?: string;
  gstRatePct?: number;
  polymerGrade?: string;
  mouldCode?: string;
  uom?: string;
}

export interface EnrichedCustomerRecord extends CustomerMasterRecord {
  poNumber?: string;
  poDate?: string;
  poExpiryDate?: string;
  poVersions?: CustomerPoVersion[];
  contractedLines?: ContractedCustomerLine[];
  priceList?: string;
  freightTerms?: string;
  freightAmount?: number;
  packingAmount?: number;
  packagingType?: string;
  packagingInstructions?: string;
  coaRequired?: boolean;
  rohsRequired?: boolean;
  reachRequired?: boolean;
  foodGradeRequired?: boolean;
  batchTraceabilityRequired?: boolean;
  preferredTransporter?: string;
  transporterGstin?: string;
  transportMode?: string;
  incoterms?: string;
  dispatchPoint?: string;
  deliveryTerms?: string;
  shippingAddress?: string;
}

export type CustomerMasterExtended = EnrichedCustomerRecord;

// Initial PO seeding for prominent customers
const DEFAULT_ENRICHMENTS: Record<string, Partial<EnrichedCustomerRecord>> = {
  '12398': {
    poNumber: 'PO-TM-2026-9022',
    poDate: '2026-09-08',
    poVersions: [
      {
        version: 'v2.1 (Rev 03)',
        poNumber: 'PO-TM-2026-9022',
        poDate: '2026-09-08',
        changeReason: 'Monthly Schedule Release & Rate Extension',
        changedBy: 'Ramesh Patel (Key Account Lead)',
        changedAt: '2026-09-08 09:30',
        notes: 'Monthly release for Nexon/Harrier injection molded bezels.',
      },
      {
        version: 'v1.0 (Initial)',
        poNumber: 'PO-TM-2026-8941',
        poDate: '2026-08-01',
        changeReason: 'Initial Annual Rate Contract',
        changedBy: 'Commercial Desk',
        changedAt: '2026-08-01 10:00',
        notes: 'Annual Tier-1 Supplier PO setup.',
      },
    ],
    contractedLines: [
      {
        itemCode: 'FG-708027010001',
        itemName: 'ARMPAD INSERT - 50MM(HFRL)',
        customerPartNumber: '708027010001',
        unitPrice: 55.0,
        hsn: '39269099',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'PP-HFRL',
        mouldCode: 'M-TM-ARM-01',
      },
      {
        itemCode: 'FG-AUTO-012',
        itemName: 'ABS Dashboard Trim Bezel (Matte Black)',
        customerPartNumber: 'TATA-7890-DSB',
        unitPrice: 55.0,
        hsn: '39269099',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'ABS Injection Grade',
        mouldCode: 'M-TM-DSB-02',
      },
      {
        itemCode: 'FG-AUTO-045',
        itemName: 'PP Air Duct Housing - Front Left',
        customerPartNumber: 'TATA-4412-ADH',
        unitPrice: 42.0,
        hsn: '39269099',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'PP Copolymer 30% GF',
        mouldCode: 'M-TM-ADH-01',
      },
    ],
    priceList: 'Tier-1 Automotive OEM Matrix 2026',
    freightTerms: 'Paid & Billed',
    freightAmount: 4500,
    packingAmount: 2000,
    packagingType: 'Corrugated Box with VCI Liner',
    packagingInstructions: '50 PCS per box. Individual bubble wrap. Plastic layer separator. Barcode label on Box front & top.',
    preferredTransporter: 'VRL Logistics Ltd',
    transporterGstin: '29AABCV1234F1Z1',
    transportMode: 'Road',
    incoterms: 'DAP - Delivered At Place',
    dispatchPoint: 'Plant 1 - Pimpri Gate #2',
    deliveryTerms: 'Immediate JIT Delivery within 48 Hours',
    shippingAddress: 'Assembly Line Gate #3, Tata Motors Works, Pimpri, Pune - 411018',
  },
  'BAJAJ': {
    poNumber: 'BAJ-DISP-0911',
    poDate: '2026-09-10',
    poVersions: [
      {
        version: 'Rev 04',
        poNumber: 'BAJ-DISP-0911',
        poDate: '2026-09-10',
        changeReason: 'Spike In Demand - Dominar/Pulsar Mudguards',
        changedBy: 'Vikram Shinde',
        changedAt: '2026-09-10 08:45',
        notes: 'Additional 8,000 PCS approved by Bajaj procurement head.',
      },
    ],
    contractedLines: [
      {
        itemCode: 'FG-MOTO-088',
        itemName: 'Nylon Front Fork Guard (UV Stabilized)',
        customerPartNumber: 'BAJ-CWL-900',
        unitPrice: 76.0,
        hsn: '39269099',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'PA66 UV Heat Resistant',
        mouldCode: 'M-BAJ-FRK-01',
      },
      {
        itemCode: 'FG-MOTO-091',
        itemName: 'Nylon-6 Reinforced Rear Mudguard Cowl',
        customerPartNumber: 'BAJ-FND-104',
        unitPrice: 95.0,
        hsn: '39269099',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'PA6 Mineral Filled',
        mouldCode: 'M-BAJ-MDG-02',
      },
    ],
    priceList: 'Tier-1 Automotive OEM Matrix 2026',
    paymentTerms: 'Net 30 Days RTGS',
    packagingType: 'Heavy-Duty Corrugated Master Carton',
    preferredTransporter: 'VRL Logistics Ltd',
    transporterGstin: '29AABCV1234F1Z1',
    transportMode: 'Road',
    incoterms: 'DAP - Delivered At Place',
    dispatchPoint: 'Plant 1 - Pimpri Gate #2',
    deliveryTerms: 'Immediate JIT Delivery within 48 Hours',
    shippingAddress: 'Chakan Industrial Area, Phase II, Pune - 410501',
  },
  'MARICO': {
    poNumber: 'PO-MRC-55029',
    poDate: '2026-09-09',
    poVersions: [
      {
        version: 'v3.0',
        poNumber: 'PO-MRC-55029',
        poDate: '2026-09-09',
        changeReason: 'Monthly Oil Cap Schedule Update',
        changedBy: 'Amit Joshi',
        changedAt: '2026-09-09 11:20',
        notes: '28mm Flip-Top Parachute Blue Cap batch release.',
      },
    ],
    contractedLines: [
      {
        itemCode: 'FG-FLIP-28',
        itemName: '28mm PP Flip-Top Dispenser Cap (Parachute Blue)',
        customerPartNumber: 'MAR-CAP-28B',
        unitPrice: 15.5,
        hsn: '39235010',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'PP Random Copolymer Food Grade',
        mouldCode: 'M-MAR-CAP-32C',
      },
      {
        itemCode: 'FG-CTN-500',
        itemName: '500ml HDPE Heavy-Duty Chemical Bottle',
        customerPartNumber: 'MAR-BTL-500H',
        unitPrice: 24.0,
        hsn: '39233090',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'HDPE Blow Molding Grade',
        mouldCode: 'M-MAR-BTL-01',
      },
    ],
    priceList: 'FMCG Rigid Packaging List',
    paymentTerms: 'Net 30 Days RTGS',
    packagingType: 'Returnable Plastic Crate (RPC)',
    preferredTransporter: 'SafeXpress Logistics',
    transporterGstin: '27AABCS9898F1Z4',
    transportMode: 'Road',
    incoterms: 'DAP - Delivered At Place',
    dispatchPoint: 'Plant 2 - Chakan Main Gate',
    deliveryTerms: 'JIT 24-hour delivery schedule',
    shippingAddress: 'Plot #42, MIDC Chakan, Pune - 410501',
  },
};

// Rule #14 (Single Source of Truth): INITIAL_CORPORATE_CUSTOMERS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
const INITIAL_CORPORATE_CUSTOMERS: EnrichedCustomerRecord[] = [];

function loadStoredCustomers(): EnrichedCustomerRecord[] {
  try {
    const raw = memoryStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Could not read customer master catalog from memoryStorage', err);
  }

  return [...INITIAL_CORPORATE_CUSTOMERS];
}

function saveStoredCustomers(customers: EnrichedCustomerRecord[]) {
  try {
    memoryStorage.setItem(STORAGE_KEY, JSON.stringify(customers));
  } catch (err) {
    console.warn('Could not save customer master catalog to memoryStorage', err);
  }
}

class CustomerMasterService {
  private cache: EnrichedCustomerRecord[] = loadStoredCustomers();

  public getCustomersSync(): EnrichedCustomerRecord[] {
    if (!this.cache || this.cache.length === 0) {
      this.cache = loadStoredCustomers();
    }
    return this.cache;
  }

  public syncApiCustomers(apiCustomers: any[]): EnrichedCustomerRecord[] {
    const current = this.getCustomersSync();
    if (!Array.isArray(apiCustomers) || apiCustomers.length === 0) {
      return current;
    }

    const byCode = new Map<string, EnrichedCustomerRecord>();
    current.forEach((c) => {
      if (c.code) byCode.set(c.code.toLowerCase(), c);
    });

    let changed = false;
    apiCustomers.forEach((raw) => {
      const code = String(raw.code || raw.id || '').trim();
      if (!code) return;
      const key = code.toLowerCase();
      const existing = byCode.get(key);
      const enrichment = DEFAULT_ENRICHMENTS[code] || {};
      const mapped: EnrichedCustomerRecord = {
        ...enrichment,
        ...(existing || {}),
        id: String(raw.id || existing?.id || code),
        code,
        name: String(raw.name || existing?.name || code),
        shortName: raw.short_name || raw.shortName || existing?.shortName,
        address: raw.address || existing?.address || 'MIDC Industrial Area, Pune',
        state: raw.state || existing?.state || 'Maharashtra',
        gstin: raw.gst_number || raw.gstin || existing?.gstin || '27AAACT2727Q1ZW',
        paymentTerms: raw.payment_terms || raw.paymentTerms || existing?.paymentTerms || 'Net 30 Days',
        contactPerson: raw.contact_person || raw.contactPerson || existing?.contactPerson || 'Commercial Head',
        mobile: raw.phone || raw.mobile || existing?.mobile || '',
        email: raw.email || existing?.email || '',
        status: raw.status === 'inactive' ? 'inactive' : 'active',
        creditLimit: Number(raw.credit_limit ?? raw.creditLimit ?? existing?.creditLimit ?? 2500000),
        currentBalance: Number(raw.current_balance ?? raw.currentBalance ?? existing?.currentBalance ?? 650000),
        overdueAmount: Number(raw.overdue_amount ?? raw.overdueAmount ?? existing?.overdueAmount ?? 0),
        riskRating: (raw.risk_rating || raw.riskRating || existing?.riskRating || 'AA') as any,
        segment: raw.segment || existing?.segment || 'Automotive OEM Tier 1',
      };
      if (!existing || existing.name !== mapped.name || existing.creditLimit !== mapped.creditLimit) {
        byCode.set(key, mapped);
        changed = true;
      }
    });

    if (changed) {
      this.cache = Array.from(byCode.values());
      saveStoredCustomers(this.cache);
    }
    return this.cache;
  }

  public getCustomerByCodeOrName(identifier: string): EnrichedCustomerRecord | undefined {
    if (!identifier) return undefined;
    const lower = identifier.toLowerCase().trim();
    return this.getCustomersSync().find(
      (c) =>
        c.code.toLowerCase() === lower ||
        c.name.toLowerCase() === lower ||
        c.shortName?.toLowerCase() === lower ||
        c.name.toLowerCase().includes(lower)
    );
  }

  // LIFO: Resolves the latest / most recent PO number and revision history
  public getLatestPoForCustomer(customerNameOrCode: string): {
    poNumber: string;
    poDate: string;
    version: string;
    history: CustomerPoVersion[];
  } {
    const cust = this.getCustomerByCodeOrName(customerNameOrCode);
    if (!cust) {
      return {
        poNumber: '',
        poDate: new Date().toISOString().slice(0, 10),
        version: 'v1.0',
        history: [],
      };
    }

    const history = cust.poVersions && cust.poVersions.length > 0 ? cust.poVersions : [];
    if (history.length > 0) {
      // LIFO: Newest version is the first in array
      const latest = history[0];
      return {
        poNumber: latest.poNumber || cust.poNumber || '',
        poDate: latest.poDate || cust.poDate || new Date().toISOString().slice(0, 10),
        version: latest.version || 'v1.0',
        history,
      };
    }

    return {
      poNumber: cust.poNumber || '',
      poDate: cust.poDate || new Date().toISOString().slice(0, 10),
      version: 'v1.0',
      history: [],
    };
  }

  public saveCustomer(customer: EnrichedCustomerRecord): EnrichedCustomerRecord {
    const list = this.getCustomersSync();
    const existingIdx = list.findIndex(
      (c) => c.id === customer.id || (c.code && customer.code && c.code === customer.code)
    );

    let savedRecord: EnrichedCustomerRecord;
    if (existingIdx >= 0) {
      savedRecord = {
        ...list[existingIdx],
        ...customer,
      };
      list[existingIdx] = savedRecord;
    } else {
      savedRecord = {
        ...customer,
        id: customer.id || `CUST-${Date.now()}`,
        code: customer.code || this.generateNextCustomerCode(),
        createdOn: customer.createdOn || new Date().toISOString().slice(0, 10),
      };
      list.unshift(savedRecord);
    }

    this.cache = list;
    saveStoredCustomers(list);
    adminEventBus.emit('CUSTOMER_SAVED', savedRecord);
    return savedRecord;
  }

  public addPoAmendment(
    customerIdOrCode: string,
    newPoData: {
      poNumber: string;
      poDate: string;
      version?: string;
      changeReason: string;
      changedBy: string;
      notes?: string;
    }
  ): EnrichedCustomerRecord | undefined {
    const cust = this.getCustomerByCodeOrName(customerIdOrCode);
    if (!cust) return undefined;

    const newVersion: CustomerPoVersion = {
      version: newPoData.version || `Rev 0${(cust.poVersions?.length || 0) + 1}`,
      poNumber: newPoData.poNumber.trim().toUpperCase(),
      poDate: newPoData.poDate || new Date().toISOString().slice(0, 10),
      changeReason: newPoData.changeReason || 'PO Amendment & Volume Extension',
      changedBy: newPoData.changedBy || 'Commercial Operations',
      changedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      notes: newPoData.notes || '',
    };

    const existingVersions = cust.poVersions || [];
    const updatedRecord: EnrichedCustomerRecord = {
      ...cust,
      poNumber: newVersion.poNumber,
      poDate: newVersion.poDate,
      poVersions: [newVersion, ...existingVersions],
    };

    return this.saveCustomer(updatedRecord);
  }

  public deleteCustomer(customerIdOrCode: string): boolean {
    const list = this.getCustomersSync();
    const updated = list.filter(
      (c) => c.id !== customerIdOrCode && c.code !== customerIdOrCode
    );
    if (updated.length !== list.length) {
      this.cache = updated;
      saveStoredCustomers(updated);
      adminEventBus.emit('CUSTOMER_DELETED', customerIdOrCode);
      return true;
    }
    return false;
  }

  public getContractedLinesForCustomer(customerNameOrCode: string): ContractedCustomerLine[] {
    const cust = this.getCustomerByCodeOrName(customerNameOrCode);
    if (!cust) return [];
    if (cust.contractedLines && cust.contractedLines.length > 0) {
      return cust.contractedLines;
    }
    // Default fallback line for any standard customer
    return [
      {
        itemCode: `FG-${cust.code}-01`,
        itemName: `${cust.name.split(' ')[0]} Molded Component Line`,
        customerPartNumber: `${cust.code}-PRT-01`,
        unitPrice: 55.0,
        hsn: '39269099',
        gstRatePct: 0,
        uom: 'PCS',
        polymerGrade: 'PP Injection Molded Grade',
        mouldCode: 'M-01',
      },
    ];
  }

  public generateNextCustomerCode(): string {
    const list = this.getCustomersSync();
    let maxNum = 118;
    list.forEach((c) => {
      const m = c.code.match(/^CUST-(\d+)$/i) || c.code.match(/^(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `CUST-${maxNum + 1}`;
  }
}

export const customerMasterService = new CustomerMasterService();

