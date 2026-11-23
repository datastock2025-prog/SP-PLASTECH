/**
 * §1V.4 — GST E-Invoice (IRP) outbox worker handler (Tier 1 reliability).
 *
 * Consumes the two events the domain service emits:
 *   - `EINVOICE_POST_REQUESTED`   → call the GSP/IRP API, store irn/ack/qr.
 *   - `EINVOICE_CANCEL_REQUESTED` → call the GSP/IRP cancel API, mark CANCELLED.
 *
 * WHY AN OUTBOX HANDLER (not an inline call): the GSP/IRP API is slow and can
 * fail. Calling it inside the user's request would block the browser and risk a
 * half-committed state. Instead the domain service commits the state transition
 * + the event atomically (§1V.4), and this worker performs the network call with
 * the outbox's exponential-backoff retries.
 *
 * Platform-agnostic (§1V.6): Web-Standard `fetch` only — zero `node:*` imports,
 * zero `process.env`. The GSP endpoint + credentials are read from the runtime
 * config passed in at registration time.
 *
 * Idempotent: the UPDATE is guarded by `status = 'POSTING'` (post) /
 * `status = 'CANCEL_PENDING'` (cancel), so a redelivered event is a no-op once
 * the row has already advanced.
 */
import { and, eq } from 'drizzle-orm';
import { withDrizzleTx } from '../database.js';
import { arInvoices } from '../schema/business.js';
import { registerOutboxHandler, type OutboxEventRow } from './outboxWorker.js';
import { EINVOICE_CANCEL_REQUESTED, EINVOICE_POST_REQUESTED } from '../modules/finance/einvoiceService.js';
import { getBreaker } from '../core/resilience/circuitBreaker.js';

/** Runtime config for the GSP/IRP adapter (injected at registration). */
export interface IrpConfig {
  /** Base URL of the GSP/IRP endpoint (e.g. the NIC sandbox or a GSP proxy). */
  baseUrl: string;
  /** Bearer token / API key for the GSP. */
  apiKey: string;
  /** Injectable fetch (defaults to the global Web-Standard `fetch`). */
  fetchImpl?: typeof fetch;
  /** Per-call timeout in ms (a hung socket must not stall the worker). Default 15s. */
  timeoutMs?: number;
}

/**
 * §1V.4 — one shared circuit breaker for the IRP/GSP endpoint. When the GSP is
 * down, calls fail FAST with `CircuitOpenError` instead of waiting on a socket
 * timeout; the outbox then backs off cleanly and the row stays `PENDING` for a
 * later sweep. The breaker is process-wide (keyed by name) so every e-invoice
 * call shares the same failure state.
 */
const irpBreaker = getBreaker('irp-gsp', { failureThreshold: 5, resetTimeoutMs: 30_000 });

/** Run a fetch with an AbortSignal timeout (Web-Standard, no `node:*`). */
async function fetchWithTimeout(
  doFetch: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await doFetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface PostPayload {
  invoiceId: string;
  invoiceNumber: string;
  documentType: string;
}

interface CancelPayload {
  invoiceId: string;
  irn: string;
  reasonCode: string;
}

interface IrpPostResponse {
  irn: string;
  ackNo: string;
  ackDate: string;
  signedQrCode: string;
}

/**
 * POST the invoice to the IRP and return the acknowledgement.
 *
 * §1V.4 — routed through the shared circuit breaker + a per-call timeout. The
 * `Idempotency-Key` header is the invoice id, so a retried POST (after a
 * timeout where the IRP actually succeeded) is de-duplicated by the GSP.
 */
async function callIrpPost(cfg: IrpConfig, payload: PostPayload): Promise<IrpPostResponse> {
  const doFetch = cfg.fetchImpl ?? fetch;
  const timeoutMs = cfg.timeoutMs ?? 15_000;
  return irpBreaker.execute(async () => {
    const res = await fetchWithTimeout(
      doFetch,
      `${cfg.baseUrl}/eicore/v1.03/Invoice`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'Idempotency-Key': payload.invoiceId,
        },
        body: JSON.stringify({ docType: payload.documentType, docNo: payload.invoiceNumber }),
      },
      timeoutMs,
    );
    if (!res.ok) {
      throw new Error(`IRP post failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as IrpPostResponse;
  });
}

/**
 * POST the cancellation to the IRP.
 *
 * §1V.4 — routed through the shared circuit breaker + a per-call timeout. The
 * `Idempotency-Key` header is the IRN, so a retried cancel is de-duplicated.
 */
async function callIrpCancel(cfg: IrpConfig, payload: CancelPayload): Promise<void> {
  const doFetch = cfg.fetchImpl ?? fetch;
  const timeoutMs = cfg.timeoutMs ?? 15_000;
  await irpBreaker.execute(async () => {
    const res = await fetchWithTimeout(
      doFetch,
      `${cfg.baseUrl}/eicore/v1.03/Invoice/Cancel`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'Idempotency-Key': payload.irn,
        },
        body: JSON.stringify({ irn: payload.irn, CnlRsn: payload.reasonCode }),
      },
      timeoutMs,
    );
    if (!res.ok) {
      throw new Error(`IRP cancel failed: ${res.status} ${await res.text()}`);
    }
  });
}

/** Handle `EINVOICE_POST_REQUESTED`: POST to the IRP, store the acknowledgement. */
export async function handleEinvoicePost(cfg: IrpConfig, event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as PostPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };
  const ack = await callIrpPost(cfg, p);
  await withDrizzleTx(ctx, async (db) => {
    await db
      .update(arInvoices)
      .set({
        status: 'POSTED',
        irn: ack.irn,
        ackNo: ack.ackNo,
        ackDate: new Date(ack.ackDate),
        irnGeneratedAt: new Date(),
        signedQrCode: ack.signedQrCode,
        qrCode: ack.signedQrCode,
        updatedBy: ctx.userId,
        updatedAt: new Date(),
      })
      // Idempotency: only advance a row still in POSTING (a redelivery is a no-op).
      .where(and(eq(arInvoices.tenantId, event.tenantId), eq(arInvoices.id, p.invoiceId), eq(arInvoices.status, 'POSTING')));
  });
}

/** Handle `EINVOICE_CANCEL_REQUESTED`: cancel at the IRP, mark CANCELLED. */
export async function handleEinvoiceCancel(cfg: IrpConfig, event: OutboxEventRow): Promise<void> {
  const p = event.payload as unknown as CancelPayload;
  const ctx = { tenantId: event.tenantId, userId: 'system:outbox-worker' };
  await callIrpCancel(cfg, p);
  await withDrizzleTx(ctx, async (db) => {
    await db
      .update(arInvoices)
      .set({ status: 'CANCELLED', updatedBy: ctx.userId, updatedAt: new Date() })
      .where(
        and(
          eq(arInvoices.tenantId, event.tenantId),
          eq(arInvoices.id, p.invoiceId),
          eq(arInvoices.status, 'CANCEL_PENDING'),
        ),
      );
  });
}

let registered = false;

/** Register the e-invoice outbox consumers. Idempotent (safe to call twice). */
export function registerEinvoiceOutboxConsumers(cfg: IrpConfig): void {
  if (registered) return;
  registered = true;
  registerOutboxHandler(EINVOICE_POST_REQUESTED, (e) => handleEinvoicePost(cfg, e));
  registerOutboxHandler(EINVOICE_CANCEL_REQUESTED, (e) => handleEinvoiceCancel(cfg, e));
  console.log('[outbox] e-invoice consumer registered: EINVOICE_POST_REQUESTED / EINVOICE_CANCEL_REQUESTED → IRP');
}
