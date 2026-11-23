/**
 * §1P.4 — Manufacturing outbox consumer (Tier 1 reliability).
 *
 * Consumes the two Manufacturing → Finance events emitted inside the
 * Manufacturing module's own transactions:
 *
 *   • `WO_RELEASED`       — a work order moved to `in_progress`. Finance accrues
 *                           the WIP commitment (Dr WIP / Cr Raw-Materials-In-Transit)
 *                           so the shopfloor commitment is visible in the GL.
 *   • `PRODUCTION_POSTED` — a production entry rolled up the WO and posted the
 *                           finished-goods stock movement. Finance transfers the
 *                           value from WIP to Finished Goods (Dr FG / Cr WIP).
 *
 * Both inserts are IDEMPOTENT at the database level:
 * `ON CONFLICT (tenant_id, source_ref) DO NOTHING` backed by the
 * `journal_entries_source_ref_uq` unique index (added in migration
 * 20261119000000_stock_moved_outbox.sql). So a retried outbox event (worker
 * crash, at-least-once delivery) can NEVER create a second journal entry — the
 * second half of "zero duplicate ledger postings".
 *
 * Registered once at boot via `registerManufacturingOutboxConsumers()`.
 */
import { withDrizzleTx } from '../../database.js';
import { journalEntries, journalLines } from '../../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';
import { ensureAccount, fiscalYearFrom, resolveUnitCost } from './ensureAccount.js';

interface WoReleasedPayload {
  workOrderId: string;
  code: string | null;
  itemCode: string | null;
  targetQty: number | null;
  plantId: string | null;
}

interface ProductionPostedPayload {
  workOrderId: string;
  itemCode: string;
  plantId: string | null;
  goodQty: number;
  rejectedQty: number;
  producedQty: number;
  newStatus: string;
}

/**
 * Shared JE writer: builds a balanced two-line entry, inserts the parent with
 * `ON CONFLICT (tenant_id, source_ref) DO NOTHING`, and writes the child lines
 * ONLY when the parent was actually inserted (a duplicate event is a no-op).
 */
async function postBalancedJe(
  event: OutboxEventRow,
  opts: {
    sourceRef: string;
    jeNumber: string;
    jeType: string;
    referenceType: string;
    description: string;
    plantId: string | null;
    /** §1N fix #5 — item code used to resolve the REAL unit cost inside the tx. */
    itemCode: string | null;
    /** Quantity moved; the JE amount = qty × resolved unit cost. */
    qty: number;
    debit: { code: string; name: string; type: string; description: string };
    credit: { code: string; name: string; type: string; description: string };
  },
): Promise<void> {
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  await withDrizzleTx(ctx, async (db) => {
    // §1N fix #5 — resolve the REAL unit cost (item master → last ledger cost → 0)
    // instead of posting a meaningless zero-value JE.
    const unitValue = await resolveUnitCost(db, event.tenantId, opts.itemCode);
    const amount = Math.round(opts.qty * unitValue * 100) / 100;

    const debitAcc = await ensureAccount(db, event.tenantId, opts.plantId, opts.debit.code, opts.debit.name, opts.debit.type);
    const creditAcc = await ensureAccount(db, event.tenantId, opts.plantId, opts.credit.code, opts.credit.name, opts.credit.type);

    const lines = [
      {
        line_no: 1,
        account_id: debitAcc.id,
        account_code: debitAcc.account_code,
        account_name: opts.debit.name,
        debit_amount: amount,
        credit_amount: 0,
        description: opts.debit.description,
      },
      {
        line_no: 2,
        account_id: creditAcc.id,
        account_code: creditAcc.account_code,
        account_name: opts.credit.name,
        debit_amount: 0,
        credit_amount: amount,
        description: opts.credit.description,
      },
    ];

    const [createdJe] = await db
      .insert(journalEntries)
      .values({
        tenantId: event.tenantId,
        plantId: opts.plantId,
        jeNumber: opts.jeNumber,
        jeDate: new Date(),
        fiscalYear: fiscalYearFrom(),
        jeType: opts.jeType,
        status: 'POSTED',
        referenceType: opts.referenceType,
        referenceId: opts.sourceRef,
        referenceNumber: opts.sourceRef,
        sourceRef: opts.sourceRef, // ← the idempotency key
        description: opts.description,
        totalDebit: String(amount),
        totalCredit: String(amount),
        lines,
        version: 1,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      // Consumer-side idempotency: a retried event is a no-op.
      .onConflictDoNothing({ target: [journalEntries.tenantId, journalEntries.sourceRef] })
      .returning({ id: journalEntries.id });

    // Only write the child lines if the parent JE was actually inserted.
    if (!createdJe) return;

    for (const l of lines) {
      await db.insert(journalLines).values({
        tenantId: event.tenantId,
        plantId: opts.plantId,
        jeId: createdJe.id,
        lineNo: l.line_no,
        accountId: l.account_id,
        accountCode: l.account_code,
        accountName: l.account_name,
        debitAmount: String(l.debit_amount),
        creditAmount: String(l.credit_amount),
        description: l.description,
        version: 1,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      });
    }
  });
}

/**
 * `WO_RELEASED` → accrue the WIP commitment.
 * Dr Work-In-Progress (1310) / Cr Raw-Materials-In-Transit (1360).
 * Movement-only (unit value resolved by the costing engine), so the pair is
 * balanced at 0 until the costing engine supplies a value.
 */
async function accrueWipFromWoRelease(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as WoReleasedPayload;
  const qty = Number(p.targetQty ?? 0);
  const ref = `WO-REL-${p.workOrderId}`;

  await postBalancedJe(event, {
    sourceRef: ref,
    jeNumber: `JE-WO-${p.workOrderId}`,
    jeType: 'AUTO_FROM_WO_RELEASE',
    referenceType: 'WO_RELEASE',
    description: `WIP accrual for released work order ${p.code ?? p.workOrderId}`,
    plantId: p.plantId,
    itemCode: p.itemCode,
    qty,
    debit: {
      code: '1310',
      name: 'Work In Progress',
      type: 'ASSET',
      description: `WIP accrual: WO ${p.code ?? p.workOrderId} (${p.itemCode ?? 'n/a'})`,
    },
    credit: {
      code: '1360',
      name: 'Raw Materials In-Transit',
      type: 'ASSET',
      description: `WIP accrual: WO ${p.code ?? p.workOrderId} (${p.itemCode ?? 'n/a'})`,
    },
  });
}

/**
 * `PRODUCTION_POSTED` → transfer value from WIP to Finished Goods.
 * Dr Finished Goods (1320) / Cr Work-In-Progress (1310).
 * Movement-only (unit value resolved by the costing engine).
 */
async function postProductionFromEntry(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as ProductionPostedPayload;
  const qty = Number(p.goodQty ?? 0);
  const ref = `PROD-${p.workOrderId}`;

  await postBalancedJe(event, {
    sourceRef: ref,
    jeNumber: `JE-PROD-${p.workOrderId}`,
    jeType: 'AUTO_FROM_PRODUCTION',
    referenceType: 'PRODUCTION',
    description: `WIP→FG transfer for work order ${p.workOrderId} (${p.itemCode})`,
    plantId: p.plantId,
    itemCode: p.itemCode,
    qty,
    debit: {
      code: '1320',
      name: 'Finished Goods',
      type: 'ASSET',
      description: `FG receipt: WO ${p.workOrderId} (${p.itemCode}) good=${p.goodQty} rejected=${p.rejectedQty}`,
    },
    credit: {
      code: '1310',
      name: 'Work In Progress',
      type: 'ASSET',
      description: `WIP relief: WO ${p.workOrderId} (${p.itemCode}) good=${p.goodQty} rejected=${p.rejectedQty}`,
    },
  });
}

let registered = false;

/** Register all manufacturing outbox consumers. Idempotent (safe to call twice). */
export function registerManufacturingOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler('WO_RELEASED', accrueWipFromWoRelease);
  registerOutboxHandler('PRODUCTION_POSTED', postProductionFromEntry);
  console.log('[outbox] manufacturing consumer registered: WO_RELEASED + PRODUCTION_POSTED → WIP/FG JEs');
}

// Re-export for tests / manual replay tooling.
export { accrueWipFromWoRelease, postProductionFromEntry };
