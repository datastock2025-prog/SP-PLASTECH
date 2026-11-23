// §1G Rule #15 — Database Schema & Validation SSOT (derive-don't-duplicate).
// Production Scheduling Control Tower tables (200-machine shop floor, 3 shifts,
// 3 converging departments: Production / Sales / RM Store).
//
// The pgTable is declared ONCE here; `apps/api/src/schema/zod.ts` derives its
// insert/update/select schemas from these tables. Neither app may re-declare
// these shapes. All tables carry `tenantId` and get RLS + grants (§1O.1).
// Quantities use numeric(18,4) / integer — never floats (§1R.3).
import {
  pgTable,
  text,
  boolean,
  timestamp,
  uuid,
  integer,
  numeric,
  jsonb,
  date,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { tenants } from './identity.js';

// ---------------------------------------------------------------------------
// Enums (as text + CHECK constraints in the migration — §1R.5 expand-only)
// ---------------------------------------------------------------------------
export const MACHINE_DAY_STATUSES = ['assumed', 'confirmed', 'down', 'maintenance', 'idle'] as const;
export const MACHINE_DAY_SOURCES = ['manual', 'auto_carry', 'auto_cutoff', 'qty_heartbeat'] as const;
export const SCHEDULE_ENTRY_STATUSES = [
  'draft',
  'published',
  'running',
  'blocked',
  'completed',
  'carried_forward',
] as const;
export const ORDER_PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
export const ISSUE_DEPTS = ['production', 'sales', 'rm_store'] as const;
export const ISSUE_CATEGORIES = [
  'machine_down',
  'material_short',
  'quality',
  'manpower',
  'power',
  'order_change',
  'other',
] as const;
export const ISSUE_SEVERITIES = ['stops_production', 'at_risk', 'fyi'] as const;
export const ISSUE_STATUSES = ['reported', 'acknowledged', 'in_progress', 'resolved', 'closed'] as const;
export const MATERIAL_TXN_TYPES = ['receipt', 'issue', 'adjustment', 'count'] as const;
export const ISSUE_IMPACT_TYPES = ['blocked', 'delayed', 'reduced'] as const;
// §3.1 — Operator QR Scan (Staging Queue) & Supervisor Batch Approval.
export const PRODUCTION_STAGING_STATUSES = ['pending', 'approved', 'rejected'] as const;
// §3.1 Phase C + §3.2 capacity ceilings. `exceeds_cycle_rate` is the soft-warning
// tier; the hard-block tier never reaches the queue (rejected at the API edge).
export const PRODUCTION_ANOMALY_FLAGS = [
  'over_production',
  'impossible_rate',
  'rapid_repeat',
  'high_rejection',
  'exceeds_cycle_rate',
  'cavity_multiple_mismatch',
  'missing_cycle_time_master',
] as const;

// ---------------------------------------------------------------------------
// Shifts — drives auto-carry + auto-confirm crons
// ---------------------------------------------------------------------------
export const psShifts = pgTable(
  'ps_shifts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(), // A | B | C
    startTime: text('start_time').notNull(), // "06:00"
    endTime: text('end_time').notNull(), // "14:00"
    inputCutoffTime: text('input_cutoff_time').notNull(), // "13:30"
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantNameUq: uniqueIndex('ps_shifts_tenant_name_uq').on(t.tenantId, t.name),
  })
);

// ---------------------------------------------------------------------------
// Machine groups (lines / cells) — physical floor grid position
// ---------------------------------------------------------------------------
export const machineGroups = pgTable(
  'ps_machine_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(), // CNC | Press | Assembly | Moulding | Finishing
    floorPositionRow: integer('floor_position_row').notNull().default(0),
    floorPositionCol: integer('floor_position_col').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantNameUq: uniqueIndex('ps_machine_groups_tenant_name_uq').on(t.tenantId, t.name),
  })
);

// ---------------------------------------------------------------------------
// Machines — 200 rows, each with a QR token
// ---------------------------------------------------------------------------
export const psMachines = pgTable(
  'ps_machines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(), // "M-047"
    name: text('name').notNull(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => machineGroups.id, { onDelete: 'restrict' }),
    capacityPerShift: integer('capacity_per_shift').notNull().default(0),
    // §3.2 — Machine Cycle-Time & Shift Capacity Ceiling master data.
    // cycleTimeSeconds: seconds to mould one shot (one full cavity set).
    // activeCavities: number of parts produced per shot.
    // capacityBufferPct: tolerance % above the theoretical ceiling before a hard block.
    // shiftDurationMinutes: planned runtime of one shift (default 480 = 8h).
    // minElapsedMinutes: minimum elapsed window used for the first-entry ceiling.
    cycleTimeSeconds: integer('cycle_time_seconds'),
    activeCavities: integer('active_cavities'),
    capacityBufferPct: integer('capacity_buffer_pct').notNull().default(15),
    shiftDurationMinutes: integer('shift_duration_minutes').notNull().default(480),
    minElapsedMinutes: integer('min_elapsed_minutes').notNull().default(15),
    qrToken: text('qr_token').notNull(),
    productCapability: jsonb('product_capability').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => ({
    tenantCodeUq: uniqueIndex('ps_machines_tenant_code_uq').on(t.tenantId, t.code),
    qrTokenUq: uniqueIndex('ps_machines_qr_token_uq').on(t.qrToken),
    tenantGroupIdx: index('ps_machines_tenant_group_idx').on(t.tenantId, t.groupId),
  })
);

// ---------------------------------------------------------------------------
// Machine-day status — ONE row per machine per shift (the state machine)
// ---------------------------------------------------------------------------
export const machineDayStatus = pgTable(
  'ps_machine_day_status',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => psMachines.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    shift: text('shift').notNull(), // A | B | C
    status: text('status').notNull().default('assumed'), // MACHINE_DAY_STATUSES
    confirmedBy: text('confirmed_by'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true, mode: 'date' }),
    source: text('source').notNull().default('auto_carry'), // MACHINE_DAY_SOURCES
    issueId: uuid('issue_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    machineDateShiftUq: uniqueIndex('ps_machine_day_status_uq').on(t.machineId, t.date, t.shift),
    tenantDateShiftIdx: index('ps_machine_day_status_tenant_date_shift_idx').on(
      t.tenantId,
      t.date,
      t.shift
    ),
  })
);

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export const products = pgTable(
  'ps_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull().default('NOS'),
    standardBatchSize: integer('standard_batch_size').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantSkuUq: uniqueIndex('ps_products_tenant_sku_uq').on(t.tenantId, t.sku),
  })
);

// ---------------------------------------------------------------------------
// Raw materials — current_stock is a CACHED projection of the ledger (§1R.3)
// ---------------------------------------------------------------------------
export const rawMaterials = pgTable(
  'ps_raw_materials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    unit: text('unit').notNull().default('KG'),
    currentStock: numeric('current_stock', { precision: 18, scale: 4 }).notNull().default('0'),
    minStock: numeric('min_stock', { precision: 18, scale: 4 }).notNull().default('0'),
    lastCountedAt: timestamp('last_counted_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantCodeUq: uniqueIndex('ps_raw_materials_tenant_code_uq').on(t.tenantId, t.code),
  })
);

// ---------------------------------------------------------------------------
// BOM — product → material consumption
// ---------------------------------------------------------------------------
export const bom = pgTable(
  'ps_bom',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => rawMaterials.id, { onDelete: 'restrict' }),
    qtyPerUnit: numeric('qty_per_unit', { precision: 18, scale: 4 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    productMaterialUq: uniqueIndex('ps_bom_product_material_uq').on(t.productId, t.materialId),
  })
);

// ---------------------------------------------------------------------------
// Material transactions — APPEND-ONLY ledger (§1R.3)
// ---------------------------------------------------------------------------
export const materialTransactions = pgTable(
  'ps_material_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    materialId: uuid('material_id')
      .notNull()
      .references(() => rawMaterials.id, { onDelete: 'restrict' }),
    type: text('type').notNull(), // MATERIAL_TXN_TYPES
    qty: numeric('qty', { precision: 18, scale: 4 }).notNull(),
    machineId: uuid('machine_id').references(() => psMachines.id, { onDelete: 'set null' }),
    scheduleId: uuid('schedule_id'),
    refDoc: text('ref_doc'),
    photoUrl: text('photo_url'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantMaterialIdx: index('ps_material_txn_tenant_material_idx').on(t.tenantId, t.materialId),
    tenantCreatedIdx: index('ps_material_txn_tenant_created_idx').on(t.tenantId, t.createdAt),
  })
);

// ---------------------------------------------------------------------------
// Sales orders — demand pool
// ---------------------------------------------------------------------------
export const psSalesOrders = pgTable(
  'ps_sales_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderNo: text('order_no').notNull(),
    customer: text('customer').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    qtyOrdered: numeric('qty_ordered', { precision: 18, scale: 4 }).notNull().default('0'),
    qtyProduced: numeric('qty_produced', { precision: 18, scale: 4 }).notNull().default('0'),
    priority: text('priority').notNull().default('normal'), // ORDER_PRIORITIES
    dueDate: date('due_date').notNull(),
    status: text('status').notNull().default('open'),
    createdBy: text('created_by'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => ({
    tenantOrderNoUq: uniqueIndex('ps_sales_orders_tenant_order_no_uq').on(t.tenantId, t.orderNo),
    tenantDueIdx: index('ps_sales_orders_tenant_due_idx').on(t.tenantId, t.dueDate),
  })
);

// ---------------------------------------------------------------------------
// Published plans — publishing creates an IMMUTABLE version
// ---------------------------------------------------------------------------
export const publishedPlans = pgTable(
  'ps_published_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    shift: text('shift').notNull(),
    publishedBy: text('published_by'),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
  },
  (t) => ({
    tenantDateShiftVersionUq: uniqueIndex('ps_published_plans_uq').on(
      t.tenantId,
      t.date,
      t.shift,
      t.version
    ),
  })
);

// ---------------------------------------------------------------------------
// Schedule entries — the unit of the schedule
// ---------------------------------------------------------------------------
export const scheduleEntries = pgTable(
  'ps_schedule_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    shift: text('shift').notNull(),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => psMachines.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    orderId: uuid('order_id').references(() => psSalesOrders.id, { onDelete: 'set null' }),
    plannedQty: numeric('planned_qty', { precision: 18, scale: 4 }).notNull().default('0'),
    producedQty: numeric('produced_qty', { precision: 18, scale: 4 }).notNull().default('0'),
    rejectedQty: numeric('rejected_qty', { precision: 18, scale: 4 }).notNull().default('0'),
    status: text('status').notNull().default('draft'), // SCHEDULE_ENTRY_STATUSES
    publishedPlanId: uuid('published_plan_id').references(() => publishedPlans.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantDateShiftIdx: index('ps_schedule_entries_tenant_date_shift_idx').on(
      t.tenantId,
      t.date,
      t.shift
    ),
    tenantMachineIdx: index('ps_schedule_entries_tenant_machine_idx').on(t.tenantId, t.machineId),
    tenantOrderIdx: index('ps_schedule_entries_tenant_order_idx').on(t.tenantId, t.orderId),
  })
);

// ---------------------------------------------------------------------------
// Issues — the issue spine
// ---------------------------------------------------------------------------
export const issues = pgTable(
  'ps_issues',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    dept: text('dept').notNull(), // ISSUE_DEPTS
    category: text('category').notNull(), // ISSUE_CATEGORIES
    title: text('title').notNull(),
    severity: text('severity').notNull(), // ISSUE_SEVERITIES
    status: text('status').notNull().default('reported'), // ISSUE_STATUSES
    reportedBy: text('reported_by'),
    assignedTo: text('assigned_to'),
    machineId: uuid('machine_id').references(() => psMachines.id, { onDelete: 'set null' }),
    orderId: uuid('order_id').references(() => psSalesOrders.id, { onDelete: 'set null' }),
    materialId: uuid('material_id').references(() => rawMaterials.id, { onDelete: 'set null' }),
    eta: timestamp('eta', { withTimezone: true, mode: 'date' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantStatusIdx: index('ps_issues_tenant_status_idx').on(t.tenantId, t.status),
    tenantSeverityIdx: index('ps_issues_tenant_severity_idx').on(t.tenantId, t.severity),
    tenantMachineIdx: index('ps_issues_tenant_machine_idx').on(t.tenantId, t.machineId),
  })
);

// ---------------------------------------------------------------------------
// Issue impacts — auto-computed server-side
// ---------------------------------------------------------------------------
export const issueImpacts = pgTable(
  'ps_issue_impacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    scheduleEntryId: uuid('schedule_entry_id').references(() => scheduleEntries.id, {
      onDelete: 'set null',
    }),
    orderId: uuid('order_id').references(() => psSalesOrders.id, { onDelete: 'set null' }),
    impactType: text('impact_type').notNull(), // ISSUE_IMPACT_TYPES
    affectedQty: numeric('affected_qty', { precision: 18, scale: 4 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantIssueIdx: index('ps_issue_impacts_tenant_issue_idx').on(t.tenantId, t.issueId),
  })
);

// ---------------------------------------------------------------------------
// Issue updates — comment thread (text / photo / voice)
// ---------------------------------------------------------------------------
export const issueUpdates = pgTable(
  'ps_issue_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    issueId: uuid('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    userId: text('user_id'),
    text: text('text'),
    photoUrl: text('photo_url'),
    voiceUrl: text('voice_url'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantIssueIdx: index('ps_issue_updates_tenant_issue_idx').on(t.tenantId, t.issueId),
  })
);

// ---------------------------------------------------------------------------
// Escalation rules — drives the escalation timer
// ---------------------------------------------------------------------------
export const escalationRules = pgTable(
  'ps_escalation_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    severity: text('severity').notNull(), // ISSUE_SEVERITIES
    ackWithinMin: integer('ack_within_min').notNull().default(15),
    resolveWithinMin: integer('resolve_within_min').notNull().default(120),
    escalateToRole: text('escalate_to_role').notNull().default('production_manager'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantSeverityUq: uniqueIndex('ps_escalation_rules_tenant_severity_uq').on(
      t.tenantId,
      t.severity
    ),
  })
);

// ---------------------------------------------------------------------------
// Production staging queue (§3.1) — operator QR submissions land here FIRST.
// Golden Rule: unapproved submissions NEVER touch live inventory / WO / ledger.
// ---------------------------------------------------------------------------
export const productionStaging = pgTable(
  'ps_production_staging',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    workOrderId: uuid('work_order_id'),
    machineId: uuid('machine_id')
      .notNull()
      .references(() => psMachines.id, { onDelete: 'cascade' }),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    scheduleEntryId: uuid('schedule_entry_id'),
    date: date('date').notNull(),
    shift: text('shift').notNull(), // A | B | C
    goodQty: numeric('good_qty', { precision: 18, scale: 4 }).notNull().default('0'),
    rejectedQty: numeric('rejected_qty', { precision: 18, scale: 4 }).notNull().default('0'),
    operatorName: text('operator_name').notNull(),
    operatorId: text('operator_id'),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    deviceMeta: jsonb('device_meta'),
    anomalyFlags: jsonb('anomaly_flags').notNull().default([]),
    // §3.2 — Supervisor calculation snapshot: the exact ceilings + inputs used at
    // submission time, so a reviewer can see WHY a row was flagged (immutable proof).
    capacitySnapshot: jsonb('capacity_snapshot'),
    status: text('status').notNull().default('pending'), // PRODUCTION_STAGING_STATUSES
    // Original submitted qty is preserved above; these hold the FINAL approved qty (audit).
    approvedGoodQty: numeric('approved_good_qty', { precision: 18, scale: 4 }),
    approvedRejectedQty: numeric('approved_rejected_qty', { precision: 18, scale: 4 }),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    rejectedBy: text('rejected_by'),
    rejectedAt: timestamp('rejected_at', { withTimezone: true, mode: 'date' }),
    rejectionReason: text('rejection_reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    // Duplicate-submission protection (§3.1 Phase B).
    tenantIdemUq: uniqueIndex('ps_production_staging_tenant_idem_uq').on(
      t.tenantId,
      t.idempotencyKey
    ),
    tenantStatusDateShiftIdx: index('ps_production_staging_tenant_status_date_shift_idx').on(
      t.tenantId,
      t.status,
      t.date,
      t.shift
    ),
    machineDateShiftIdx: index('ps_production_staging_machine_date_shift_idx').on(
      t.machineId,
      t.date,
      t.shift
    ),
  })
);

// ---------------------------------------------------------------------------
// Audit log — powers provenance tags
// ---------------------------------------------------------------------------
export const psAuditLog = pgTable(
  'ps_audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entity: text('entity').notNull(),
    entityId: text('entity_id').notNull(),
    field: text('field').notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value'),
    userId: text('user_id'),
    at: timestamp('at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => ({
    tenantEntityIdx: index('ps_audit_log_tenant_entity_idx').on(t.tenantId, t.entity, t.entityId),
  })
);

// ---------------------------------------------------------------------------
// Table registry (mirrors business.ts `businessTables`) — used by the
// resource-route factory + the RLS test harness.
// ---------------------------------------------------------------------------
export const productionSchedulingTables = {
  psShifts,
  machineGroups,
  psMachines,
  machineDayStatus,
  products,
  rawMaterials,
  bom,
  materialTransactions,
  psSalesOrders,
  publishedPlans,
  scheduleEntries,
  issues,
  issueImpacts,
  issueUpdates,
  escalationRules,
  productionStaging,
  psAuditLog,
} as const;

export type ProductionSchedulingTable =
  (typeof productionSchedulingTables)[keyof typeof productionSchedulingTables];
