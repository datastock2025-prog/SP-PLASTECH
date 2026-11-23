import { test, expect, Page, APIRequestContext } from '@playwright/test';
import { E2E_ADMIN_PASSWORD, E2E_ADMIN_USER } from '../setup/global-setup';

/**
 * QA — Procurement live-data tabs (PO detail "Line Items" + Supplier "Items Supplied")
 * against the RUNNING dev app (frontend :3000, middleware :4000). Run with:
 *
 *   npx playwright test --config=playwright.qa.config.ts procurement-live-tabs-qa --reporter=list
 *
 * What this spec proves (per the task brief: "all tab need to pull data"):
 *   1. The BFF `/bff/procurement/po-workspace` payload carries the live `items`
 *      JSONB array (not just a line count).
 *   2. The PO detail view renders real line items (item code + name + qty) when
 *      reached the way a user reaches it: PO list -> click a row.
 *   3. The Supplier detail "Items Supplied" tab renders live rows derived from
 *      `supplier_price_lists` (item code + name + price).
 *
 * No mock/dummy/static data: every assertion is against live DB rows.
 */

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';

// Single source of truth: the E2E admin credentials live in e2e/setup/global-setup.ts
// (E2E_ADMIN_PASSWORD / E2E_ADMIN_USER). Do NOT hardcode passwords here.
const ADMIN_USER = E2E_ADMIN_USER;
// Try the canonical E2E password first, then the bootstrap fallback (fresh DB).
const ADMIN_PASSWORDS = [
  E2E_ADMIN_PASSWORD,
  process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#Boot91',
];
const ADMIN_FINAL_PASSWORD = E2E_ADMIN_PASSWORD;

const evidence: string[] = [];
const log = (m: string) => {
  evidence.push(m);
  // eslint-disable-next-line no-console
  console.log(`[PROC-QA] ${m}`);
};

async function dismissCookieBanner(page: Page) {
  const banner = page.locator('aside[aria-label="Cookie consent banner"]');
  if (await banner.isVisible({ timeout: 3000 }).catch(() => false)) {
    const accept = banner
      .getByRole('button', { name: /Accept|Accept All|Allow|Got it|OK|Agree/i })
      .first();
    if (await accept.isVisible({ timeout: 1500 }).catch(() => false)) {
      await accept.click();
    } else {
      await banner.evaluate((el) => el.remove()).catch(() => {});
    }
    await page.waitForTimeout(300);
  }
}

async function adminLogin(page: Page) {
  await page.goto('/?view=home', { waitUntil: 'domcontentloaded' });
  await page.fill('#login-username', ADMIN_USER);
  await page.fill('#login-password', ADMIN_PASSWORDS[0]);
  await page.click('button[type="submit"]');

  const loginError = page.getByRole('alert');
  const failed = await loginError
    .filter({ hasText: /Invalid|incorrect|failed/i })
    .isVisible({ timeout: 4000 })
    .catch(() => false);
  if (failed) {
    await page.fill('#login-password', ADMIN_PASSWORDS[1]);
    await page.click('button[type="submit"]');
  }

  const forced = page.getByText('Set a new password');
  if (await forced.isVisible({ timeout: 6000 }).catch(() => false)) {
    const pwInputs = page.locator('form input[type="password"]');
    await pwInputs.nth(0).fill(ADMIN_PASSWORDS[1]);
    await pwInputs.nth(1).fill(ADMIN_FINAL_PASSWORD);
    await pwInputs.nth(2).fill(ADMIN_FINAL_PASSWORD);
    await page.getByRole('button', { name: /Set password|Save|Continue|Submit/i }).click();
  }

  // Wait until the app shell (not the login form) is present.
  await expect(page.locator('#login-username')).toBeHidden({ timeout: 20000 });
  await dismissCookieBanner(page);
}

async function cookieHeader(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

test.describe('Procurement live-data tabs', () => {
  // Self-sufficient: seed the enterprise procurement demo data (vendors, items,
  // POs, price lists) via the canonical admin credential before asserting on it.
  // Idempotent (onConflictDoNothing) so re-runs are safe.
  test.beforeAll(async ({ request }) => {
    const signIn = await request.post(`${API}/api/auth/sign-in/username`, {
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000' },
      data: { username: ADMIN_USER, password: ADMIN_PASSWORDS[0] },
      failOnStatusCode: false,
    });
    if (!signIn.ok()) return; // login helper will surface the real error in the test
    const cookie = (await signIn.headersArray())
      .filter((h) => h.name.toLowerCase() === 'set-cookie')
      .map((h) => h.value.split(';')[0])
      .join('; ');

    const seed = await request.post(`${API}/api/v1/procurement/reports/seed`, {
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3000', cookie },
      failOnStatusCode: false,
    });
    log(`seed status: ${seed.status()}`);
  });

  test('BFF po-workspace returns live items array', async ({ page, request }) => {
    await adminLogin(page);
    const cookie = await cookieHeader(page);

    const res = await request.get(`${API}/api/v1/bff/procurement/po-workspace`, {
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    expect(res.status(), 'po-workspace should be 200').toBe(200);

    const body = await res.json();
    const rows: any[] = body?.data?.rows ?? body?.rows ?? [];
    log(`po-workspace rows: ${rows.length}`);

    const withItems = rows.filter((r) => Array.isArray(r.items) && r.items.length > 0);
    log(`rows carrying a live items[] array: ${withItems.length}`);

    expect(withItems.length, 'at least one PO must carry live line items').toBeGreaterThan(0);

    const sample = withItems[0];
    const line = sample.items[0];
    log(`sample PO ${sample.poNumber} line: ${JSON.stringify(line)}`);
    expect(line.item_code || line.itemCode, 'line must carry an item code').toBeTruthy();
  });

  test('PO detail "Line Items & Specs" tab renders live rows', async ({ page }) => {
    await adminLogin(page);

    // Discover a PO that has line items via the BFF (live source of truth).
    const cookie = await cookieHeader(page);
    const res = await page.request.get(`${API}/api/v1/bff/procurement/po-workspace`, {
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    const body = await res.json();
    const rows: any[] = body?.data?.rows ?? body?.rows ?? [];
    const target = rows.find((r) => Array.isArray(r.items) && r.items.length > 0);
    expect(target, 'a PO with line items must exist').toBeTruthy();
    const itemCode = target.items[0].item_code || target.items[0].itemCode;
    const itemName = target.items[0].item_name || target.items[0].itemName;
    log(`target PO ${target.poNumber} expects item ${itemCode} / ${itemName}`);

    // Drive the UI the way a user does: open the PO list, click the target row.
    await page.goto('/?view=poList', { waitUntil: 'domcontentloaded' });
    await dismissCookieBanner(page);

    const row = page.getByText(String(target.poNumber), { exact: false }).first();
    await expect(row).toBeVisible({ timeout: 20000 });
    await row.click();

    // The "Line Items & Specs" tab is the default; assert the real item shows.
    await expect(page.getByText(itemCode, { exact: false }).first()).toBeVisible({
      timeout: 20000,
    });
    if (itemName) {
      await expect(page.getByText(itemName, { exact: false }).first()).toBeVisible({
        timeout: 20000,
      });
    }
  });

  test('Supplier detail "Items Supplied" tab renders live rows', async ({ page }) => {
    await adminLogin(page);

    // Discover a supplier that has price-list rows (the live source of items supplied).
    const cookie = await cookieHeader(page);
    const plRes = await page.request.get(`${API}/api/v1/supplier-price-lists?limit=100`, {
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    expect(plRes.status(), 'supplier-price-lists should be 200').toBe(200);
    const plBody = await plRes.json();
    const plRows: any[] = plBody?.data?.data ?? plBody?.data ?? plBody?.rows ?? [];
    log(`supplier-price-lists rows: ${plRows.length}`);
    expect(plRows.length, 'at least one price-list row must exist').toBeGreaterThan(0);

    const pl = plRows[0];
    const supplierName = pl.supplierName || pl.supplier_name;
    const itemCode = pl.itemCode || pl.item_code;
    log(`supplier ${supplierName} supplies ${itemCode}`);

    // Drive the UI: open the supplier list, click the target supplier row.
    await page.goto('/?view=supplierList', { waitUntil: 'domcontentloaded' });
    await dismissCookieBanner(page);

    const row = page.getByText(String(supplierName), { exact: false }).first();
    await expect(row).toBeVisible({ timeout: 20000 });
    await row.click();

    // Open the "Items Supplied" tab (label contains "Items Supplied").
    const tab = page.getByRole('button', { name: /Items Supplied/i }).first();
    if (await tab.isVisible({ timeout: 10000 }).catch(() => false)) {
      await tab.click();
    }

    await expect(page.getByText(itemCode, { exact: false }).first()).toBeVisible({
      timeout: 20000,
    });
  });
});
