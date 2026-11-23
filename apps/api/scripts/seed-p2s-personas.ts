/**
 * P2S Persona Seed — Procure-to-Stock end-to-end enablement.
 *
 * Creates (idempotently):
 *   1. Three functional roles: PURCHASE_MANAGER, STORE_USER, QUALITY_USER
 *   2. Three persona users (one per role) with known credentials
 *   3. Three approval workflows (PO / GRN / QC) with ordered approval steps
 *
 * Run:  npx tsx middleware/scripts/seed-p2s-personas.ts
 * Safe to re-run — every insert is guarded by an existence check.
 */
import { pool, getDrizzle, schema } from '../src/database.js';
import { insertUser } from '../src/modules/identity/service.js';
import { eq, and, isNull } from 'drizzle-orm';

const TENANT_ID = '587d6bca-8ab8-4773-95f2-52df36495042';
const PLANT_01 = '1b86a947-4ae3-48fa-be60-000a5b79a154';

// Shared password for all three personas (meets min length 10 + policy).
const PERSONA_PASSWORD = 'P2sPersona#2026';

interface RoleDef {
  code: string;
  name: string;
  description: string;
  permissions: any[];
}

// CASL rules — least privilege per function, aligned with ERP_SUBJECT_CATALOG.
const ROLES: RoleDef[] = [
  {
    code: 'PURCHASE_MANAGER',
    name: 'Purchase Manager',
    description: 'Owns supplier master, purchase requisitions and purchase orders; submits POs for approval.',
    permissions: [
      { action: 'read', subject: 'Dashboard' },
      { action: 'read', subject: 'Plant' },
      { action: 'manage', subject: 'Supplier' },
      { action: 'manage', subject: 'SupplierPriceList' },
      { action: 'manage', subject: 'PurchaseRequisition' },
      { action: 'manage', subject: 'PurchaseOrder' },
      { action: 'read', subject: 'GoodsReceipt' },
      { action: 'read', subject: 'Item' },
      { action: 'read', subject: 'Warehouse' },
      { action: 'read', subject: 'ApprovalWorkflow' },
      { action: 'read', subject: 'ApprovalRequest' },
      { action: 'manage', subject: 'Preference', conditions: { userId: '${user.id}' } },
      { action: 'manage', subject: 'Session', conditions: { userId: '${user.id}' } },
    ],
  },
  {
    code: 'STORE_USER',
    name: 'Store User',
    description: 'Receives inbound goods, raises GRNs against issued POs, and stages material for QC.',
    permissions: [
      { action: 'read', subject: 'Dashboard' },
      { action: 'read', subject: 'Plant' },
      { action: 'read', subject: 'Supplier' },
      { action: 'read', subject: 'SupplierPriceList' },
      { action: 'read', subject: 'PurchaseOrder' },
      { action: 'manage', subject: 'GoodsReceipt' },
      { action: 'read', subject: 'Item' },
      { action: 'read', subject: 'Warehouse' },
      { action: 'read', subject: 'WarehouseBin' },
      { action: 'read', subject: 'ApprovalWorkflow' },
      { action: 'read', subject: 'ApprovalRequest' },
      { action: 'manage', subject: 'Preference', conditions: { userId: '${user.id}' } },
      { action: 'manage', subject: 'Session', conditions: { userId: '${user.id}' } },
    ],
  },
  {
    code: 'QUALITY_USER',
    name: 'Quality User',
    description: 'Performs incoming inspection, dispositions lots, and releases accepted goods to inventory.',
    permissions: [
      { action: 'read', subject: 'Dashboard' },
      { action: 'read', subject: 'Plant' },
      { action: 'read', subject: 'Supplier' },
      { action: 'read', subject: 'SupplierPriceList' },
      { action: 'read', subject: 'PurchaseOrder' },
      { action: 'read', subject: 'GoodsReceipt' },
      { action: 'manage', subject: 'InspectionPlan' },
      { action: 'manage', subject: 'NonConformanceReport' },
      { action: 'manage', subject: 'CAPA' },
      { action: 'read', subject: 'Item' },
      { action: 'read', subject: 'Warehouse' },
      { action: 'read', subject: 'ApprovalWorkflow' },
      { action: 'read', subject: 'ApprovalRequest' },
      { action: 'manage', subject: 'Preference', conditions: { userId: '${user.id}' } },
      { action: 'manage', subject: 'Session', conditions: { userId: '${user.id}' } },
    ],
  },
];

interface PersonaDef {
  username: string;
  email: string;
  fullName: string;
  roleCode: string;
  department: string;
  designation: string;
}

const PERSONAS: PersonaDef[] = [
  {
    username: 'purchase.manager',
    email: 'purchase.manager@spplastech.com',
    fullName: 'Priya Nair (Purchase Manager)',
    roleCode: 'PURCHASE_MANAGER',
    department: 'Procurement',
    designation: 'Purchase Manager',
  },
  {
    username: 'store.user',
    email: 'store.user@spplastech.com',
    fullName: 'Rahul Deshmukh (Store User)',
    roleCode: 'STORE_USER',
    department: 'Stores & Receiving',
    designation: 'Store Keeper',
  },
  {
    username: 'quality.user',
    email: 'quality.user@spplastech.com',
    fullName: 'Anita Kulkarni (Quality User)',
    roleCode: 'QUALITY_USER',
    department: 'Quality Assurance',
    designation: 'QC Inspector',
  },
];

interface WorkflowDef {
  code: string;
  name: string;
  entityType: string;
  minAmount: string | null;
  maxAmount: string | null;
  steps: { stepNumber: number; stepName: string; approverType: string; approverId: string }[];
}

// approverId for ROLE-type steps is the role CODE (resolved at decide-time).
const WORKFLOWS: WorkflowDef[] = [
  {
    code: 'PO_APPROVAL',
    name: 'Purchase Order Approval',
    entityType: 'PurchaseOrder',
    minAmount: '0.00',
    maxAmount: null,
    steps: [
      { stepNumber: 1, stepName: 'Procurement Head Review', approverType: 'ROLE', approverId: 'PURCHASE_MANAGER' },
      { stepNumber: 2, stepName: 'Finance Sign-off', approverType: 'ROLE', approverId: 'SUPER_ADMIN' },
    ],
  },
  {
    code: 'GRN_APPROVAL',
    name: 'Goods Receipt Note Approval',
    entityType: 'GoodsReceipt',
    minAmount: '0.00',
    maxAmount: null,
    steps: [
      { stepNumber: 1, stepName: 'Stores Verification', approverType: 'ROLE', approverId: 'STORE_USER' },
      { stepNumber: 2, stepName: 'Quality Gate', approverType: 'ROLE', approverId: 'QUALITY_USER' },
    ],
  },
  {
    code: 'QC_APPROVAL',
    name: 'Quality Inspection Disposition Approval',
    entityType: 'QcInspection',
    minAmount: '0.00',
    maxAmount: null,
    steps: [
      { stepNumber: 1, stepName: 'QC Inspector Disposition', approverType: 'ROLE', approverId: 'QUALITY_USER' },
      { stepNumber: 2, stepName: 'QA Manager Release', approverType: 'ROLE', approverId: 'SUPER_ADMIN' },
    ],
  },
];

async function main() {
  const db = getDrizzle();

  // ---- 1. Roles -----------------------------------------------------------
  const roleIdByCode: Record<string, string> = {};
  for (const r of ROLES) {
    const [existing] = await db
      .select({ id: schema.roles.id })
      .from(schema.roles)
      .where(and(eq(schema.roles.tenantId, TENANT_ID), eq(schema.roles.code, r.code), isNull(schema.roles.deletedAt)));

    if (existing) {
      await db
        .update(schema.roles)
        .set({ name: r.name, description: r.description, permissions: r.permissions as any, updatedAt: new Date() })
        .where(eq(schema.roles.id, existing.id));
      roleIdByCode[r.code] = existing.id;
      console.log(`[roles] updated ${r.code} (${existing.id})`);
    } else {
      const [created] = await db
        .insert(schema.roles)
        .values({
          tenantId: TENANT_ID,
          code: r.code,
          name: r.name,
          description: r.description,
          isSystem: false,
          permissions: r.permissions as any,
        })
        .returning({ id: schema.roles.id });
      roleIdByCode[r.code] = created.id;
      console.log(`[roles] created ${r.code} (${created.id})`);
    }
  }

  // ---- 2. Persona users ---------------------------------------------------
  for (const p of PERSONAS) {
    const [existing] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.username, p.username));

    if (existing) {
      console.log(`[users] ${p.username} already exists (${existing.id}) — skipping`);
      continue;
    }

    const id = await insertUser(db, {
      tenantId: TENANT_ID,
      email: p.email,
      username: p.username,
      password: PERSONA_PASSWORD,
      fullName: p.fullName,
      roleId: roleIdByCode[p.roleCode],
      department: p.department,
      designation: p.designation,
      plantIds: [PLANT_01],
      primaryPlantId: PLANT_01,
      mustChangePassword: false,
    });
    console.log(`[users] created ${p.username} (${id}) role=${p.roleCode}`);
  }

  // ---- 3. Approval workflows + steps -------------------------------------
  for (const w of WORKFLOWS) {
    const [existing] = await db
      .select({ id: schema.approvalWorkflows.id })
      .from(schema.approvalWorkflows)
      .where(
        and(
          eq(schema.approvalWorkflows.tenantId, TENANT_ID),
          eq(schema.approvalWorkflows.code, w.code),
          isNull(schema.approvalWorkflows.deletedAt)
        )
      );

    let workflowId: string;
    if (existing) {
      workflowId = existing.id;
      console.log(`[workflows] ${w.code} already exists (${workflowId})`);
    } else {
      const [created] = await db
        .insert(schema.approvalWorkflows)
        .values({
          tenantId: TENANT_ID,
          code: w.code,
          name: w.name,
          entityType: w.entityType,
          minAmount: w.minAmount,
          maxAmount: w.maxAmount,
          isActive: true,
        })
        .returning({ id: schema.approvalWorkflows.id });
      workflowId = created.id;
      console.log(`[workflows] created ${w.code} (${workflowId})`);
    }

    // Replace steps to keep them in sync with the definition.
    await db.delete(schema.approvalSteps).where(eq(schema.approvalSteps.workflowId, workflowId));
    for (const s of w.steps) {
      await db.insert(schema.approvalSteps).values({
        tenantId: TENANT_ID,
        workflowId,
        stepNumber: s.stepNumber,
        stepName: s.stepName,
        approverType: s.approverType,
        approverId: s.approverId,
        isMandatory: true,
      });
    }
    console.log(`[workflows] ${w.code} steps: ${w.steps.map((s) => s.stepNumber + ':' + s.approverId).join(' -> ')}`);
  }

  console.log('\n=== P2S persona seed complete ===');
  console.log(`Persona password (all three): ${PERSONA_PASSWORD}`);
  console.log('Logins: purchase.manager | store.user | quality.user');
}

main()
  .then(async () => {
    await pool.end();
    process.exit(0);
  })
  .catch(async (e) => {
    console.error('[seed-p2s-personas] FAILED:', e);
    await pool.end();
    process.exit(1);
  });
