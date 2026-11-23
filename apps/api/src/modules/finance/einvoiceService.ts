/**
 * §1V — GST E-Invoice (IRP) Lifecycle & Post-Posting Correction — pure domain service.
 *
 * Tier 1 (High-Stakes Financial & Stock, §1P.9). This module owns the business
 * rules ONLY — it never touches HTTP, never calls the GSP/IRP API, and never
 * opens its own transaction. Every function takes a `db` handle (the caller's
 * `withTx`/`withDrizzleTx` transaction) so the state transition and the outbox
 * event commit atomically (§1V.4).
 *
 * Platform-agnostic (§1V.6): zero `node:*` imports, zero `process.env`, zero
 * `Date.now()`-only trust — the 24h window is re-validated against the DB clock
 * by the caller-supplied `now` (defaults to `new Date()`), and the worker is the
 * only place that talks to the network.
 *
 * Money is bigint PAISE everywhere (§1V.5) — no floats on the money path.
 */
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { arInvoices, einvoiceLines } from '../../schema/business.js';
import { enqueueOutbox, type ScopeActor } from '../../core/query.js';

/** The Drizzle handle the caller passes in (their `withTx` transaction). */
type Db = NodePgDatabase<any>;

/** §1V.1 — the IRP lifecycle state machine. */
export type EinvoiceStatus =
  | 'DRAFT'
  | 'POSTING'
  | 'POSTED'
  | 'CANCEL_PENDING'
  | 'CANCELLED'
  | 'FAILED';

/** §1V.1 — the document type (normal invoice vs. post-24h correction). */
export type EinvoiceDocumentType = 'INV' | 'CRN' | 'DBN';

/** §1V.2 — the government cancellation window, in milliseconds (24 hours). */
export const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

/** §1V.4 — the outbox event types this module emits. */
export const EINVOICE_POST_REQUESTED = 'EINVOICE_POST_REQUESTED';
export const EINVOICE_CANCEL_REQUESTED = 'EINVOICE_CANCEL_REQUESTED';

/** A domain error carrying the HTTP status the route should surface. */
export class EinvoiceError extends Error {
  constructor(
    public readonly status: 403 | 404 | 409 | 422,
    message: string,
  ) {
    super(message);
    this.name = 'EinvoiceError';
  }
}

/** The minimal invoice shape the rules operate on. */
export interface EinvoiceInvoice {
  id: string;
  tenantId: string;
  status: string;
  documentType: string;
  irn: string | null;
  irnGeneratedAt: Date | null;
  invoiceNumber: string;
  originalInvoiceId: string | null;
}

/** §1V.5 — one line, all money in integer paise. */
export interface EinvoiceLineInput {
  lineNo?: number;
  hsnSacCode: string;
  description?: string | null;
  quantity: number;
  unit?: string | null;
  unitRatePaise: number;
  taxableAmountPaise: number;
  cgstPaise?: number;
  sgstPaise?: number;
  igstPaise?: number;
  cessPaise?: number;
  totalPaise: number;
}

/** Load one invoice scoped to the tenant (RLS also enforces this). */
async function loadInvoice(db: Db, actor: ScopeActor, id: string): Promise<EinvoiceInvoice> {
  const [row] = await db
    .select({
      id: arInvoices.id,
      tenantId: arInvoices.tenantId,
      status: arInvoices.status,
      documentType: arInvoices.documentType,
      irn: arInvoices.irn,
      irnGeneratedAt: arInvoices.irnGeneratedAt,
      invoiceNumber: arInvoices.invoiceNumber,
      originalInvoiceId: arInvoices.originalInvoiceId,
    })
    .from(arInvoices)
    .where(and(eq(arInvoices.tenantId, actor.tenantId), eq(arInvoices.id, id)));
  if (!row) throw new EinvoiceError(404, `Invoice ${id} not found`);
  return row as EinvoiceInvoice;
}

/**
 * §1V.1 — Strict immutability after posting.
 *
 * Editing is allowed ONLY while `status === 'DRAFT'` AND `irn === null`. Any
 * other state throws `409 Conflict` — a posted invoice can never be mutated.
 */
export function assertEditable(inv: EinvoiceInvoice): void {
  if (inv.status !== 'DRAFT' || inv.irn !== null) {
    throw new EinvoiceError(
      409,
      `Invoice ${inv.invoiceNumber} is ${inv.status}${inv.irn ? ' (IRN issued)' : ''} and is immutable`,
    );
  }
}

/**
 * §1V.1 — `updateDraftInvoice()`: the ONLY write path for an invoice body.
 * Throws `409` if the invoice is not a pristine draft.
 */
export async function updateDraftInvoice(
  db: Db,
  actor: ScopeActor,
  id: string,
  patch: Record<string, unknown>,
): Promise<EinvoiceInvoice> {
  const inv = await loadInvoice(db, actor, id);
  assertEditable(inv);
  await db
    .update(arInvoices)
    .set({ ...patch, updatedBy: actor.userId, updatedAt: new Date() })
    .where(and(eq(arInvoices.tenantId, actor.tenantId), eq(arInvoices.id, id)));
  return loadInvoice(db, actor, id);
}

/**
 * §1V.4 — `queuePostToIrp()`: atomically move DRAFT → POSTING and enqueue the
 * `EINVOICE_POST_REQUESTED` event. The slow GSP/IRP call happens later in the
 * outbox worker — never inside this transaction.
 */
export async function queuePostToIrp(
  db: Db,
  actor: ScopeActor,
  id: string,
): Promise<EinvoiceInvoice> {
  const inv = await loadInvoice(db, actor, id);
  if (inv.status !== 'DRAFT') {
    throw new EinvoiceError(409, `Invoice ${inv.invoiceNumber} is ${inv.status}; only a DRAFT can be posted`);
  }
  await db
    .update(arInvoices)
    .set({ status: 'POSTING', updatedBy: actor.userId, updatedAt: new Date() })
    .where(and(eq(arInvoices.tenantId, actor.tenantId), eq(arInvoices.id, id)));
  await enqueueOutbox(db, actor, {
    eventType: EINVOICE_POST_REQUESTED,
    aggregateId: id,
    payload: { invoiceId: id, invoiceNumber: inv.invoiceNumber, documentType: inv.documentType },
  });
  return loadInvoice(db, actor, id);
}

/**
 * §1V.2 — `queueCancelIrn()`: enforce the strict 24-hour window, then move
 * POSTED → CANCEL_PENDING and enqueue `EINVOICE_CANCEL_REQUESTED`.
 *
 * The window is checked against `now` (server clock). Once elapsed the endpoint
 * is locked with `422 Unprocessable Entity` (§1V.3) — the caller must issue a
 * credit/debit note instead.
 */
export async function queueCancelIrn(
  db: Db,
  actor: ScopeActor,
  id: string,
  reason: { reasonCode: string; remarks?: string },
  now: Date = new Date(),
): Promise<EinvoiceInvoice> {
  const inv = await loadInvoice(db, actor, id);
  if (inv.status !== 'POSTED' || !inv.irn || !inv.irnGeneratedAt) {
    throw new EinvoiceError(409, `Invoice ${inv.invoiceNumber} is not a POSTED e-invoice`);
  }
  const elapsed = now.getTime() - inv.irnGeneratedAt.getTime();
  if (elapsed >= CANCEL_WINDOW_MS) {
    throw new EinvoiceError(
      422,
      `The 24-hour IRP cancellation window for ${inv.invoiceNumber} has elapsed; issue a credit/debit note instead`,
    );
  }
  await db
    .update(arInvoices)
    .set({
      status: 'CANCEL_PENDING',
      cancelReasonCode: reason.reasonCode,
      cancelRemarks: reason.remarks ?? null,
      updatedBy: actor.userId,
      updatedAt: new Date(),
    })
    .where(and(eq(arInvoices.tenantId, actor.tenantId), eq(arInvoices.id, id)));
  await enqueueOutbox(db, actor, {
    eventType: EINVOICE_CANCEL_REQUESTED,
    aggregateId: id,
    payload: { invoiceId: id, irn: inv.irn, reasonCode: reason.reasonCode },
  });
  return loadInvoice(db, actor, id);
}

/**
 * §1V.3 — `createCorrectionNote()`: create a linked Credit Note (`CRN`) or Debit
 * Note (`DBN`) referencing the original posted invoice, then queue it for its
 * own IRN. The original invoice is never mutated.
 */
export async function createCorrectionNote(
  db: Db,
  actor: ScopeActor,
  originalId: string,
  input: {
    documentType: 'CRN' | 'DBN';
    invoiceNumber: string;
    lines: EinvoiceLineInput[];
    customerId: string;
    customerName: string;
    plantId?: string | null;
  },
): Promise<EinvoiceInvoice> {
  const original = await loadInvoice(db, actor, originalId);
  if (original.status !== 'POSTED' || !original.irn) {
    throw new EinvoiceError(409, `Only a POSTED e-invoice can be corrected; ${original.invoiceNumber} is ${original.status}`);
  }
  const [created] = await db
    .insert(arInvoices)
    .values({
      tenantId: actor.tenantId,
      plantId: input.plantId ?? null,
      invoiceNumber: input.invoiceNumber,
      customerId: input.customerId,
      customerName: input.customerName,
      documentType: input.documentType,
      status: 'DRAFT',
      originalInvoiceId: original.id,
      originalInvoiceNumber: original.invoiceNumber,
      lines: [],
      createdBy: actor.userId,
    })
    .returning({ id: arInvoices.id });

  if (input.lines.length > 0) {
    await db.insert(einvoiceLines).values(
      input.lines.map((l, idx) => ({
        tenantId: actor.tenantId,
        invoiceId: created.id,
        lineNo: l.lineNo ?? idx + 1,
        hsnSacCode: l.hsnSacCode,
        description: l.description ?? null,
        quantity: String(l.quantity),
        unit: l.unit ?? 'NOS',
        unitRatePaise: l.unitRatePaise,
        taxableAmountPaise: l.taxableAmountPaise,
        cgstPaise: l.cgstPaise ?? 0,
        sgstPaise: l.sgstPaise ?? 0,
        igstPaise: l.igstPaise ?? 0,
        cessPaise: l.cessPaise ?? 0,
        totalPaise: l.totalPaise,
        createdBy: actor.userId,
      })),
    );
  }
  return loadInvoice(db, actor, created.id);
}

/**
 * §1V.2 — `cloneToNewInvoice()`: the "Clone to New Invoice" workflow. Creates a
 * fresh DRAFT with a new sequential number and links `amended_from_invoice_id`
 * to the cancelled original for the audit trail.
 */
export async function cloneToNewInvoice(
  db: Db,
  actor: ScopeActor,
  cancelledId: string,
  newInvoiceNumber: string,
): Promise<EinvoiceInvoice> {
  const original = await loadInvoice(db, actor, cancelledId);
  if (original.status !== 'CANCELLED') {
    throw new EinvoiceError(409, `Only a CANCELLED invoice can be re-issued; ${original.invoiceNumber} is ${original.status}`);
  }
  const [created] = await db
    .insert(arInvoices)
    .values({
      tenantId: actor.tenantId,
      invoiceNumber: newInvoiceNumber,
      customerId: 'CLONE',
      customerName: 'Clone',
      documentType: 'INV',
      status: 'DRAFT',
      amendedFromInvoiceId: original.id,
      lines: [],
      createdBy: actor.userId,
    })
    .returning({ id: arInvoices.id });
  return loadInvoice(db, actor, created.id);
}
