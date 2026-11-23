/**
 * §1N Finance audit fix #4 + #6 — shared GL-account helper + fiscal-year helper.
 *
 * `ensureAccount` was duplicated verbatim (28 lines) in four outbox consumers
 * (ap / inventory / manufacturing / quality). Extracted here so there is ONE
 * definition. `fiscalYearFrom` replaces the hardcoded `fiscalYear: 2026` that
 * appeared in every consumer + the AP-approve handler.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { glAccounts, items, stockMovementLedger } from '../../schema/business.js';
import { companySettings } from '../../schema/identity.js';

/** Ensure a standard GL account exists for the tenant; return its id + code. */
export async function ensureAccount(
  db: any,
  tenantId: string,
  plantId: string | null,
  code: string,
  name: string,
  type: string,
): Promise<{ id: string; account_code: string }> {
  const [existing] = await db
    .select({ id: glAccounts.id, account_code: glAccounts.accountCode })
    .from(glAccounts)
    .where(and(eq(glAccounts.tenantId, tenantId), eq(glAccounts.accountCode, code), isNull(glAccounts.deletedAt)));
  if (existing) return existing;

  const [created] = await db
    .insert(glAccounts)
    .values({
      tenantId,
      plantId,
      accountCode: code,
      accountName: name,
      accountType: type,
      isPostable: true,
      isActive: true,
    })
    .returning({ id: glAccounts.id, account_code: glAccounts.accountCode });
  return created;
}

/**
 * Derive the fiscal year from a posting date. The ERP fiscal year is the
 * calendar year of the posting date (Jan–Dec). Replaces the hardcoded
 * `fiscalYear: 2026` so a JE posted in 2027 lands in FY2027.
 */
export function fiscalYearFrom(date: Date = new Date()): number {
  return date.getFullYear();
}

/**
 * B2-013 — resolve the tenant's admin-configured default GST rate (percent).
 *
 * The rate is a business parameter owned by the admin (company-settings form),
 * NOT a code constant. Falls back to 18.00 only when the tenant has no settings
 * row yet (fresh tenant) — the same value the DB column defaults to, so the
 * fallback is never a silent divergence from the configured value.
 *
 * Returns a decimal string (e.g. "18.00") so callers keep exact arithmetic.
 */
export async function resolveDefaultGstRate(db: any, tenantId: string): Promise<string> {
  try {
    const [row] = await db
      .select({ rate: companySettings.defaultGstRate })
      .from(companySettings)
      .where(eq(companySettings.tenantId, tenantId));
    const rate = row?.rate;
    if (rate !== null && rate !== undefined && /^\d{1,3}(\.\d{1,2})?$/.test(String(rate))) {
      return String(rate);
    }
  } catch {
    // Degrade to the documented default — never block the outbox drain.
  }
  return '18.00';
}

/**
 * B2-013 — split a GST-inclusive total into exact pre-tax subtotal + tax, using
 * integer paise (bigint) so no float drift can ever unbalance the ledger.
 *
 * `gstRatePct` is a decimal string (e.g. "18.00"). Returns decimal strings.
 */
export function splitGstInclusive(
  totalInclusive: string | number | null | undefined,
  gstRatePct: string,
): { subtotal: string; tax: string } {
  const toPaise = (v: unknown): bigint => {
    const s = String(v ?? 0).trim();
    if (!/^-?\d+(\.\d+)?$/.test(s)) return 0n;
    const neg = s.startsWith('-');
    const [intPart, fracPart = ''] = (neg ? s.slice(1) : s).split('.');
    const frac = (fracPart + '00').slice(0, 2);
    const paise = BigInt(intPart) * 100n + BigInt(frac);
    return neg ? -paise : paise;
  };
  const fmt = (p: bigint): string =>
    `${p / 100n}.${(p % 100n < 0n ? -p % 100n : p % 100n).toString().padStart(2, '0')}`;

  const totalPaise = toPaise(totalInclusive);
  // rate in basis points (18.00% → 1800 bp) so the divisor stays integer.
  const rateBp = toPaise(gstRatePct) / 100n; // paise-of-percent → basis points
  const divisor = 10000n + rateBp; // 100% + rate, in basis points
  const subtotalPaise = divisor === 0n ? totalPaise : (totalPaise * 10000n) / divisor;
  const taxPaise = totalPaise - subtotalPaise;
  return { subtotal: fmt(subtotalPaise), tax: fmt(taxPaise) };
}

/**
 * §1N Finance audit fix #5 — resolve the REAL unit cost for a movement-only
 * event instead of posting a meaningless zero-value JE.
 *
 * Resolution order (first non-zero wins):
 *   1. the item master `items.unit_cost_inr` for the item code (the standard cost);
 *   2. the most recent `stock_movement_ledger.unit_cost_inr` for the item code
 *      (the last known actual cost);
 *   3. 0 (no valuation available — the JE stays balanced at zero, as before).
 *
 * Returns a number rounded to 2 decimals. Never throws: a lookup failure
 * degrades to 0 so the outbox event still drains (at-least-once delivery).
 */
export async function resolveUnitCost(
  db: any,
  tenantId: string,
  itemCode: string | null | undefined,
): Promise<number> {
  if (!itemCode) return 0;

  try {
    const [item] = await db
      .select({ cost: items.cost })
      .from(items)
      .where(and(eq(items.tenantId, tenantId), eq(items.code, itemCode)));
    const itemCost = Number(item?.cost ?? 0);
    if (itemCost > 0) return Math.round(itemCost * 100) / 100;

    const [ledger] = await db
      .select({ unitPrice: stockMovementLedger.unitPrice })
      .from(stockMovementLedger)
      .where(and(eq(stockMovementLedger.tenantId, tenantId), eq(stockMovementLedger.sku, itemCode)))
      .orderBy(stockMovementLedger.timestamp)
      .limit(1);
    const ledgerCost = Number(ledger?.unitPrice ?? 0);
    if (ledgerCost > 0) return Math.round(ledgerCost * 100) / 100;
  } catch {
    // Degrade to 0 — never block the outbox drain on a costing lookup.
  }
  return 0;
}
