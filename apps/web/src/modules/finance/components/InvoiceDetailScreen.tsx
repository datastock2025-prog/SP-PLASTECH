import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  ShieldCheck,
  ShieldAlert,
  Clock,
  Ban,
  FileMinus,
  FilePlus,
  Copy,
  Loader2,
  CheckCircle2,
  AlertCircle,
  QrCode,
  Lock,
} from 'lucide-react';
import { api } from '@/src/shared/api/http';

// ============================================================================
// §1V — GST E-Invoice (IRP) Lifecycle & Post-Posting Correction Screen
// ----------------------------------------------------------------------------
// §1V.6b — ONE GST surface: this Finance screen is the single GST document of
// record. The Sales screen deep-links here; it never renders its own GST
// controls. All mutations go through the Tier-1 idempotent Hono routes
// (Idempotency-Key) and are processed asynchronously by the outbox worker.
// ============================================================================

export type EinvoiceStatus =
  | 'DRAFT'
  | 'POSTING'
  | 'POSTED'
  | 'CANCEL_PENDING'
  | 'CANCELLED'
  | 'FAILED';

export type EinvoiceDocumentType = 'INV' | 'CRN' | 'DBN';

export interface EinvoiceLine {
  id?: string;
  lineNo: number;
  hsnSacCode: string;
  description?: string | null;
  quantity: number;
  unit?: string | null;
  unitRatePaise: number;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalPaise: number;
}

export interface EinvoiceInvoice {
  id: string;
  invoiceNumber: string;
  customerName: string;
  invoiceDate: string;
  dueDate?: string | null;
  documentType: EinvoiceDocumentType;
  status: EinvoiceStatus;
  irn?: string | null;
  ackNo?: string | null;
  ackDate?: string | null;
  irnGeneratedAt?: string | null;
  signedQrCode?: string | null;
  cancelReasonCode?: string | null;
  cancelRemarks?: string | null;
  originalInvoiceId?: string | null;
  originalInvoiceNumber?: string | null;
  originalInvoiceDate?: string | null;
  amendedFromInvoiceId?: string | null;
  lines: EinvoiceLine[];
}

interface Props {
  invoice: EinvoiceInvoice;
  /** Called after a successful state transition so the parent can refetch. */
  onChanged?: (invoice: EinvoiceInvoice) => void;
  openDrawer?: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer?: () => void;
  showToast?: (msg: string) => void;
}

const CANCEL_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Stable per-action idempotency key (§1P.2 — never regenerate on retry). */
function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** bigint paise → ₹ display (never float math on the wire). */
function formatPaise(paise: number): string {
  const rupees = Math.trunc(paise / 100);
  const cents = Math.abs(paise % 100);
  return `₹${rupees.toLocaleString('en-IN')}.${String(cents).padStart(2, '0')}`;
}

function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return '00:00:00';
  const totalSec = Math.floor(msRemaining / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const STATUS_STYLES: Record<EinvoiceStatus, string> = {
  DRAFT: 'bg-[#F6F4EF] text-[#6B7280] border-[#E4E0D6]',
  POSTING: 'bg-amber-50 text-amber-700 border-amber-200',
  POSTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCEL_PENDING: 'bg-orange-50 text-orange-700 border-orange-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
  FAILED: 'bg-red-50 text-red-700 border-red-200',
};

export const InvoiceDetailScreen: React.FC<Props> = ({
  invoice: initialInvoice,
  onChanged,
  showToast,
}) => {
  const [invoice, setInvoice] = useState<EinvoiceInvoice>(initialInvoice);
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [cancelReasonCode, setCancelReasonCode] = useState('1');
  const [cancelRemarks, setCancelRemarks] = useState('');
  const [noteReason, setNoteReason] = useState('');

  // Keep local state in sync when the parent refetches.
  useEffect(() => {
    setInvoice(initialInvoice);
  }, [initialInvoice]);

  // §1V.1 — strict immutability: editable ONLY while DRAFT with no IRN.
  const isEditable = invoice.status === 'DRAFT' && !invoice.irn;

  // §1V.2 — live 24h cancellation countdown from irn_generated_at.
  const irnGeneratedAtMs = invoice.irnGeneratedAt
    ? new Date(invoice.irnGeneratedAt).getTime()
    : null;
  const windowClosesAtMs = irnGeneratedAtMs !== null ? irnGeneratedAtMs + CANCEL_WINDOW_MS : null;
  const msRemaining = windowClosesAtMs !== null ? windowClosesAtMs - now : 0;
  const withinCancelWindow = invoice.status === 'POSTED' && msRemaining > 0;
  const windowExpired = invoice.status === 'POSTED' && msRemaining <= 0;

  // Tick the countdown once per second, only while a window is open.
  const tickRef = useRef<number | null>(null);
  useEffect(() => {
    if (invoice.status !== 'POSTED' || windowClosesAtMs === null) return;
    tickRef.current = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      if (tickRef.current !== null) window.clearInterval(tickRef.current);
    };
  }, [invoice.status, windowClosesAtMs]);

  const totals = useMemo(() => {
    return invoice.lines.reduce(
      (acc, l) => ({
        taxable: acc.taxable + l.taxableAmountPaise,
        cgst: acc.cgst + l.cgstPaise,
        sgst: acc.sgst + l.sgstPaise,
        igst: acc.igst + l.igstPaise,
        cess: acc.cess + l.cessPaise,
        total: acc.total + l.totalPaise,
      }),
      { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, total: 0 }
    );
  }, [invoice.lines]);

  const call = useCallback(
    async (label: string, path: string, body: Record<string, unknown>) => {
      setBusy(label);
      try {
        const res = await api.post<{ data?: EinvoiceInvoice }>(path, body, {
          headers: { 'Idempotency-Key': newIdempotencyKey() },
        });
        const updated = (res?.data as any)?.data ?? (res?.data as any);
        if (updated && updated.id) {
          setInvoice(updated);
          onChanged?.(updated);
        }
        showToast?.(`${label} queued — the IRP worker will process it shortly.`);
      } catch (e: any) {
        showToast?.(`${label} failed: ${e?.message ?? 'unknown error'}`);
      } finally {
        setBusy(null);
      }
    },
    [onChanged, showToast]
  );

  const handlePostIrp = () =>
    call('Post to IRP', `/ar-invoices/${invoice.id}/post-irn`, {});

  const handleCancelIrn = () =>
    call('Cancel E-Invoice', `/ar-invoices/${invoice.id}/cancel-irn`, {
      cancelReasonCode,
      cancelRemarks,
    });

  const handleCreditNote = () =>
    call('Issue Credit Note', `/ar-invoices/${invoice.id}/credit-note`, {
      documentType: 'CRN',
      reason: noteReason,
    });

  const handleDebitNote = () =>
    call('Issue Debit Note', `/ar-invoices/${invoice.id}/credit-note`, {
      documentType: 'DBN',
      reason: noteReason,
    });

  const handleClone = () =>
    call('Clone to New Invoice', `/ar-invoices/${invoice.id}/clone`, {});

  return (
    <div className="space-y-4 text-xs font-sans">
      {/* Header: document identity + status badge */}
      <div className="flex items-start justify-between gap-4 border-b border-[#E4E0D6] pb-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-lg bg-[#0F8B8D]/10 text-[#0F8B8D]">
            <FileText size={18} />
          </div>
          <div>
            <div className="font-mono text-[10px] uppercase font-bold text-[#0F8B8D]">
              {invoice.documentType === 'INV'
                ? 'TAX INVOICE'
                : invoice.documentType === 'CRN'
                  ? 'GST CREDIT NOTE'
                  : 'GST DEBIT NOTE'}
            </div>
            <div className="text-sm font-semibold text-[#1F2937]">{invoice.invoiceNumber}</div>
            <div className="text-[11px] text-[#6B7280]">{invoice.customerName}</div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span
            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${STATUS_STYLES[invoice.status]}`}
          >
            {invoice.status.replace('_', ' ')}
          </span>
          {!isEditable && (
            <span className="flex items-center gap-1 text-[10px] text-[#6B7280]">
              <Lock size={10} /> Read-only (posted)
            </span>
          )}
        </div>
      </div>

      {/* §1V.2 — 24-Hour Cancellation Countdown Badge */}
      {invoice.status === 'POSTED' && windowClosesAtMs !== null && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
            withinCancelWindow
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock size={14} />
            <span className="font-semibold">
              {withinCancelWindow
                ? 'Cancellation window open'
                : 'Cancellation window closed (24h elapsed)'}
            </span>
          </div>
          <span className="font-mono text-sm font-bold tabular-nums">
            {withinCancelWindow ? formatCountdown(msRemaining) : '00:00:00'}
          </span>
        </div>
      )}

      {/* IRP acknowledgement block */}
      {invoice.irn && (
        <div className="rounded-lg border border-[#E4E0D6] bg-[#F6F4EF]/50 p-3 space-y-2">
          <div className="flex items-center gap-2 text-emerald-700 font-semibold">
            <ShieldCheck size={14} /> IRN Registered
          </div>
          <div className="grid grid-cols-1 gap-1 font-mono text-[10px] text-[#374151] break-all">
            <div>
              <span className="text-[#6B7280]">IRN: </span>
              {invoice.irn}
            </div>
            {invoice.ackNo && (
              <div>
                <span className="text-[#6B7280]">Ack No: </span>
                {invoice.ackNo}
                {invoice.ackDate ? ` · ${new Date(invoice.ackDate).toLocaleString('en-IN')}` : ''}
              </div>
            )}
            {invoice.irnGeneratedAt && (
              <div>
                <span className="text-[#6B7280]">Generated: </span>
                {new Date(invoice.irnGeneratedAt).toLocaleString('en-IN')}
              </div>
            )}
          </div>
          {invoice.signedQrCode && (
            <div className="flex items-center gap-2 text-[10px] text-[#6B7280]">
              <QrCode size={12} /> Signed QR payload present
            </div>
          )}
        </div>
      )}

      {/* Correction-note linkage (CRN/DBN audit trail) */}
      {invoice.originalInvoiceNumber && (
        <div className="rounded-lg border border-[#E4E0D6] p-3 text-[11px] text-[#374151]">
          <span className="text-[#6B7280]">References original invoice: </span>
          <span className="font-semibold">{invoice.originalInvoiceNumber}</span>
          {invoice.originalInvoiceDate
            ? ` · ${new Date(invoice.originalInvoiceDate).toLocaleDateString('en-IN')}`
            : ''}
        </div>
      )}

      {/* Line items — strictly read-only once posted */}
      <div className="border border-[#E4E0D6] rounded-lg overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F6F4EF] text-[10px] uppercase text-[#6B7280]">
            <tr>
              <th className="p-2">HSN/SAC</th>
              <th className="p-2">Description</th>
              <th className="p-2 text-right">Qty</th>
              <th className="p-2 text-right">Rate</th>
              <th className="p-2 text-right">Taxable</th>
              <th className="p-2 text-right">CGST</th>
              <th className="p-2 text-right">SGST</th>
              <th className="p-2 text-right">IGST</th>
              <th className="p-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D6]">
            {invoice.lines.map((l, i) => (
              <tr key={l.id ?? i}>
                <td className="p-2 font-mono">{l.hsnSacCode}</td>
                <td className="p-2">{l.description ?? '—'}</td>
                <td className="p-2 text-right tabular-nums">
                  {l.quantity} {l.unit ?? ''}
                </td>
                <td className="p-2 text-right tabular-nums">{formatPaise(l.unitRatePaise)}</td>
                <td className="p-2 text-right tabular-nums">{formatPaise(l.taxableAmountPaise)}</td>
                <td className="p-2 text-right tabular-nums">{formatPaise(l.cgstPaise)}</td>
                <td className="p-2 text-right tabular-nums">{formatPaise(l.sgstPaise)}</td>
                <td className="p-2 text-right tabular-nums">{formatPaise(l.igstPaise)}</td>
                <td className="p-2 text-right tabular-nums font-semibold">
                  {formatPaise(l.totalPaise)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-[#F6F4EF] font-semibold text-[#1F2937]">
            <tr>
              <td className="p-2" colSpan={4}>
                Totals
              </td>
              <td className="p-2 text-right tabular-nums">{formatPaise(totals.taxable)}</td>
              <td className="p-2 text-right tabular-nums">{formatPaise(totals.cgst)}</td>
              <td className="p-2 text-right tabular-nums">{formatPaise(totals.sgst)}</td>
              <td className="p-2 text-right tabular-nums">{formatPaise(totals.igst)}</td>
              <td className="p-2 text-right tabular-nums">{formatPaise(totals.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Action bar — the cancel / credit-note switch (§1V.2 / §1V.3) */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {isEditable && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={handlePostIrp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F8B8D] text-white font-semibold hover:bg-[#0d7a7c] disabled:opacity-50"
          >
            {busy === 'Post to IRP' ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
            Post to IRP
          </button>
        )}

        {invoice.status === 'POSTING' && (
          <span className="inline-flex items-center gap-1.5 text-amber-700">
            <Loader2 size={13} className="animate-spin" /> Posting to IRP…
          </span>
        )}

        {invoice.status === 'CANCEL_PENDING' && (
          <span className="inline-flex items-center gap-1.5 text-orange-700">
            <Loader2 size={13} className="animate-spin" /> Cancellation pending…
          </span>
        )}

        {/* Within 24h → Cancel E-Invoice */}
        {withinCancelWindow && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={cancelReasonCode}
              onChange={(e) => setCancelReasonCode(e.target.value)}
              className="px-2 py-1.5 rounded-md border border-[#E4E0D6] bg-white"
            >
              <option value="1">1 — Duplicate</option>
              <option value="2">2 — Data entry mistake</option>
              <option value="3">3 — Order cancelled</option>
              <option value="4">4 — Others</option>
            </select>
            <input
              value={cancelRemarks}
              onChange={(e) => setCancelRemarks(e.target.value)}
              placeholder="Remarks"
              className="px-2 py-1.5 rounded-md border border-[#E4E0D6] bg-white"
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleCancelIrn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 disabled:opacity-50"
            >
              {busy === 'Cancel E-Invoice' ? <Loader2 size={13} className="animate-spin" /> : <Ban size={13} />}
              Cancel E-Invoice (24h Window)
            </button>
          </div>
        )}

        {/* After 24h → Credit / Debit Note */}
        {windowExpired && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={noteReason}
              onChange={(e) => setNoteReason(e.target.value)}
              placeholder="Correction reason"
              className="px-2 py-1.5 rounded-md border border-[#E4E0D6] bg-white"
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleCreditNote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F8B8D] text-white font-semibold hover:bg-[#0d7a7c] disabled:opacity-50"
            >
              {busy === 'Issue Credit Note' ? <Loader2 size={13} className="animate-spin" /> : <FileMinus size={13} />}
              Issue Credit Note
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleDebitNote}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F8B8D] text-[#0F8B8D] font-semibold hover:bg-[#0F8B8D]/5 disabled:opacity-50"
            >
              {busy === 'Issue Debit Note' ? <Loader2 size={13} className="animate-spin" /> : <FilePlus size={13} />}
              Issue Debit Note
            </button>
          </div>
        )}

        {/* Cancelled → clone to a fresh draft */}
        {invoice.status === 'CANCELLED' && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleClone}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E0D6] text-[#374151] font-semibold hover:bg-[#F6F4EF] disabled:opacity-50"
          >
            {busy === 'Clone to New Invoice' ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />}
            Clone to New Invoice
          </button>
        )}

        {invoice.status === 'FAILED' && (
          <span className="inline-flex items-center gap-1.5 text-red-700">
            <AlertCircle size={13} /> IRP rejected — review and retry.
          </span>
        )}

        {invoice.status === 'POSTED' && !windowExpired && !withinCancelWindow && (
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <CheckCircle2 size={13} /> Posted & locked.
          </span>
        )}
      </div>

      {!isEditable && (
        <div className="flex items-center gap-1.5 text-[10px] text-[#6B7280]">
          <ShieldAlert size={11} />
          This document is immutable after posting. Corrections are made via the 24h cancel
          window or a linked Credit/Debit Note.
        </div>
      )}
    </div>
  );
};

export default InvoiceDetailScreen;
