/**
 * §1P.4 — Accounts-Payable outbox consumer (Tier 1 reliability).
 *
 * Consumes `GRN_POSTED` (emitted by the Procurement module inside the GRN inward
 * transaction) and creates the AP invoice for the received goods. The insert is
 * IDEMPOTENT at the database level: `ON CONFLICT (tenant_id, source_grn_id) DO
 * NOTHING` backed by the `ap_invoices_source_grn_uq` unique index. So a retried
 * outbox event (worker crash, at-least-once delivery) can NEVER create a second
 * AP invoice — the second half of "zero duplicate payables".
 *
 * Registered once at boot via `registerApOutboxConsumers()`.
 */
import { withDrizzleTx } from '../../database.js';
import { apInvoices } from '../../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from '../../workers/outboxWorker.js';
import { resolveDefaultGstRate, splitGstInclusive } from './ensureAccount.js';

interface GrnPostedPayload {
  grnId: string;
  grnNumber: string;
  poId: string | null;
  supplierId: string | null;
  plantId: string | null;
  totalValue: string | number | null;
  lines: Array<{ item_code?: string; sku?: string; received_qty?: number; qty?: number; unit_price?: number }>;
}

async function createApInvoiceFromGrn(event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as GrnPostedPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };

  // B2-014: never fabricate a supplier. A GRN always has a supplier; if the id
  // is genuinely absent the invoice is rejected rather than attributed to a
  // placeholder "UNKNOWN" party.
  const supplierId = p.supplierId;
  if (!supplierId) {
    throw new Error(
      `[outbox] GRN_POSTED ${p.grnNumber}: missing supplierId — refusing to post an AP invoice to a placeholder supplier`,
    );
  }

  await withDrizzleTx(ctx, async (db) => {
    // B2-013: the GST rate is admin-configured (company-settings form), not a
    // hardcoded 1.18 divisor. Split the inclusive total with exact paise math.
    const gstRate = await resolveDefaultGstRate(db, event.tenantId);
    const { subtotal, tax } = splitGstInclusive(p.totalValue, gstRate);
    const total = String(p.totalValue ?? 0);

    await db
      .insert(apInvoices)
      .values({
        tenantId: event.tenantId,
        plantId: p.plantId,
        invoiceNumber: `AP-${p.grnNumber}`,
        supplierId,
        poId: p.poId,
        grnId: p.grnId,
        sourceGrnId: p.grnId, // ← the idempotency key
        totalAmount: total,
        taxAmount: tax,
        status: 'PENDING',
        matchStatus: 'UNMATCHED',
        lines: p.lines ?? [],
        createdBy: ctx.userId,
      })
      // Consumer-side idempotency: a retried event is a no-op.
      .onConflictDoNothing({ target: [apInvoices.tenantId, apInvoices.sourceGrnId] });
  });
}

let registered = false;

/** Register all AP outbox consumers. Idempotent (safe to call twice). */
export function registerApOutboxConsumers(): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler('GRN_POSTED', createApInvoiceFromGrn);
  console.log('[outbox] AP consumer registered: GRN_POSTED → AP invoice');
}

// Re-export for tests / manual replay tooling.
export { createApInvoiceFromGrn };
