/**
 * §1P.4 — Accounting outbox consumer (Tier 1 reliability).
 *
 * Consumes `DELIVERY_CHALLAN_DISPATCHED` (emitted by the Sales module inside the
 * dispatch transaction) and creates the AR invoice. The insert is IDEMPOTENT at
 * the database level: `ON CONFLICT (tenant_id, source_dispatch_id) DO NOTHING`
 * backed by the `ar_invoices_source_dispatch_uq` unique index. So a retried
 * outbox event (worker crash, at-least-once delivery) can NEVER create a second
 * invoice — the second half of "zero duplicate invoices".
 *
 * Registered once at boot via `registerAccountingOutboxConsumers()`.
 */
import { withDrizzleTx } from '../../database.js';
import { arInvoices } from '../../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';
import { resolveDefaultGstRate, splitGstInclusive } from './ensureAccount.js';

interface DispatchPayload {
  challanId: string;
  challanNumber: string;
  soId: string | null;
  customerId: string | null;
  customerName: string | null;
  plantId: string | null;
  totalAmount: string | number | null;
  lines: Array<{ itemCode: string; quantity: number; unitPrice: number; uom: string }>;
}

async function createInvoiceFromDispatch(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as DispatchPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  // B2-014: never fabricate a customer. The dispatch payload carries the real
  // customer id + name; if the id is genuinely absent the invoice is rejected
  // rather than silently attributed to a placeholder "UNKNOWN" party.
  if (!p.customerId) {
    throw new Error(
      `[outbox] DELIVERY_CHALLAN_DISPATCHED ${p.challanNumber}: missing customerId — refusing to post an AR invoice to a placeholder customer`,
    );
  }
  // Narrow once, outside the tx closure: `customerId`/`customerName` are
  // `notNull()` columns, so the guard above must be visible to the type system
  // at the insert site (TS does not carry the narrowing into the callback).
  const customerId: string = p.customerId;
  const customerName: string = p.customerName ?? p.customerId;

  await withDrizzleTx(ctx, async (db) => {
    // B2-013: the GST rate is admin-configured (company-settings form), not a
    // hardcoded 1.18 divisor. Split the inclusive total with exact paise math.
    const gstRate = await resolveDefaultGstRate(db, event.tenantId);
    const { subtotal, tax } = splitGstInclusive(p.totalAmount, gstRate);
    const total = String(p.totalAmount ?? 0);

    const values: typeof arInvoices.$inferInsert = {
      tenantId: event.tenantId,
      plantId: p.plantId,
      invoiceNumber: `INV-${p.challanNumber}`,
      customerId,
      customerName,
      soId: p.soId,
      dispatchId: p.challanId,
      sourceDispatchId: p.challanId, // ← the idempotency key
      subtotalAmount: subtotal,
      totalTaxAmount: tax,
      totalAmount: total,
      balanceAmount: total,
      status: 'POSTED',
      lines: p.lines ?? [],
      createdBy: ctx.userId,
    };

    await db
      .insert(arInvoices)
      .values(values)
      // Consumer-side idempotency: a retried event is a no-op.
      .onConflictDoNothing({ target: [arInvoices.tenantId, arInvoices.sourceDispatchId] });
  });
}

let registered = false;

/** Register all accounting outbox consumers. Idempotent (safe to call twice). */
export function registerAccountingOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler('DELIVERY_CHALLAN_DISPATCHED', createInvoiceFromDispatch);
  console.log('[outbox] accounting consumer registered: DELIVERY_CHALLAN_DISPATCHED → AR invoice');
}

// Re-export for tests / manual replay tooling.
export { createInvoiceFromDispatch };
