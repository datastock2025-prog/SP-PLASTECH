/**
 * §1P.4 — Quality outbox consumer (Tier 1 reliability).
 *
 * Consumes `QC_COMPLETED` (emitted by the Quality module inside the disposition
 * transaction) and posts the inventory-valuation journal entry for the accepted
 * quantity (Dr Inventory / Cr Inventory-in-transit). The insert is IDEMPOTENT at
 * the database level: `ON CONFLICT (tenant_id, source_ref) DO NOTHING` backed by
 * the `journal_entries_source_ref_uq` unique index. So a retried outbox event
 * (worker crash, at-least-once delivery) can NEVER create a second journal entry
 * — the second half of "zero duplicate ledger postings".
 *
 * Registered once at boot via `registerQualityOutboxConsumers()`.
 */
import { withDrizzleTx } from '../../database.js';
import { journalEntries, journalLines } from '../../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';
import { ensureAccount, fiscalYearFrom, resolveUnitCost } from './ensureAccount.js';

interface QcCompletedPayload {
  inspectionId: string;
  inspectionNo: string | null;
  itemCode: string | null;
  lotNumber: string | null;
  disposition: string;
  acceptedQty: number | null;
  rejectedQty: number | null;
  plantId: string | null;
}

async function createJournalEntryFromQc(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as QcCompletedPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  // Only an ACCEPTED disposition releases the lot into sellable inventory. A
  // QUARANTINE / REJECTED / REWORK disposition holds the lot, so no valuation
  // movement is posted (the lot stays in the QC hold account until re-disposition).
  if (p.disposition !== 'ACCEPTED') return;

  const qty = Number(p.acceptedQty ?? 0);
  const ref = p.inspectionNo || p.inspectionId;

  await withDrizzleTx(ctx, async (db) => {
    // §1N fix #5 — resolve the REAL unit cost (item master → last ledger cost → 0)
    // instead of posting a meaningless zero-value JE.
    const unitValue = await resolveUnitCost(db, event.tenantId, p.itemCode);
    const amount = Math.round(qty * unitValue * 100) / 100;

    const invAcc = await ensureAccount(db, event.tenantId, p.plantId, '1300', 'Inventory', 'ASSET');
    const transitAcc = await ensureAccount(db, event.tenantId, p.plantId, '1350', 'Inventory In-Transit', 'ASSET');

    const lines = [
      {
        line_no: 1,
        account_id: invAcc.id,
        account_code: invAcc.account_code,
        account_name: 'Inventory',
        debit_amount: amount,
        credit_amount: 0,
        description: `QC accept ${ref}: ${p.itemCode ?? ''} lot ${p.lotNumber ?? ''}`,
      },
      {
        line_no: 2,
        account_id: transitAcc.id,
        account_code: transitAcc.account_code,
        account_name: 'Inventory In-Transit',
        debit_amount: 0,
        credit_amount: amount,
        description: `QC accept ${ref}: ${p.itemCode ?? ''} lot ${p.lotNumber ?? ''}`,
      },
    ];

    const [createdJe] = await db
      .insert(journalEntries)
      .values({
        tenantId: event.tenantId,
        plantId: p.plantId,
        jeNumber: `JE-QC-${ref}`,
        jeDate: new Date(),
        fiscalYear: fiscalYearFrom(),
        jeType: 'AUTO_FROM_QC_COMPLETION',
        status: 'POSTED',
        referenceType: 'QC_INSPECTION',
        referenceId: p.inspectionId,
        referenceNumber: ref,
        sourceRef: `QC-${p.inspectionId}`, // ← the idempotency key
        description: `Automated inventory valuation for QC acceptance ${ref}`,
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

    // Only write the child lines if the parent JE was actually inserted (i.e. the
    // event was not a duplicate). A conflict returns no row.
    if (!createdJe) return;

    for (const l of lines) {
      await db.insert(journalLines).values({
        tenantId: event.tenantId,
        plantId: p.plantId,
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

let registered = false;

/** Register all quality outbox consumers. Idempotent (safe to call twice). */
export function registerQualityOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler('QC_COMPLETED', createJournalEntryFromQc);
  console.log('[outbox] quality consumer registered: QC_COMPLETED → inventory valuation JE');
}

// Re-export for tests / manual replay tooling.
export { createJournalEntryFromQc };
