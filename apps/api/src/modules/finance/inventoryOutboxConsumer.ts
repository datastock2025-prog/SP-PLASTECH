/**
 * §1P.4 — Inventory-valuation outbox consumer (Tier 1 reliability).
 *
 * Consumes `STOCK_MOVED` (emitted by the Warehouse module inside the inter-store
 * transfer transaction) and posts the inventory valuation journal entry
 * (Dr Inventory / Cr Inventory-in-transit). The insert is IDEMPOTENT at the
 * database level: `ON CONFLICT (tenant_id, source_ref) DO NOTHING` backed by the
 * `journal_entries_source_ref_uq` unique index. So a retried outbox event
 * (worker crash, at-least-once delivery) can NEVER create a second journal entry
 * — the second half of "zero duplicate ledger postings".
 *
 * Registered once at boot via `registerInventoryOutboxConsumers()`.
 */
import { withDrizzleTx } from '../../database.js';
import { journalEntries, journalLines } from '../../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';
import { ensureAccount, fiscalYearFrom, resolveUnitCost } from './ensureAccount.js';

interface StockMovedPayload {
  transferDocNo: string;
  itemCode: string;
  fromLocation: string;
  toLocation: string;
  quantity: number;
  uom: string;
  plantId: string | null;
}

async function createJournalEntryFromStockMove(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as StockMovedPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  // Inter-store transfers are a location move, not a valuation change: the value
  // is conserved. We post a balanced Dr Inventory / Cr Inventory-in-transit pair
  // so the movement is visible in the GL without altering net inventory value.
  const qty = Number(p.quantity ?? 0);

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
        description: `Stock move ${p.transferDocNo}: ${p.itemCode} ${p.fromLocation} → ${p.toLocation}`,
      },
      {
        line_no: 2,
        account_id: transitAcc.id,
        account_code: transitAcc.account_code,
        account_name: 'Inventory In-Transit',
        debit_amount: 0,
        credit_amount: amount,
        description: `Stock move ${p.transferDocNo}: ${p.itemCode} ${p.fromLocation} → ${p.toLocation}`,
      },
    ];

    const [createdJe] = await db
      .insert(journalEntries)
      .values({
        tenantId: event.tenantId,
        plantId: p.plantId,
        jeNumber: `JE-STK-${p.transferDocNo}`,
        jeDate: new Date(),
        fiscalYear: fiscalYearFrom(),
        jeType: 'AUTO_FROM_STOCK_MOVE',
        status: 'POSTED',
        referenceType: 'STOCK_MOVE',
        referenceId: p.transferDocNo,
        referenceNumber: p.transferDocNo,
        sourceRef: p.transferDocNo, // ← the idempotency key
        description: `Automated inventory valuation for stock move ${p.transferDocNo}`,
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

/** Register all inventory outbox consumers. Idempotent (safe to call twice). */
export function registerInventoryOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler('STOCK_MOVED', createJournalEntryFromStockMove);
  console.log('[outbox] inventory consumer registered: STOCK_MOVED → inventory valuation JE');
}

// Re-export for tests / manual replay tooling.
export { createJournalEntryFromStockMove };
