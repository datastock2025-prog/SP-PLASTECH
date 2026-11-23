/**
 * §1P.4 — Analytics outbox consumer (Tier 2 reliability).
 *
 * Consumes `JOURNAL_POSTED` (emitted by the Finance module inside the journal
 * posting transaction) and upserts a denormalized GL fact row into
 * `public.analytics_gl_facts` so the reporting engine reads pre-aggregated facts
 * instead of re-scanning the ledger (§1R.4 — sub-10ms reporting).
 *
 * The insert is IDEMPOTENT at the database level: `ON CONFLICT (tenant_id,
 * journal_entry_id) DO NOTHING` backed by the `analytics_gl_facts_je_uq` unique
 * index. So a retried outbox event (worker crash, at-least-once delivery) can
 * NEVER double-count a posting.
 *
 * Registered once at boot via `registerAnalyticsOutboxConsumers()`.
 */
import { and, eq } from 'drizzle-orm';
import { withDrizzleTx } from '../../database.js';
import { analyticsGlFacts, analyticsPaymentFacts } from '../../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';

interface JournalPostedPayload {
  journalEntryId: string;
  jeNumber: string | null;
  jeType: string | null;
  jeDate: string | null;
  period: string | null;
  fiscalYear: number | null;
  totalDebit: number;
  totalCredit: number;
  plantId: string | null;
  lines: Array<{
    lineNo: number | null;
    accountCode: string | null;
    accountName: string | null;
    debitAmount: number;
    creditAmount: number;
  }>;
}

async function projectJournalPosted(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as JournalPostedPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  const jeDate = p.jeDate ? new Date(p.jeDate) : null;
  const lineCount = Array.isArray(p.lines) ? p.lines.length : 0;

  await withDrizzleTx(ctx, async (db) => {
    await db
      .insert(analyticsGlFacts)
      .values({
        tenantId: event.tenantId,
        plantId: p.plantId,
        journalEntryId: p.journalEntryId,
        jeNumber: p.jeNumber,
        jeType: p.jeType,
        jeDate,
        period: p.period,
        fiscalYear: p.fiscalYear,
        totalDebit: String(p.totalDebit ?? 0),
        totalCredit: String(p.totalCredit ?? 0),
        lineCount,
        postedAt: new Date(),
      })
      // Consumer-side idempotency: a retried event is a no-op.
      .onConflictDoNothing({ target: [analyticsGlFacts.tenantId, analyticsGlFacts.journalEntryId] });
  });
}

interface PaymentReceivedPayload {
  docNumber: string | null;
  docType: string | null;
  partyType: string | null;
  partyId: string | null;
  partyName: string | null;
  amount: number;
  charges: number;
  tdsAmount: number;
  paymentMode: string | null;
  refNumber: string | null;
  docDate: string | null;
  allocations: unknown[];
  plantId: string | null;
}

async function projectPaymentReceived(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as PaymentReceivedPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  const docDate = p.docDate ? new Date(p.docDate) : null;
  const allocationCount = Array.isArray(p.allocations) ? p.allocations.length : 0;

  await withDrizzleTx(ctx, async (db) => {
    await db
      .insert(analyticsPaymentFacts)
      .values({
        tenantId: event.tenantId,
        plantId: p.plantId,
        receiptId: event.aggregateId,
        docNumber: p.docNumber,
        docType: p.docType,
        partyType: p.partyType,
        partyId: p.partyId,
        partyName: p.partyName,
        amount: String(p.amount ?? 0),
        charges: String(p.charges ?? 0),
        tdsAmount: String(p.tdsAmount ?? 0),
        paymentMode: p.paymentMode,
        refNumber: p.refNumber,
        docDate,
        allocationCount,
        receivedAt: new Date(),
      })
      // Consumer-side idempotency: a retried event is a no-op.
      .onConflictDoNothing({ target: [analyticsPaymentFacts.tenantId, analyticsPaymentFacts.receiptId] });
  });
}

interface JournalReversedPayload {
  journalEntryId: string;
  jeNumber: string | null;
  plantId: string | null;
}

/**
 * `JOURNAL_REVERSED` → remove the stale GL fact.
 *
 * When Finance reverses a posted journal entry, the `analytics_gl_facts` row
 * created by `JOURNAL_POSTED` must be deleted, otherwise the reporting engine
 * keeps counting a posting that no longer exists in the ledger. Idempotent: a
 * retried event simply deletes zero rows.
 */
async function projectJournalReversed(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as JournalReversedPayload;
  const jeId = p.journalEntryId ?? event.aggregateId;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  await withDrizzleTx(ctx, async (db) => {
    await db
      .delete(analyticsGlFacts)
      .where(and(
        eq(analyticsGlFacts.tenantId, event.tenantId),
        eq(analyticsGlFacts.journalEntryId, jeId),
      ));
  });
}

let registered = false;

/** Register all analytics outbox consumers. Idempotent (safe to call twice). */
export function registerAnalyticsOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler('JOURNAL_POSTED', projectJournalPosted);
  registerOutboxHandler('JOURNAL_REVERSED', projectJournalReversed);
  registerOutboxHandler('PAYMENT_RECEIVED', projectPaymentReceived);
  console.log('[outbox] analytics consumer registered: JOURNAL_POSTED + JOURNAL_REVERSED + PAYMENT_RECEIVED fact projections');
}

// Re-export for tests / manual replay tooling.
export { projectJournalPosted, projectJournalReversed, projectPaymentReceived };
