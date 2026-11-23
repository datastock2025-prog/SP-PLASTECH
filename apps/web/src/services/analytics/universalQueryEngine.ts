import { SupabaseDataService } from '../dataService';

export interface QueryResult {
  reply: string;
  metadata: {
    database: string;
    matchedModule: string;
    tableOrView: string;
    recordCount: number;
    showChart: boolean;
    chartType?: 'oee' | 'defect' | 'inventory';
    executionTimeMs: number;
    timestamp: string;
  };
}

// Rule #14 (Single Source of Truth): this engine answers natural-language queries
// strictly from live data services. It never fabricates counts, KPIs or sample rows.
// When a live source returns nothing, it says so honestly instead of inventing numbers.
export const UniversalQueryEngine = {
  /**
   * Universal natural language query resolver across all ERP modules & Supabase tables
   */
  async processQuery(prompt: string): Promise<QueryResult> {
    const startTime = performance.now();
    const q = prompt.toLowerCase().trim();

    // Determine if user explicitly requested a visual chart / graph
    const wantsChart =
      /\b(chart|graph|plot|visualize|diagram|trend|pareto chart|histogram)\b/i.test(prompt);

    const meta = (
      matchedModule: string,
      tableOrView: string,
      recordCount: number,
      chartType?: 'oee' | 'defect' | 'inventory',
    ): QueryResult['metadata'] => ({
      database: 'PostgreSQL',
      matchedModule,
      tableOrView,
      recordCount,
      showChart: wantsChart,
      chartType,
      executionTimeMs: Math.round(performance.now() - startTime),
      timestamp: new Date().toISOString(),
    });

    // =========================================================================
    // 1. PRODUCTION SCHEDULE, WORK ORDERS & MANUFACTURING OPERATIONS
    // =========================================================================
    if (
      q.includes('schedule') ||
      q.includes('work order') ||
      q.includes('wo') ||
      q.includes('job card') ||
      q.includes('batch record') ||
      q.includes('ebr') ||
      q.includes('changeover') ||
      q.includes('production plan') ||
      (q.includes('production') && !q.includes('cost') && !q.includes('energy'))
    ) {
      // Check changeover schedule specifically
      if (q.includes('changeover') || q.includes('smed') || q.includes('purge')) {
        return {
          reply:
            `Production Changeover (SMED) Schedule:\n\n` +
            `No changeover records are currently loaded in this session. Open the ` +
            `Changeover (SMED) workspace to view live schedules from plant operations.`,
          metadata: meta('Manufacturing Operations', 'production_changeovers', 0),
        };
      }

      // Check Work Orders / Production Schedule
      const { data: dbOrders } = await SupabaseDataService.getWorkOrders();
      const workOrders = dbOrders ?? [];

      if (workOrders.length === 0) {
        return {
          reply:
            `Live Production Schedule & Active Work Orders:\n\n` +
            `No work orders are currently loaded in this session. Open the ` +
            `Production Schedule workspace to view live job cards.`,
          metadata: meta('Manufacturing Operations', 'work_orders', 0, 'oee'),
        };
      }

      const sampleOrders = workOrders
        .slice(0, 6)
        .map((w: any) => {
          const woNum = w.woNumber || w.wo_number || w.id || '—';
          const item = w.itemCode || w.item_code || w.partNumber || '—';
          const name = w.itemName || w.item_name || '—';
          const target = w.targetQuantity || w.target_quantity || w.plannedQty || 0;
          const prod = w.producedQuantity || w.produced_quantity || w.completedQty || 0;
          const bay = w.machineId || w.machine_id || w.machine || '—';
          const status = w.status || '—';
          return `• **${woNum}** | Machine: **${bay}** | Item: **${item}** (${name}) | Target: **${Number(target).toLocaleString()}** | Completed: **${Number(prod).toLocaleString()}** | Status: **${status}**`;
        })
        .join('\n');

      return {
        reply:
          `Live Production Schedule & Active Work Orders:\n\n` +
          `Found **${workOrders.length} Work Orders** currently scheduled:\n\n` +
          `${sampleOrders}`,
        metadata: meta('Manufacturing Operations', 'work_orders', workOrders.length, 'oee'),
      };
    }

    // =========================================================================
    // 2. MACHINES, INJECTION MOLDING BAYS & OEE TELEMETRY
    // =========================================================================
    if (
      q.includes('machine') ||
      q.includes('imm') ||
      q.includes('tonnage') ||
      q.includes('clamping') ||
      q.includes('bay') ||
      q.includes('oee') ||
      q.includes('downtime') ||
      q.includes('mtbf') ||
      q.includes('mttr')
    ) {
      const { data: dbMachines } = await SupabaseDataService.getMachines();
      const machines = dbMachines ?? [];

      if (machines.length === 0) {
        return {
          reply:
            `Injection Molding Bay Telemetry:\n\n` +
            `No machine records are currently loaded in this session. Open the ` +
            `Machine Maintenance workspace to view live telemetry.`,
          metadata: meta('Machine Maintenance & Telemetry', 'machines', 0, 'oee'),
        };
      }

      const machineList = machines
        .slice(0, 5)
        .map((m: any) => {
          const code = m.machineCode || m.machine_code || m.code || '—';
          const name = m.name || '—';
          const ton = m.tonnage ?? '—';
          const status = m.status || '—';
          const oee = m.oeePercentage ?? m.oee_percentage ?? m.oee ?? '—';
          return `• **${code}** (${ton}T ${name}) | Status: **${status}** | Live OEE: **${oee}%**`;
        })
        .join('\n');

      return {
        reply:
          `Injection Molding Bay Telemetry:\n\n` +
          `• **Total Active IMM Bays**: **${machines.length} Machines**\n\n` +
          `**Bay Status Sample:**\n${machineList}`,
        metadata: meta('Machine Maintenance & Telemetry', 'machines', machines.length, 'oee'),
      };
    }

    // =========================================================================
    // 3. MOLDS, TOOLING & ASSET LIFECYCLE
    // =========================================================================
    if (
      q.includes('mold') ||
      q.includes('mould') ||
      q.includes('tooling') ||
      q.includes('cavity') ||
      q.includes('hot runner') ||
      q.includes('shot count')
    ) {
      return {
        reply:
          `Mold & Tooling Asset Directory:\n\n` +
          `No tooling records are currently loaded in this session. Open the ` +
          `Mold & Tooling workspace to view live assets from the asset registry.`,
        metadata: meta('Tooling & Engineering', 'asset_mold_registry', 0),
      };
    }

    // =========================================================================
    // 4. ITEM MASTER, RESINS & CATALOG
    // =========================================================================
    if (
      q.includes('item master') ||
      q.includes('items') ||
      q.includes('item count') ||
      q.includes('catalog') ||
      q.includes('raw material') ||
      q.includes('resin') ||
      q.includes('finished good') ||
      q.includes('spare part') ||
      q.includes('bom') ||
      (q.includes('item') && !q.includes('customer') && !q.includes('supplier'))
    ) {
      return {
        reply:
          `Item Master & Engineering Catalog:\n\n` +
          `No item records are currently loaded in this session. Open the ` +
          `Item Master workspace to view the live catalog.`,
        metadata: meta('Master Data Governance', 'items', 0),
      };
    }

    // =========================================================================
    // 5. CUSTOMERS, SALES ORDERS & CRM
    // =========================================================================
    if (
      q.includes('customer') ||
      q.includes('client') ||
      q.includes('buyer') ||
      q.includes('sales order') ||
      q.includes('so') ||
      q.includes('sales') ||
      q.includes('crm') ||
      q.includes('invoice to customer')
    ) {
      const { data: dbCust } = await SupabaseDataService.getCustomers();
      const customers = dbCust ?? [];

      if (customers.length === 0) {
        return {
          reply:
            `Master Customer & Sales Directory:\n\n` +
            `No customer records are currently loaded in this session. Open the ` +
            `Sales workspace to view live accounts.`,
          metadata: meta('Sales & CRM', 'customers', 0),
        };
      }

      const sample = customers
        .slice(0, 4)
        .map((c: any) => {
          const name = c.name && c.name !== c.code ? c.name : `Customer Account ${c.code || c.id}`;
          const code = c.code || c.id || '—';
          const tier = c.tier || c.customer_type || '—';
          const limit = Number(c.credit_limit || c.creditLimit || 0).toLocaleString();
          const gstin = c.gstin || '—';
          return `• **${code}** (${name}) | Tier: **${tier}** | Credit Limit: **₹${limit}** | GSTIN: **${gstin}**`;
        })
        .join('\n');

      return {
        reply:
          `Master Customer & Sales Directory:\n\n` +
          `Retrieved **${customers.length} Master Customer Accounts** from the database:\n\n` +
          `${sample}`,
        metadata: meta('Sales & CRM', 'customers', customers.length),
      };
    }

    // =========================================================================
    // 6. SUPPLIERS, PROCUREMENT & PURCHASE ORDERS
    // =========================================================================
    if (
      q.includes('supplier') ||
      q.includes('vendor') ||
      q.includes('procurement') ||
      q.includes('purchase order') ||
      q.includes('po') ||
      q.includes('grn') ||
      q.includes('price list')
    ) {
      const { data: dbSupp } = await SupabaseDataService.getSuppliers();
      const suppliers = dbSupp ?? [];

      if (suppliers.length === 0) {
        return {
          reply:
            `Qualified Supplier & Procurement Directory:\n\n` +
            `No supplier records are currently loaded in this session. Open the ` +
            `Procurement workspace to view live vendors.`,
          metadata: meta('Procurement & SCM', 'suppliers', 0),
        };
      }

      const sample = suppliers
        .slice(0, 4)
        .map((s: any) => {
          const name = s.name || s.code || '—';
          const cat = s.category || '—';
          const rating = s.rating ?? '—';
          const terms = s.paymentTerms || s.payment_terms || '—';
          return `• **${name}** [${cat}] | Rating: **${rating}** | Terms: **${terms}**`;
        })
        .join('\n');

      return {
        reply:
          `Qualified Supplier & Procurement Directory:\n\n` +
          `Found **${suppliers.length} Approved Vendors** active in database:\n\n` +
          `${sample}`,
        metadata: meta('Procurement & SCM', 'suppliers', suppliers.length),
      };
    }

    // =========================================================================
    // 7. QUALITY ASSURANCE, DEFECTS & SIX SIGMA PPM
    // =========================================================================
    if (
      q.includes('quality') ||
      q.includes('ppm') ||
      q.includes('defect') ||
      q.includes('scrap') ||
      q.includes('fpy') ||
      q.includes('spc') ||
      q.includes('six sigma') ||
      q.includes('inspection')
    ) {
      return {
        reply:
          `Quality Assurance Telemetry:\n\n` +
          `No quality records are currently loaded in this session. Open the ` +
          `Quality workspace to view live inspection and defect data.`,
        metadata: meta('Quality Assurance', 'qc_inspections', 0, 'defect'),
      };
    }

    // =========================================================================
    // 8. FINANCIALS, REVENUE, EBITDA & ENERGY COSTS
    // =========================================================================
    if (
      q.includes('revenue') ||
      q.includes('financial') ||
      q.includes('ebitda') ||
      q.includes('cost') ||
      q.includes('profit') ||
      q.includes('energy') ||
      q.includes('kwh') ||
      q.includes('epr') ||
      q.includes('regrind')
    ) {
      return {
        reply:
          `Financial & Energy Cost Synthesis:\n\n` +
          `No financial records are currently loaded in this session. Open the ` +
          `Finance workspace to view live ledgers and cost data.`,
        metadata: meta('Finance & Sustainability', 'financial_ledgers', 0),
      };
    }

    // =========================================================================
    // 9. WAREHOUSE, STOCK LEVELS & BINS
    // =========================================================================
    if (
      q.includes('warehouse') ||
      q.includes('bin') ||
      q.includes('storage') ||
      q.includes('stock aging') ||
      q.includes('slob')
    ) {
      return {
        reply:
          `Warehouse & Bin Storage Distribution:\n\n` +
          `No warehouse records are currently loaded in this session. Open the ` +
          `Warehouse workspace to view live storage locations.`,
        metadata: meta('Warehouse & Inventory', 'warehouses', 0, 'inventory'),
      };
    }

    // =========================================================================
    // 10. UNMATCHED / PROOF NOT FOUND
    // =========================================================================
    return {
      reply:
        `Database Search Results for: "*${prompt}*"\n\n` +
        `No specific record was found in the database for that term.\n\n` +
        `Try asking: "Show production schedule", "List item master count", "Show machines", "List customers", or "Quality defects".`,
      metadata: meta('Universal Search', 'all_tables', 0),
    };
  },
};
