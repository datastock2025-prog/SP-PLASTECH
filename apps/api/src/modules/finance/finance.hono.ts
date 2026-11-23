/**
 * Finance module — native chained Hono sub-app (§1G Rule #16.1).
 *
 * Migrated from the legacy Express-style `financeRoutes(r)` + `financeReportsRoutes(r)`
 * composition. Chaining `.get().post()...` is what lets `hc<AppType>` infer route
 * types on the frontend, which the legacy `createRouter` composition could not.
 *
 * Preserved verbatim:
 *  - 5 resource route groups with all their aliases (gl_accounts, journal_entries,
 *    journal_lines, ap_invoices, ar_invoices)
 *  - 4 custom actions with all aliases: post / reverse journal entry,
 *    3-way match AP invoice, approve AP invoice (auto-posts a balanced JE)
 *  - 4 reports endpoints: catalog / execute / export / seed
 *  - `ensureDefaultAccount` helper (standard GL accounts 5000 / 1400 / 2000)
 */
import { Hono } from 'hono';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { withDrizzleTx, schema } from '../../database.js';
import { AppError } from '../../core/errors.js';
import { csvCell, xmlCell, type ReportRow } from '../../core/csv.js';
import { writeAudit } from '../../core/audit.js';
import { enqueueOutbox } from '../../core/query.js';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import { idempotencyMiddleware } from '../../middleware/idempotency.js';
import {
  EinvoiceError,
  createCorrectionNote,
  queueCancelIrn,
  queuePostToIrp,
  updateDraftInvoice,
} from './einvoiceService.js';
import * as zod from '../../schema/zod.js';
import { fiscalYearFrom } from './ensureAccount.js';
import type { Auth } from '../identity/auth.js';
import type { Actor } from '../../middleware/auth.js';

const NO_STORE = 'no-store, no-cache, must-revalidate';

const tx = <T>(a: Actor, fn: (db: any, client: any) => Promise<T>, readOnly = false) =>
  withDrizzleTx({ tenantId: a.tenantId, userId: a.userId }, fn as any, { readOnly }) as Promise<T>;

const guard = (action: 'read' | 'create' | 'update' | 'delete', subject: string) =>
  async (c: any, next: any) => {
    const a = c.get('actor') as Actor | undefined;
    if (!a?.ability.can(action as any, subject as any)) {
      throw new AppError(403, 'FORBIDDEN', `You are not permitted to ${action} ${subject}`);
    }
    await next();
  };

// ---------------------------------------------------------------------------
// Helper: ensure standard default GL accounts exist for a tenant
// ---------------------------------------------------------------------------
async function ensureDefaultAccount(
  tx: any,
  tenantId: string,
  plantId: string | null,
  code: string,
  name: string,
  type: string,
) {
  const [existing] = await tx
    .select({
      id: schema.glAccounts.id,
      account_code: schema.glAccounts.accountCode,
      account_type: schema.glAccounts.accountType,
      current_balance: schema.glAccounts.currentBalance,
    })
    .from(schema.glAccounts)
    .where(and(
      eq(schema.glAccounts.accountCode, code),
      eq(schema.glAccounts.tenantId, tenantId),
      isNull(schema.glAccounts.deletedAt),
    ));
  if (existing) return existing;

  const [ins] = await tx
    .insert(schema.glAccounts)
    .values({
      tenantId,
      plantId,
      accountCode: code,
      accountName: name,
      accountType: type,
      isPostable: true,
      isActive: true,
      currency: 'INR',
      openingBalance: '0',
      currentBalance: '0',
      version: 1,
    })
    .returning({
      id: schema.glAccounts.id,
      account_code: schema.glAccounts.accountCode,
      account_type: schema.glAccounts.accountType,
      current_balance: schema.glAccounts.currentBalance,
    });
  return ins;
}

// ---------------------------------------------------------------------------
// Custom actions sub-app: post / reverse JE, match / approve AP invoice
// ---------------------------------------------------------------------------
function buildFinanceActionsApp() {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  // Post Journal Entry (double-entry balance validation & GL posting)
  const handlePostJournalEntry = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');

    const posted = await tx(a, async (db: any, ctx: any) => {
      const [je] = await db
        .select()
        .from(schema.journalEntries)
        .where(and(
          sql`(${schema.journalEntries.id}::text = ${id} OR ${schema.journalEntries.jeNumber} = ${id})`,
          eq(schema.journalEntries.tenantId, a.tenantId),
          isNull(schema.journalEntries.deletedAt),
        ))
        .for('update');
      if (!je) throw new AppError(404, 'NOT_FOUND', 'Journal entry not found');
      if (je.status === 'POSTED') return je;

      const dbLines = await db
        .select({
          id: schema.journalLines.id,
          line_no: schema.journalLines.lineNo,
          account_id: schema.journalLines.accountId,
          account_code: schema.journalLines.accountCode,
          account_name: schema.journalLines.accountName,
          debit_amount: schema.journalLines.debitAmount,
          credit_amount: schema.journalLines.creditAmount,
          description: schema.journalLines.description,
        })
        .from(schema.journalLines)
        .where(and(
          eq(schema.journalLines.jeId, je.id),
          eq(schema.journalLines.tenantId, a.tenantId),
          isNull(schema.journalLines.deletedAt),
        ))
        .orderBy(schema.journalLines.lineNo);

      const linesToProcess = [...dbLines];
      if (linesToProcess.length === 0 && Array.isArray(je.lines) && je.lines.length > 0) {
        for (let i = 0; i < je.lines.length; i++) {
          const l: any = je.lines[i];
          const lineNo = l.line_no ?? l.lineNo ?? (i + 1);
          const accCode = String(l.account_code ?? l.accountCode ?? '').trim();
          const accName = l.account_name ?? l.accountName ?? null;
          const accId = l.account_id ?? l.accountId ?? null;
          // B2-005: never coerce money through parseFloat (float drift). Keep the
          // raw decimal string; the exact-paise validator below rejects anything
          // that is not a clean decimal.
          const dr = String(l.debit_amount ?? l.debitAmount ?? l.debit ?? 0);
          const cr = String(l.credit_amount ?? l.creditAmount ?? l.credit ?? 0);
          const desc = l.description ?? null;

          const [insLine] = await db
            .insert(schema.journalLines)
            .values({
              tenantId: a.tenantId,
              plantId: je.plantId,
              jeId: je.id,
              lineNo,
              accountId: accId,
              accountCode: accCode,
              accountName: accName,
              debitAmount: dr,
              creditAmount: cr,
              description: desc,
              version: 1,
            })
            .returning({
              id: schema.journalLines.id,
              line_no: schema.journalLines.lineNo,
              account_id: schema.journalLines.accountId,
              account_code: schema.journalLines.accountCode,
              account_name: schema.journalLines.accountName,
              debit_amount: schema.journalLines.debitAmount,
              credit_amount: schema.journalLines.creditAmount,
              description: schema.journalLines.description,
            });
          linesToProcess.push(insLine);
        }
      }

      if (linesToProcess.length === 0) {
        throw new AppError(422, 'UNBALANCED_JOURNAL_ENTRY', 'Journal entry must contain at least two balanced lines');
      }

      // B2-002 (§1V.5): exact financial arithmetic. All money is summed as integer
      // paise (bigint) — never floating point — so a journal can never be posted
      // with a rounding drift that silently unbalances the ledger.
      const toPaise = (v: unknown): bigint => {
        const s = String(v ?? 0).trim();
        if (!/^-?\d+(\.\d+)?$/.test(s)) {
          throw new AppError(422, 'INVALID_AMOUNT', `Invalid monetary amount: ${s}`);
        }
        const neg = s.startsWith('-');
        const [intPart, fracPart = ''] = (neg ? s.slice(1) : s).split('.');
        const frac = (fracPart + '00').slice(0, 2);
        const paise = BigInt(intPart) * 100n + BigInt(frac);
        return neg ? -paise : paise;
      };

      let totalDebitPaise = 0n;
      let totalCreditPaise = 0n;
      for (const line of linesToProcess) {
        totalDebitPaise += toPaise(line.debit_amount ?? 0);
        totalCreditPaise += toPaise(line.credit_amount ?? 0);
      }

      if (totalDebitPaise <= 0n || totalCreditPaise <= 0n || totalDebitPaise !== totalCreditPaise) {
        const fmt = (p: bigint) => `${p / 100n}.${(p % 100n < 0n ? -p % 100n : p % 100n).toString().padStart(2, '0')}`;
        throw new AppError(
          422,
          'UNBALANCED_JOURNAL_ENTRY',
          `Unbalanced journal entry: Total Debit (${fmt(totalDebitPaise)}) must equal Total Credit (${fmt(totalCreditPaise)}) and be greater than zero.`,
        );
      }

      const totalDebit = Number(totalDebitPaise) / 100;
      const totalCredit = Number(totalCreditPaise) / 100;

      for (const line of linesToProcess) {
        const accCode = line.account_code;
        const accId = line.account_id;
        const drPaise = toPaise(line.debit_amount ?? 0);
        const crPaise = toPaise(line.credit_amount ?? 0);

        let accRow: any = null;
        if (accId) {
          const [row] = await db
            .select({
              id: schema.glAccounts.id,
              account_code: schema.glAccounts.accountCode,
              account_type: schema.glAccounts.accountType,
              current_balance: schema.glAccounts.currentBalance,
            })
            .from(schema.glAccounts)
            .where(and(
              eq(schema.glAccounts.id, accId),
              eq(schema.glAccounts.tenantId, a.tenantId),
              isNull(schema.glAccounts.deletedAt),
            ))
            .for('update');
          accRow = row;
        }
        if (!accRow && accCode) {
          const [row] = await db
            .select({
              id: schema.glAccounts.id,
              account_code: schema.glAccounts.accountCode,
              account_type: schema.glAccounts.accountType,
              current_balance: schema.glAccounts.currentBalance,
            })
            .from(schema.glAccounts)
            .where(and(
              eq(schema.glAccounts.accountCode, accCode),
              eq(schema.glAccounts.tenantId, a.tenantId),
              isNull(schema.glAccounts.deletedAt),
            ))
            .for('update');
          accRow = row;
        }

        if (accRow) {
          const accType = String(accRow.account_type || '').toUpperCase();
          const isDebitNormal = accType === 'ASSET' || accType === 'EXPENSE' || accType === 'CONTRA_LIABILITY';
          // B2-002 (§1V.5): exact integer-paise delta, converted to a decimal
          // string only at the DB boundary — no floating-point drift.
          const deltaPaise = isDebitNormal ? (drPaise - crPaise) : (crPaise - drPaise);
          const balanceDelta = `${deltaPaise / 100n}.${(deltaPaise % 100n < 0n ? -deltaPaise % 100n : deltaPaise % 100n).toString().padStart(2, '0')}`;

          await db
            .update(schema.glAccounts)
            .set({
              currentBalance: sql`${schema.glAccounts.currentBalance} + ${balanceDelta}`,
              updatedAt: new Date(),
              version: sql`${schema.glAccounts.version} + 1`,
            })
            .where(and(eq(schema.glAccounts.id, accRow.id), eq(schema.glAccounts.tenantId, a.tenantId)));
        }
      }

      const [updatedJe] = await db
        .update(schema.journalEntries)
        .set({
          status: 'POSTED',
          totalDebit: String(totalDebit),
          totalCredit: String(totalCredit),
          version: sql`${schema.journalEntries.version} + 1`,
          updatedAt: new Date(),
          updatedBy: a.userId,
        })
        .where(and(eq(schema.journalEntries.id, je.id), eq(schema.journalEntries.tenantId, a.tenantId)))
        .returning();

      await writeAudit(ctx, {
        tenantId: a.tenantId,
        entityType: 'journal_entries',
        entityId: String(je.id),
        action: 'APPROVE',
        performedBy: a.userId,
        newValues: updatedJe,
        ip: a.ip,
      });

      // §1P.3 — Transactional Outbox: emit JOURNAL_POSTED in the SAME transaction
      // as the status flip + GL balance updates. Analytics consumes it to refresh
      // the reporting materialized views. A rolled-back posting never emits one.
      await enqueueOutbox(db, a, {
        eventType: 'JOURNAL_POSTED',
        aggregateId: String(je.id),
        payload: {
          journalEntryId: String(je.id),
          jeNumber: updatedJe?.jeNumber ?? je.jeNumber ?? null,
          jeType: updatedJe?.jeType ?? je.jeType ?? null,
          jeDate: updatedJe?.jeDate ?? je.jeDate ?? null,
          period: updatedJe?.period ?? je.period ?? null,
          fiscalYear: updatedJe?.fiscalYear ?? je.fiscalYear ?? null,
          totalDebit,
          totalCredit,
          plantId: updatedJe?.plantId ?? je.plantId ?? a.activePlantId ?? null,
          lines: linesToProcess.map((l: any) => ({
            lineNo: l.line_no ?? l.lineNo ?? null,
            accountCode: l.account_code ?? l.accountCode ?? null,
            accountName: l.account_name ?? l.accountName ?? null,
            debitAmount: Number(l.debit_amount ?? l.debitAmount ?? 0),
            creditAmount: Number(l.credit_amount ?? l.creditAmount ?? 0),
          })),
        },
      });

      return updatedJe;
    });

    return c.json({ data: posted });
  };

  // Reverse Journal Entry
  const handleReverseJournalEntry = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');

    const reversed = await tx(a, async (db: any) => {
      const [je] = await db
        .select()
        .from(schema.journalEntries)
        .where(and(
          sql`(${schema.journalEntries.id}::text = ${id} OR ${schema.journalEntries.jeNumber} = ${id})`,
          eq(schema.journalEntries.tenantId, a.tenantId),
          isNull(schema.journalEntries.deletedAt),
        ))
        .for('update');
      if (!je) throw new AppError(404, 'NOT_FOUND', 'Journal entry not found');
      if (je.status !== 'POSTED') {
        throw new AppError(400, 'INVALID_STATUS', 'Only POSTED journal entries can be reversed');
      }

      const lines = await db
        .select({
          id: schema.journalLines.id,
          account_id: schema.journalLines.accountId,
          account_code: schema.journalLines.accountCode,
          debit_amount: schema.journalLines.debitAmount,
          credit_amount: schema.journalLines.creditAmount,
        })
        .from(schema.journalLines)
        .where(and(
          eq(schema.journalLines.jeId, je.id),
          eq(schema.journalLines.tenantId, a.tenantId),
          isNull(schema.journalLines.deletedAt),
        ));

      for (const line of lines) {
        const accCode = line.account_code;
        const accId = line.account_id;
        const dr = parseFloat(String(line.debit_amount ?? 0));
        const cr = parseFloat(String(line.credit_amount ?? 0));

        let accRow: any = null;
        if (accId) {
          const [row] = await db
            .select({
              id: schema.glAccounts.id,
              account_code: schema.glAccounts.accountCode,
              account_type: schema.glAccounts.accountType,
            })
            .from(schema.glAccounts)
            .where(and(
              eq(schema.glAccounts.id, accId),
              eq(schema.glAccounts.tenantId, a.tenantId),
              isNull(schema.glAccounts.deletedAt),
            ))
            .for('update');
          accRow = row;
        }
        if (!accRow && accCode) {
          const [row] = await db
            .select({
              id: schema.glAccounts.id,
              account_code: schema.glAccounts.accountCode,
              account_type: schema.glAccounts.accountType,
            })
            .from(schema.glAccounts)
            .where(and(
              eq(schema.glAccounts.accountCode, accCode),
              eq(schema.glAccounts.tenantId, a.tenantId),
              isNull(schema.glAccounts.deletedAt),
            ))
            .for('update');
          accRow = row;
        }

        if (accRow) {
          const accType = String(accRow.account_type || '').toUpperCase();
          const isDebitNormal = accType === 'ASSET' || accType === 'EXPENSE' || accType === 'CONTRA_LIABILITY';
          const balanceDelta = isDebitNormal ? (dr - cr) : (cr - dr);

          await db
            .update(schema.glAccounts)
            .set({
              currentBalance: sql`${schema.glAccounts.currentBalance} - ${balanceDelta}`,
              updatedAt: new Date(),
              version: sql`${schema.glAccounts.version} + 1`,
            })
            .where(and(eq(schema.glAccounts.id, accRow.id), eq(schema.glAccounts.tenantId, a.tenantId)));
        }
      }

      const [updatedJe] = await db
        .update(schema.journalEntries)
        .set({
          status: 'REVERSED',
          version: sql`${schema.journalEntries.version} + 1`,
          updatedAt: new Date(),
          updatedBy: a.userId,
        })
        .where(and(eq(schema.journalEntries.id, je.id), eq(schema.journalEntries.tenantId, a.tenantId)))
        .returning();

      // §1P.3 — Transactional Outbox: emit JOURNAL_REVERSED in the SAME transaction
      // as the GL balance reversal + status flip. Analytics consumes it to DELETE the
      // stale `analytics_gl_facts` row, so a reversed posting never lingers in the
      // reporting facts (previously the JOURNAL_POSTED fact was never corrected).
      await enqueueOutbox(db, a, {
        eventType: 'JOURNAL_REVERSED',
        aggregateId: String(je.id),
        payload: {
          journalEntryId: String(je.id),
          jeNumber: updatedJe?.jeNumber ?? je.jeNumber ?? null,
          plantId: updatedJe?.plantId ?? je.plantId ?? a.activePlantId ?? null,
        },
      });

      return updatedJe;
    });

    return c.json({ data: reversed });
  };

  // 3-Way Match AP Invoice (Invoice vs PO vs GRN)
  const handleMatchApInvoice = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');

    const matched = await tx(a, async (db: any) => {
      const [inv] = await db
        .select()
        .from(schema.apInvoices)
        .where(and(
          sql`(${schema.apInvoices.id}::text = ${id} OR ${schema.apInvoices.invoiceNumber} = ${id})`,
          eq(schema.apInvoices.tenantId, a.tenantId),
          isNull(schema.apInvoices.deletedAt),
        ))
        .for('update');
      const invRow = inv as any;
      if (!invRow) throw new AppError(404, 'NOT_FOUND', 'AP invoice not found');

      let po: any = null;
      if (invRow.poId) {
        const [poRow] = await db
          .select({
            id: schema.purchaseOrders.id,
            po_number: schema.purchaseOrders.poNumber,
            total_amount: schema.purchaseOrders.totalAmount,
            items: schema.purchaseOrders.items,
          })
          .from(schema.purchaseOrders)
          .where(and(
            sql`(${schema.purchaseOrders.id}::text = ${invRow.poId} OR ${schema.purchaseOrders.poNumber} = ${invRow.poId})`,
            eq(schema.purchaseOrders.tenantId, a.tenantId),
            isNull(schema.purchaseOrders.deletedAt),
          ));
        po = poRow;
      }

      let grn: any = null;
      if (invRow.grnId) {
        const [grnRow] = await db
          .select({
            id: schema.goodsReceiptNotes.id,
            grn_number: schema.goodsReceiptNotes.grnNumber,
            total_amount: schema.goodsReceiptNotes.totalAmount,
            lines: schema.goodsReceiptNotes.lines,
          })
          .from(schema.goodsReceiptNotes)
          .where(and(
            sql`(${schema.goodsReceiptNotes.id}::text = ${invRow.grnId} OR ${schema.goodsReceiptNotes.grnNumber} = ${invRow.grnId})`,
            eq(schema.goodsReceiptNotes.tenantId, a.tenantId),
            isNull(schema.goodsReceiptNotes.deletedAt),
          ));
        grn = grnRow;
      }

      let matchStatus = 'MATCHED';
      const notes: string[] = [];

      if (!po && !grn) {
        matchStatus = 'UNMATCHED';
        notes.push('No linked PO or GRN found for 3-way matching.');
      } else {
        const invLines = Array.isArray(invRow.lines) ? invRow.lines : [];
        const poItems = po && Array.isArray(po.items) ? po.items : [];
        const grnLines = grn && Array.isArray(grn.lines) ? grn.lines : [];

        if (po) {
          const invTotal = parseFloat(String(invRow.totalAmount ?? 0));
          const poTotal = parseFloat(String(po.total_amount ?? 0));

          for (const invLine of invLines) {
            const itemCode = invLine.item_code ?? invLine.itemCode;
            const unitPrice = parseFloat(String(invLine.unit_price ?? invLine.unitPrice ?? 0));
            const poItem = poItems.find((p: any) => (p.item_code ?? p.itemCode) === itemCode);
            if (poItem) {
              const poPrice = parseFloat(String(poItem.unit_price ?? poItem.unitPrice ?? 0));
              if (unitPrice > poPrice + 0.01) {
                matchStatus = 'PRICE_VARIANCE';
                notes.push(`Price variance on item ${itemCode}: Invoice price ${unitPrice} > PO price ${poPrice}`);
              }
            }
          }

          if (invLines.length === 0 && invTotal > poTotal + 0.01) {
            matchStatus = 'PRICE_VARIANCE';
            notes.push(`Invoice total (${invTotal}) exceeds PO total (${poTotal})`);
          }
        }

        if (grn && matchStatus !== 'PRICE_VARIANCE') {
          for (const invLine of invLines) {
            const itemCode = invLine.item_code ?? invLine.itemCode;
            const qty = parseFloat(String(invLine.quantity ?? invLine.invoice_qty ?? invLine.invoiceQty ?? 0));
            const grnLine = grnLines.find((g: any) => (g.item_code ?? g.itemCode) === itemCode);
            if (grnLine) {
              const acceptedQty = parseFloat(String(grnLine.accepted_qty ?? grnLine.acceptedQty ?? grnLine.quantity ?? 0));
              if (qty > acceptedQty + 0.001) {
                matchStatus = 'QTY_VARIANCE';
                notes.push(`Quantity variance on item ${itemCode}: Invoiced qty ${qty} > GRN accepted qty ${acceptedQty}`);
              }
            }
          }
        }

        if (notes.length === 0) {
          notes.push('3-Way Match verified successfully: Invoice prices and quantities align with PO and GRN.');
        }
      }

      const matchNotes = notes.join('; ');
      const [updatedInv] = await db
        .update(schema.apInvoices)
        .set({
          matchStatus,
          matchNotes,
          version: sql`${schema.apInvoices.version} + 1`,
          updatedAt: new Date(),
          updatedBy: a.userId,
        })
        .where(and(eq(schema.apInvoices.id, invRow.id), eq(schema.apInvoices.tenantId, a.tenantId)))
        .returning();

      return updatedInv;
    });

    return c.json({ data: matched });
  };

  // Approve AP Invoice & auto-post balanced double-entry JE
  const handleApproveApInvoice = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');

    const result = await tx(a, async (db: any, ctx: any) => {
      const [inv] = await db
        .select()
        .from(schema.apInvoices)
        .where(and(
          sql`(${schema.apInvoices.id}::text = ${id} OR ${schema.apInvoices.invoiceNumber} = ${id})`,
          eq(schema.apInvoices.tenantId, a.tenantId),
          isNull(schema.apInvoices.deletedAt),
        ))
        .for('update');
      const invRow = inv as any;
      if (!invRow) throw new AppError(404, 'NOT_FOUND', 'AP invoice not found');

      const totalAmount = parseFloat(String(invRow.totalAmount ?? 0));
      const taxAmount = parseFloat(String(invRow.taxAmount ?? 0));
      const netAmount = Math.max(0, Math.round((totalAmount - taxAmount) * 100) / 100);
      const jeNumber = `JE-AP-${invRow.invoiceNumber}`;

      // Idempotency guard: check for an existing JE BEFORE flipping the invoice
      // status. The row is already locked FOR UPDATE above, so a concurrent
      // approval of the same invoice serialises here — the second caller sees
      // the JE the first one committed and returns it without re-posting.
      const [existingJe] = await db
        .select({
          id: schema.journalEntries.id,
          je_number: schema.journalEntries.jeNumber,
          status: schema.journalEntries.status,
          total_debit: schema.journalEntries.totalDebit,
          total_credit: schema.journalEntries.totalCredit,
        })
        .from(schema.journalEntries)
        .where(and(
          or(eq(schema.journalEntries.referenceNumber, invRow.invoiceNumber), eq(schema.journalEntries.jeNumber, jeNumber)),
          eq(schema.journalEntries.tenantId, a.tenantId),
          isNull(schema.journalEntries.deletedAt),
        ));

      if (existingJe) {
        return { invoice: invRow, journalEntry: existingJe };
      }

      const [approvedInv] = await db
        .update(schema.apInvoices)
        .set({
          status: 'APPROVED',
          version: sql`${schema.apInvoices.version} + 1`,
          updatedAt: new Date(),
          updatedBy: a.userId,
        })
        .where(and(eq(schema.apInvoices.id, invRow.id), eq(schema.apInvoices.tenantId, a.tenantId)))
        .returning();

      const expAcc = await ensureDefaultAccount(db, a.tenantId, invRow.plantId, '5000', 'Material Purchase Expense', 'EXPENSE');
      const taxAcc = await ensureDefaultAccount(db, a.tenantId, invRow.plantId, '1400', 'Input Tax Credit (GST)', 'ASSET');
      const apAcc = await ensureDefaultAccount(db, a.tenantId, invRow.plantId, '2000', 'Accounts Payable', 'LIABILITY');

      const lines: any[] = [];
      let lineIdx = 1;

      lines.push({
        line_no: lineIdx++,
        account_id: expAcc.id,
        account_code: expAcc.account_code,
        account_name: 'Material Purchase Expense',
        debit_amount: netAmount,
        credit_amount: 0,
        description: `Expense for Invoice ${invRow.invoiceNumber}`,
      });

      if (taxAmount > 0) {
        lines.push({
          line_no: lineIdx++,
          account_id: taxAcc.id,
          account_code: taxAcc.account_code,
          account_name: 'Input Tax Credit (GST)',
          debit_amount: taxAmount,
          credit_amount: 0,
          description: `Tax on Invoice ${invRow.invoiceNumber}`,
        });
      }

      lines.push({
        line_no: lineIdx++,
        account_id: apAcc.id,
        account_code: apAcc.account_code,
        account_name: 'Accounts Payable',
        debit_amount: 0,
        credit_amount: totalAmount,
        description: `Payable for Invoice ${invRow.invoiceNumber}`,
      });

      const [createdJe] = await db
        .insert(schema.journalEntries)
        .values({
          tenantId: a.tenantId,
          plantId: invRow.plantId,
          jeNumber,
          jeDate: new Date(),
          fiscalYear: fiscalYearFrom(),
          jeType: 'AUTO_FROM_INVOICE',
          status: 'POSTED',
          referenceType: 'AP_INVOICE',
          referenceId: invRow.id,
          referenceNumber: invRow.invoiceNumber,
          description: `Automated double-entry posting for AP Invoice ${invRow.invoiceNumber}`,
          totalDebit: String(totalAmount),
          totalCredit: String(totalAmount),
          lines,
          version: 1,
          createdBy: a.userId,
          updatedBy: a.userId,
        })
        // Defense-in-depth: the partial unique index
        // journal_entries_reference_number_uq ON (tenant_id, reference_number)
        // WHERE reference_number IS NOT NULL makes a duplicate posting a no-op
        // even if two approvals slip past the FOR UPDATE guard.
        .onConflictDoNothing({ target: [schema.journalEntries.tenantId, schema.journalEntries.referenceNumber] })
        .returning();

      if (!createdJe) {
        // A concurrent approval already posted this invoice's JE — return it.
        const [raced] = await db
          .select({
            id: schema.journalEntries.id,
            je_number: schema.journalEntries.jeNumber,
            status: schema.journalEntries.status,
            total_debit: schema.journalEntries.totalDebit,
            total_credit: schema.journalEntries.totalCredit,
          })
          .from(schema.journalEntries)
          .where(and(
            eq(schema.journalEntries.referenceNumber, invRow.invoiceNumber),
            eq(schema.journalEntries.tenantId, a.tenantId),
            isNull(schema.journalEntries.deletedAt),
          ));
        return { invoice: approvedInv, journalEntry: raced };
      }

      for (const l of lines) {
        await db.insert(schema.journalLines).values({
          tenantId: a.tenantId,
          plantId: invRow.plantId,
          jeId: createdJe.id,
          lineNo: l.line_no,
          accountId: l.account_id,
          accountCode: l.account_code,
          accountName: l.account_name,
          debitAmount: String(l.debit_amount),
          creditAmount: String(l.credit_amount),
          description: l.description,
          version: 1,
          createdBy: a.userId,
          updatedBy: a.userId,
        });
      }

      await db
        .update(schema.glAccounts)
        .set({
          currentBalance: sql`${schema.glAccounts.currentBalance} + ${netAmount}`,
          version: sql`${schema.glAccounts.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.glAccounts.id, expAcc.id), eq(schema.glAccounts.tenantId, a.tenantId)));

      if (taxAmount > 0) {
        await db
          .update(schema.glAccounts)
          .set({
            currentBalance: sql`${schema.glAccounts.currentBalance} + ${taxAmount}`,
            version: sql`${schema.glAccounts.version} + 1`,
            updatedAt: new Date(),
          })
          .where(and(eq(schema.glAccounts.id, taxAcc.id), eq(schema.glAccounts.tenantId, a.tenantId)));
      }

      await db
        .update(schema.glAccounts)
        .set({
          currentBalance: sql`${schema.glAccounts.currentBalance} + ${totalAmount}`,
          version: sql`${schema.glAccounts.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.glAccounts.id, apAcc.id), eq(schema.glAccounts.tenantId, a.tenantId)));

      await writeAudit(ctx, {
        tenantId: a.tenantId,
        entityType: 'ap_invoices',
        entityId: String(invRow.id),
        action: 'APPROVE',
        performedBy: a.userId,
        newValues: approvedInv,
        ip: a.ip,
      });

      return { invoice: approvedInv, journalEntry: createdJe };
    });

    return c.json({ data: result });
  };

  // -------------------------------------------------------------------------
  // §1V — GST E-Invoice (IRP) lifecycle actions (Tier 1).
  // Every handler runs the pure domain service inside ONE transaction, so the
  // state transition + the outbox event commit atomically (§1V.4). The slow
  // GSP/IRP call happens later in the outbox worker — never here.
  // -------------------------------------------------------------------------
  const handleUpdateDraft = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    try {
      const row = await tx(a, (db) => updateDraftInvoice(db, a, id, body));
      return c.json(row);
    } catch (e) {
      if (e instanceof EinvoiceError) throw new AppError(e.status, 'EINVOICE_IMMUTABLE', e.message);
      throw e;
    }
  };

  const handlePostIrp = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');
    try {
      const row = await tx(a, (db) => queuePostToIrp(db, a, id));
      return c.json(row, 202);
    } catch (e) {
      if (e instanceof EinvoiceError) throw new AppError(e.status, 'EINVOICE_POST_REJECTED', e.message);
      throw e;
    }
  };

  const handleCancelIrp = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    try {
      const row = await tx(a, (db) =>
        queueCancelIrn(db, a, id, {
          reasonCode: String(body?.reasonCode ?? body?.reason_code ?? '1'),
          remarks: body?.remarks,
        }),
      );
      return c.json(row, 202);
    } catch (e) {
      if (e instanceof EinvoiceError) throw new AppError(e.status, 'EINVOICE_CANCEL_REJECTED', e.message);
      throw e;
    }
  };

  const handleCreditNote = async (c: any) => {
    const a = c.get('actor') as Actor;
    const id = c.req.param('id');
    const body = await c.req.json().catch(() => ({}));
    try {
      const row = await tx(a, (db) =>
        createCorrectionNote(db, a, id, {
          documentType: body?.documentType === 'DBN' ? 'DBN' : 'CRN',
          invoiceNumber: String(body?.invoiceNumber ?? ''),
          customerId: String(body?.customerId ?? ''),
          customerName: String(body?.customerName ?? ''),
          plantId: body?.plantId ?? null,
          lines: Array.isArray(body?.lines) ? body.lines : [],
        }),
      );
      return c.json(row, 201);
    } catch (e) {
      if (e instanceof EinvoiceError) throw new AppError(e.status, 'EINVOICE_CORRECTION_REJECTED', e.message);
      throw e;
    }
  };

  return app
    .post('/journal-entries/:id/post', guard('update', 'Finance'), handlePostJournalEntry)
    .post('/journal_entries/:id/post', guard('update', 'Finance'), handlePostJournalEntry)
    .post('/finance/journal-entries/:id/post', guard('update', 'Finance'), handlePostJournalEntry)
    .post('/journal-entries/:id/reverse', guard('update', 'Finance'), handleReverseJournalEntry)
    .post('/journal_entries/:id/reverse', guard('update', 'Finance'), handleReverseJournalEntry)
    .post('/finance/journal-entries/:id/reverse', guard('update', 'Finance'), handleReverseJournalEntry)
    // §1N fix #7 — these are state-mutating action routes (3-way match + approve,
    // which auto-posts a balanced JE). They carry no JSON body, so the fix is the
    // incoming-request idempotency middleware (§1P.2): a retried POST with the same
    // `Idempotency-Key` replays the cached response instead of double-matching /
    // double-posting. Passes through untouched when the header is absent.
    .post('/ap-invoices/:id/match', guard('update', 'Finance'), idempotencyMiddleware(), handleMatchApInvoice)
    .post('/ap_invoices/:id/match', guard('update', 'Finance'), idempotencyMiddleware(), handleMatchApInvoice)
    .post('/ap/:id/match', guard('update', 'Finance'), idempotencyMiddleware(), handleMatchApInvoice)
    .post('/finance/ap/:id/match', guard('update', 'Finance'), idempotencyMiddleware(), handleMatchApInvoice)
    .post('/ap-invoices/:id/approve', guard('update', 'Finance'), idempotencyMiddleware(), handleApproveApInvoice)
    .post('/ap_invoices/:id/approve', guard('update', 'Finance'), idempotencyMiddleware(), handleApproveApInvoice)
    .post('/ap/:id/approve', guard('update', 'Finance'), idempotencyMiddleware(), handleApproveApInvoice)
    .post('/finance/ap/:id/approve', guard('update', 'Finance'), idempotencyMiddleware(), handleApproveApInvoice)
    // §1V — GST E-Invoice (IRP) lifecycle. All three mutating actions require an
    // `Idempotency-Key` (§1V.4): a retried POST replays the cached response
    // instead of double-queueing an IRP call. The draft-edit route is guarded by
    // the domain service's immutability check (§1V.1).
    .patch('/ar-invoices/:id/einvoice', guard('update', 'Finance'), handleUpdateDraft)
    .patch('/ar_invoices/:id/einvoice', guard('update', 'Finance'), handleUpdateDraft)
    .post('/ar-invoices/:id/post-irn', guard('update', 'Finance'), idempotencyMiddleware(), handlePostIrp)
    .post('/ar_invoices/:id/post-irn', guard('update', 'Finance'), idempotencyMiddleware(), handlePostIrp)
    .post('/ar-invoices/:id/cancel-irn', guard('update', 'Finance'), idempotencyMiddleware(), handleCancelIrp)
    .post('/ar_invoices/:id/cancel-irn', guard('update', 'Finance'), idempotencyMiddleware(), handleCancelIrp)
    .post('/ar-invoices/:id/credit-note', guard('update', 'Finance'), idempotencyMiddleware(), handleCreditNote)
    .post('/ar_invoices/:id/credit-note', guard('update', 'Finance'), idempotencyMiddleware(), handleCreditNote);
}

// ---------------------------------------------------------------------------
// Reports sub-app: catalog / execute / export / seed
// ---------------------------------------------------------------------------
function buildFinanceReportsApp() {
  const app = new Hono<{ Variables: { actor: Actor } }>();

  const handleCatalog = async (c: any) => {
    const a = c.get('actor') as Actor;
    const category = c.req.query('category') as string | undefined;

    const reports = (await tx(a, async (db: any) =>
      db.select().from(schema.financeReports)
        .where(eq(schema.financeReports.tenantId, a.tenantId))
        .orderBy(schema.financeReports.category, schema.financeReports.reportName),
    )) as ReportRow[];

    const filtered = category ? reports.filter((r: ReportRow) => r.category === category) : reports;

    return c.json({
      data: filtered,
      meta: {
        total: reports.length,
        apCount: reports.filter((r: ReportRow) => r.category === 'AP').length,
        arCount: reports.filter((r: ReportRow) => r.category === 'AR' || r.category === 'GL' || r.category === 'TAX').length,
      },
    });
  };

  const handleExecute = async (c: any) => {
    const a = c.get('actor') as Actor;
    const body = (await c.req.json().catch(() => ({}))) as any;
    const { reportCode = 'RFAR110103T01', limit = 50, page = 1 } = body;
    const t0 = Date.now();

    const result = (await tx(a, async (db: any) => {
      if (reportCode.startsWith('RFAP') || reportCode.includes('Payable') || reportCode.includes('Purchase')) {
        const rows = await db.select().from(schema.apInvoices)
          .where(eq(schema.apInvoices.tenantId, a.tenantId))
          .limit(Number(limit))
          .orderBy(desc(schema.apInvoices.invoiceDate));
        const summary = {
          totalInvoices: rows.length,
          totalGrossAmount: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalAmount || 0), 0),
          totalTaxAmount: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.taxAmount || 0), 0),
          currency: 'INR (₹)',
        };
        return { rows, summary };
      } else if (reportCode.startsWith('RFGL') || reportCode.includes('Day Book') || reportCode.includes('Contra')) {
        const rows = await db.select().from(schema.journalEntries)
          .where(eq(schema.journalEntries.tenantId, a.tenantId))
          .limit(Number(limit))
          .orderBy(desc(schema.journalEntries.jeDate));
        const summary = {
          totalEntries: rows.length,
          totalDebit: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalDebit || 0), 0),
          totalCredit: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalCredit || 0), 0),
        };
        return { rows, summary };
      } else {
        const rows = await db.select().from(schema.arInvoices)
          .where(eq(schema.arInvoices.tenantId, a.tenantId))
          .limit(Number(limit))
          .orderBy(desc(schema.arInvoices.invoiceDate));
        const summary = {
          totalInvoices: rows.length,
          totalGrossAmount: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalAmount || 0), 0),
          totalTaxAmount: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.totalTaxAmount || 0), 0),
          totalBalanceDue: rows.reduce((acc: number, r: ReportRow) => acc + Number(r.balanceAmount || 0), 0),
          currency: 'INR (₹)',
        };
        return { rows, summary };
      }
    })) as { rows: ReportRow[]; summary: ReportRow };

    return c.json({
      data: result.rows,
      summary: result.summary,
      meta: {
        reportCode,
        page: Number(page),
        limit: Number(limit),
        total: result.rows.length,
        executionTimeMs: Date.now() - t0,
      },
    });
  };

  const handleExport = async (c: any) => {
    const body = (await c.req.json().catch(() => ({}))) as any;
    const { reportCode = 'RFAR110103T01', reportName = 'Financial Report', format = 'CSV', rows = [] } = body;

    if (format.toUpperCase() === 'CSV') {
      let csvContent = `Report: ${csvCell(reportName)} (${csvCell(reportCode)})\nGenerated On: ${new Date().toISOString()}\n\n`;
      if (rows.length > 0) {
        const headers = Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object');
        csvContent += headers.map(csvCell).join(',') + '\n';
        rows.forEach((r: ReportRow) => {
          const vals = headers.map((h) => csvCell(r[h]));
          csvContent += vals.join(',') + '\n';
        });
      }
      c.header('Content-Type', 'text/csv');
      c.header('Content-Disposition', `attachment; filename="${reportCode}.csv"`);
      return c.body(csvContent);
    } else if (format.toUpperCase() === 'DOC' || format.toUpperCase() === 'HTML') {
      const docHtml = `
        <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
        <head><title>${xmlCell(reportName)}</title><style>body{font-family:Arial,sans-serif;} table{border-collapse:collapse;width:100%;} th,td{border:1px solid #ccc;padding:6px;font-size:12px;}</style></head>
        <body>
          <h2>SP-PLASTECH ERP — ${xmlCell(reportName)}</h2>
          <p><strong>Code:</strong> ${xmlCell(reportCode)} | <strong>Generated:</strong> ${new Date().toISOString()}</p>
          <table>
            <thead><tr>${rows.length > 0 ? Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object').map((h) => `<th>${xmlCell(h)}</th>`).join('') : ''}</tr></thead>
            <tbody>${rows.map((r: ReportRow) => `<tr>${Object.keys(r).filter((k) => typeof r[k] !== 'object').map((k) => `<td>${xmlCell(r[k])}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </body>
        </html>
      `;
      c.header('Content-Type', 'application/msword');
      c.header('Content-Disposition', `attachment; filename="${reportCode}.doc"`);
      return c.body(docHtml);
    } else if (format.toUpperCase() === 'EXCEL' || format.toUpperCase() === 'XLS') {
      const headers = rows.length > 0 ? Object.keys(rows[0]).filter((k) => typeof rows[0][k] !== 'object') : [];
      const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
  <Style ss:ID="Header"><Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1" ss:Color="#0F172A"/></Style>
  <Style ss:ID="ColHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="DataCell"><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E2E8F0"/></Borders></Style>
 </Styles>
 <Worksheet ss:Name="Report">
  <Table>
   <Row><Cell ss:StyleID="Header"><Data ss:Type="String">SP-PLASTECH ERP — ${xmlCell(reportName)} [${xmlCell(reportCode)}]</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">Generated: ${new Date().toISOString()}</Data></Cell></Row>
   <Row ss:Index="4">
    ${headers.map((h) => `<Cell ss:StyleID="ColHeader"><Data ss:Type="String">${xmlCell(h)}</Data></Cell>`).join('')}
   </Row>
   ${rows.map((r: ReportRow) => `
   <Row>
    ${headers.map((h) => {
      const v = r[h] ?? '';
      const isNum = typeof v === 'number' || (!isNaN(Number(v)) && v !== '' && typeof v !== 'boolean');
      return `<Cell ss:StyleID="DataCell"><Data ss:Type="${isNum ? 'Number' : 'String'}">${isNum ? v : xmlCell(v)}</Data></Cell>`;
    }).join('')}
   </Row>`).join('')}
  </Table>
 </Worksheet>
</Workbook>`;
      c.header('Content-Type', 'application/vnd.ms-excel');
      c.header('Content-Disposition', `attachment; filename="${reportCode}.xls"`);
      return c.body(xml);
    }

    return c.json({ data: rows, meta: { reportCode, reportName, format } });
  };

  const handleSeed = async (c: any) => {
    const a = c.get('actor') as Actor;

    // B2-001 (Rule #14): this endpoint must never fabricate financial
    // transactions. It now seeds ONLY the report catalog (legitimate metadata)
    // and is hard-disabled in production unless explicitly opted in.
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
      throw new AppError(403, 'SEED_DISABLED', 'Demo seeding is disabled in production');
    }

    await tx(a, async (db: any) => {
      const catalogData = [
        { code: 'RFAP110201T01', name: 'Accounts Payable - By Supplier Group', category: 'AP', sub: 'Payables Ledger' },
        { code: 'RFAP110202T01', name: 'Accounts Payable Ledger', category: 'AP', sub: 'Payables Ledger' },
        { code: 'RFAP111301T01', name: 'AP Ageing - By Supplier Group (As On)', category: 'AP', sub: 'Aging Analysis' },
        { code: 'RFAP110111T01', name: 'Bills Payable (As On Date)', category: 'AP', sub: 'Bills Payable' },
        { code: 'RFAP110101T01', name: 'Bills Payable - By Supplier Group', category: 'AP', sub: 'Bills Payable' },
        { code: 'RFAP110103T01', name: 'Bills Payable Consolidated', category: 'AP', sub: 'Bills Payable' },
        { code: 'RFAP111901T01', name: 'Supplier Credit Notes', category: 'AP', sub: 'Notes & Adjustments' },
        { code: 'RFAP110701T01', name: 'Supplier Debit Notes', category: 'AP', sub: 'Notes & Adjustments' },
        { code: 'RFAP112701T01', name: 'GSTR-9 Inward Summary For HSN', category: 'AP', sub: 'GST Statutory' },
        { code: 'RFAP110801T01', name: 'Vendor Payments Register', category: 'AP', sub: 'Cash & Bank' },
        { code: 'RFAP111001T01', name: 'Purchase Journal List', category: 'AP', sub: 'Vouchers' },
        { code: 'RFAP110603T01', name: 'Purchase Report - By Item Class', category: 'AP', sub: 'Purchases' },
        { code: 'RFAP1106A07T01', name: 'Purchase Report - By Item Grade', category: 'AP', sub: 'Purchases' },
        { code: 'RFAP1106A06T04', name: 'Chronological Purchase Register', category: 'AP', sub: 'Purchases' },
        { code: 'RFAP112102T02', name: 'Purchase Tax Report (GST GSTR-2B)', category: 'AP', sub: 'GST Statutory' },
        { code: 'RFAP112104T01', name: 'Purchase Tax Report - By State POS', category: 'AP', sub: 'GST Statutory' },
        { code: 'RFAP112103T01', name: 'Purchase Tax Report - By Supplier', category: 'AP', sub: 'GST Statutory' },
        { code: 'RFAP112105T01', name: 'Purchase Tax Report - By Tax Slab', category: 'AP', sub: 'GST Statutory' },
        { code: 'RFAP111601T01', name: 'Supplier Statement Summary', category: 'AP', sub: 'Statements' },
        { code: 'RFAR110201T02', name: 'Accounts Receivable - By Customer Group', category: 'AR', sub: 'Receivables Ledger' },
        { code: 'RFAR110201T01', name: 'Accounts Receivable Ledger', category: 'AR', sub: 'Receivables Ledger' },
        { code: 'RFAR110301T01', name: 'AR Ageing - By Customer Group', category: 'AR', sub: 'Aging Analysis' },
        { code: 'RFAR110111T01', name: 'Bills Receivable (As On Date)', category: 'AR', sub: 'Bills Receivable' },
        { code: 'RFAR110101T02', name: 'Bills Receivable - By Customer Group', category: 'AR', sub: 'Bills Receivable' },
        { code: 'RFAR110103T01', name: 'Bills Receivable Consolidated', category: 'AR', sub: 'Bills Receivable' },
        { code: 'RFAR112001T01', name: 'Customer Credit & Debit Notes', category: 'AR', sub: 'Notes & Adjustments' },
        { code: 'RFAR1107A05T01', name: 'Credit Notes - By Customer & Item', category: 'AR', sub: 'Notes & Adjustments' },
        { code: 'RFAR110701T01', name: 'Customer Credit Notes Register', category: 'AR', sub: 'Notes & Adjustments' },
        { code: 'RFGL110801T01', name: 'Day Book (Tally Format)', category: 'GL', sub: 'General Ledger' },
        { code: 'RFAS160101T01', name: 'Standard Day Book Voucher Register', category: 'GL', sub: 'General Ledger' },
        { code: 'RFGL110501T01', name: 'GL Contra Transfer Book', category: 'GL', sub: 'General Ledger' },
        { code: 'RFGL110301T01', name: 'GL Payments Journal', category: 'GL', sub: 'General Ledger' },
        { code: 'RFGL110201T01', name: 'GL Receipts Journal', category: 'GL', sub: 'General Ledger' },
        { code: 'RFAR112702T01', name: 'GSTR-1 Summary For HSN (Table 12)', category: 'TAX', sub: 'GST Statutory' },
        { code: 'RFAR112701T01', name: 'GSTR-9 Annual Outward Summary For HSN', category: 'TAX', sub: 'GST Statutory' },
        { code: 'RFAR112201T01', name: 'Statutory GST Tax Invoice Layout', category: 'AR', sub: 'Invoices' },
        { code: 'RFGL110101T01', name: 'General Journal Entries Voucher Book', category: 'GL', sub: 'General Ledger' },
        { code: 'RFAR110901T02', name: 'Overdue Receivables & Dunning List', category: 'AR', sub: 'Credit & Risk' },
        { code: 'RFAR110801T01', name: 'Customer Receipts & Collection Register', category: 'AR', sub: 'Cash & Bank' },
        { code: 'RFAR110601T01', name: 'Sales Register - By Payment Type', category: 'AR', sub: 'Sales Analytics' },
        { code: 'RFAR110622T01', name: 'Sales Report - By Item Class & Process', category: 'AR', sub: 'Sales Analytics' },
        { code: 'RFAR110621T01', name: 'Sales Trend - By Monthly Breakdown', category: 'AR', sub: 'Sales Analytics' },
        { code: 'RFAR110604T01', name: 'Sales Report - By Customer Tier', category: 'AR', sub: 'Sales Analytics' },
        { code: 'RFAR1106A06T02', name: 'Granular Sales Register Line-by-Line', category: 'AR', sub: 'Sales Analytics' },
        { code: 'RFAR112102T01', name: 'Sales Tax Report (GSTR-1 Outward Register)', category: 'TAX', sub: 'GST Statutory' },
        { code: 'RFAR111101T01', name: 'Net Sales Turnover Analytics', category: 'AR', sub: 'Sales Analytics' },
        { code: 'RFAR111601T01', name: 'Customer Account Statement Summary', category: 'AR', sub: 'Statements' },
      ];

      for (const cat of catalogData) {
        await db.insert(schema.financeReports).values({
          tenantId: a.tenantId,
          reportCode: cat.code,
          reportName: cat.name,
          category: cat.category,
          subCategory: cat.sub,
          description: `Automated enterprise financial aggregation report for ${cat.name}.`,
          requiredFilters: ['dateFrom', 'dateTo', 'plantId'],
          availableFormats: ['PDF', 'EXCEL', 'CSV', 'DOC'],
          isActive: true,
        }).onConflictDoNothing();
      }

      // B2-001 (Rule #14): the fabricated AR/AP invoice loops that used to live
      // here were removed. This endpoint now seeds ONLY the report catalog
      // (legitimate metadata). Real transactions come from the live API/DB.
    });

    return c.json({ data: { status: 'OK', message: 'Seeded report catalog for all 56 financial reports.' } });
  };

  return app
    .get('/finance/reports/catalog', guard('read', 'Finance'), handleCatalog)
    .post('/finance/reports/execute', guard('read', 'Finance'), handleExecute)
    .post('/finance/reports/export', guard('read', 'Finance'), handleExport)
    .post('/finance/reports/seed', guard('create', 'Finance'), handleSeed);
}

// ---------------------------------------------------------------------------
// Root Finance sub-app
// ---------------------------------------------------------------------------
export function buildFinanceHonoApp(auth: Auth) {
  const glAccountConfig = {
    subject: 'Finance' as const,
    table: 'gl_accounts',
    columns: [
      'id', 'tenant_id', 'plant_id', 'account_code', 'account_name', 'account_type',
      'account_group', 'parent_account_id', 'is_postable', 'is_active', 'currency',
      'opening_balance', 'current_balance', 'version', 'created_by', 'updated_by',
      'created_at', 'updated_at',
    ],
    searchColumns: ['account_code', 'account_name', 'account_type', 'account_group'],
    filterColumns: ['account_code', 'account_name', 'account_type', 'account_group', 'is_active', 'is_postable', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'account_code', 'account_name', 'current_balance'],
    createSchema: zod.glAccountCreateSchema,
    updateSchema: zod.glAccountUpdateSchema,
  };

  const journalEntryConfig = {
    subject: 'Finance' as const,
    table: 'journal_entries',
    columns: [
      'id', 'tenant_id', 'plant_id', 'je_number', 'je_date', 'period', 'fiscal_year',
      'je_type', 'status', 'reference_type', 'reference_id', 'reference_number',
      'description', 'total_debit', 'total_credit', 'lines', 'version',
      'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['je_number', 'status', 'je_type', 'description', 'reference_number'],
    filterColumns: ['je_number', 'status', 'je_type', 'fiscal_year', 'period', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'je_number', 'je_date', 'total_debit'],
    createSchema: zod.journalEntryCreateSchema,
    updateSchema: zod.journalEntryUpdateSchema,
  };

  const journalLineConfig = {
    subject: 'Finance' as const,
    table: 'journal_lines',
    columns: [
      'id', 'tenant_id', 'plant_id', 'je_id', 'line_no', 'account_id', 'account_code',
      'account_name', 'debit_amount', 'credit_amount', 'description', 'version',
      'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['account_code', 'account_name', 'description'],
    filterColumns: ['je_id', 'account_id', 'account_code', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'line_no', 'debit_amount', 'credit_amount'],
    createSchema: zod.journalLineCreateSchema,
    updateSchema: zod.journalLineUpdateSchema,
  };

  const apInvoiceConfig = {
    subject: 'Finance' as const,
    table: 'ap_invoices',
    columns: [
      'id', 'tenant_id', 'plant_id', 'invoice_number', 'supplier_id', 'po_id', 'grn_id',
      'invoice_date', 'due_date', 'total_amount', 'tax_amount', 'status', 'match_status',
      'match_notes', 'lines', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['invoice_number', 'supplier_id', 'po_id', 'grn_id', 'status', 'match_status'],
    filterColumns: ['invoice_number', 'supplier_id', 'po_id', 'grn_id', 'status', 'match_status', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'invoice_number', 'invoice_date', 'due_date', 'total_amount'],
    createSchema: zod.apInvoiceCreateSchema,
    updateSchema: zod.apInvoiceUpdateSchema,
  };

  const arInvoiceConfig = {
    subject: 'Finance' as const,
    table: 'ar_invoices',
    columns: [
      'id', 'tenant_id', 'plant_id', 'invoice_number', 'customer_id', 'customer_name',
      'customer_group', 'customer_gstin', 'pos_state', 'so_id', 'dispatch_id',
      'invoice_date', 'due_date', 'payment_terms', 'payment_type', 'subtotal_amount',
      'cgst_amount', 'sgst_amount', 'igst_amount', 'total_tax_amount', 'total_amount',
      'paid_amount', 'pdc_amount', 'balance_amount', 'status', 'irn', 'qr_code',
      'lines', 'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['invoice_number', 'customer_id', 'customer_name', 'so_id', 'dispatch_id', 'status'],
    filterColumns: ['invoice_number', 'customer_id', 'customer_name', 'status', 'payment_type', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'invoice_number', 'invoice_date', 'due_date', 'total_amount', 'balance_amount'],
    createSchema: zod.arInvoiceCreateSchema,
    updateSchema: zod.arInvoiceUpdateSchema,
  };

  // §1P.8 — Payments & Receipts (Tier 1: money movement). The create hook emits
  // PAYMENT_RECEIVED in the SAME transaction as the receipt insert (via the
  // resource `beforeCreate` hook, which runs inside `withIdempotency`). Analytics
  // consumes it to project cash-in facts. A rolled-back receipt never emits one.
  const paymentReceiptConfig = {
    subject: 'Finance' as const,
    table: 'finance_payments_receipts',
    columns: [
      'id', 'tenant_id', 'plant_id', 'doc_number', 'doc_type', 'party_type', 'party_id',
      'party_name', 'party_group', 'bank_account', 'doc_date', 'amount', 'charges',
      'tds_amount', 'payment_mode', 'ref_number', 'status', 'notes', 'allocations',
      'version', 'created_by', 'updated_by', 'created_at', 'updated_at',
    ],
    searchColumns: ['doc_number', 'party_name', 'party_id', 'ref_number', 'status'],
    filterColumns: ['doc_number', 'doc_type', 'party_type', 'party_id', 'status', 'payment_mode', 'plant_id'],
    sortAllowlist: ['created_at', 'updated_at', 'doc_number', 'doc_date', 'amount'],
    createSchema: zod.paymentReceiptCreateSchema,
    updateSchema: zod.paymentReceiptUpdateSchema,
    beforeCreate: async (client: any, a: Actor, data: any, db: any) => {
      // Only a RECEIPT (money in from a customer) is a PAYMENT_RECEIVED event.
      // PAYMENT (money out to a supplier) and CONTRA (bank-to-bank) are not.
      if (String(data?.doc_type ?? data?.docType ?? '').toUpperCase() !== 'RECEIPT') return;
      await enqueueOutbox(db, a, {
        eventType: 'PAYMENT_RECEIVED',
        aggregateId: String(data?.doc_number ?? data?.docNumber ?? ''),
        payload: {
          docNumber: data?.doc_number ?? data?.docNumber ?? null,
          docType: 'RECEIPT',
          partyType: data?.party_type ?? data?.partyType ?? null,
          partyId: data?.party_id ?? data?.partyId ?? null,
          partyName: data?.party_name ?? data?.partyName ?? null,
          amount: Number(data?.amount ?? 0),
          charges: Number(data?.charges ?? 0),
          tdsAmount: Number(data?.tds_amount ?? data?.tdsAmount ?? 0),
          paymentMode: data?.payment_mode ?? data?.paymentMode ?? null,
          refNumber: data?.ref_number ?? data?.refNumber ?? null,
          docDate: data?.doc_date ?? data?.docDate ?? null,
          allocations: data?.allocations ?? [],
          plantId: a.activePlantId || (data?.plant_id ?? data?.plantId ?? null),
        },
      });
    },
  };

  return new Hono()
    .use('*', honoSession(auth))
    .route('/', buildFinanceReportsApp())
    .route('/', buildFinanceActionsApp())
    .route('/', registerResourceRoutesHono('/gl-accounts', glAccountConfig))
    .route('/', registerResourceRoutesHono('/gl_accounts', glAccountConfig))
    .route('/', registerResourceRoutesHono('/accounts', glAccountConfig))
    .route('/', registerResourceRoutesHono('/coa', glAccountConfig))
    .route('/', registerResourceRoutesHono('/finance/coa', glAccountConfig))
    .route('/', registerResourceRoutesHono('/journal-entries', journalEntryConfig))
    .route('/', registerResourceRoutesHono('/journal_entries', journalEntryConfig))
    .route('/', registerResourceRoutesHono('/finance/journal-entries', journalEntryConfig))
    .route('/', registerResourceRoutesHono('/journal-lines', journalLineConfig))
    .route('/', registerResourceRoutesHono('/journal_lines', journalLineConfig))
    .route('/', registerResourceRoutesHono('/finance/journal-lines', journalLineConfig))
    .route('/', registerResourceRoutesHono('/ap-invoices', apInvoiceConfig))
    .route('/', registerResourceRoutesHono('/ap_invoices', apInvoiceConfig))
    .route('/', registerResourceRoutesHono('/ap', apInvoiceConfig))
    .route('/', registerResourceRoutesHono('/finance/ap', apInvoiceConfig))
    .route('/', registerResourceRoutesHono('/ar-invoices', arInvoiceConfig))
    .route('/', registerResourceRoutesHono('/ar_invoices', arInvoiceConfig))
    .route('/', registerResourceRoutesHono('/ar', arInvoiceConfig))
    .route('/', registerResourceRoutesHono('/finance/ar', arInvoiceConfig))
    .route('/', registerResourceRoutesHono('/payments-receipts', paymentReceiptConfig))
    .route('/', registerResourceRoutesHono('/payments_receipts', paymentReceiptConfig))
    .route('/', registerResourceRoutesHono('/finance/payments-receipts', paymentReceiptConfig))
    .route('/', registerResourceRoutesHono('/finance/payments_receipts', paymentReceiptConfig));
}
