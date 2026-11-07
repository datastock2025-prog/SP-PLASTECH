import { test, expect, Page } from '@playwright/test';

// Visual walkthrough of the Finance screens. Run headed so it can be watched:
//   npx playwright test e2e/ui/finance-visual.spec.ts --project="Desktop Chromium" --headed
test.use({ launchOptions: { slowMo: 600 } });

async function ensureAuthenticated(page: Page) {
  const userField = page.locator('#login-username');
  if (await userField.isVisible({ timeout: 3000 }).catch(() => false)) {
    await userField.fill('admin');
    await page.locator('#login-password').fill('Plas!Tech#Boot91');
    await page.click('button[type="submit"]');
    await page.waitForTimeout(1500);
  }
}

test.describe('Finance UI walkthrough (visual)', () => {
  test('Journal Entries: search, status pills, Draft JE form, COA inspector', async ({ page }) => {
    // --- Journal Entries grid ---
    await page.goto('/?view=jeList', { waitUntil: 'domcontentloaded' });
    await ensureAuthenticated(page);
    await expect(page.getByText(/Journal Entries/i).first()).toBeVisible({ timeout: 30000 });

    const search = page.getByPlaceholder(/Search JE #/i);
    await expect(search).toBeVisible();
    await search.fill('JE-2026-0881');
    await page.waitForTimeout(800);
    await search.fill('');

    for (const pill of ['Draft', 'Pending Approval', 'Approved', 'Posted', 'Reversed', 'All']) {
      await page.getByRole('button', { name: new RegExp(`^${pill}$`) }).first().click().catch(() => {});
    }

    // --- Draft New General Ledger Journal Entry ---
    await page.getByRole('button', { name: /Create Journal Entry/i }).first().click();
    await expect(page.getByText(/Draft New General Ledger Journal Entry/i)).toBeVisible();
    await page.getByText(/Auto-reverse on Next Period/i).click();
    await page.getByRole('button', { name: /Add Line/i }).click();
    await page.getByRole('button', { name: /Quick Auto-Balance Line/i }).click();
    await page.screenshot({ path: 'test-results/finance-draft-je.png', fullPage: true });

    // --- COA Account Inspector ---
    await page.getByRole('button', { name: /COA Account Inspector/i }).first().click();
    for (const tab of ['Overview', 'Transactions', 'Budget', 'Sub-Ledger', 'Documents', 'Audit', 'Settings']) {
      await page.getByRole('button', { name: new RegExp(`^${tab}$`) }).first().click().catch(() => {});
    }
    await page.screenshot({ path: 'test-results/finance-coa-inspector.png', fullPage: true });
  });

  test('Chart of Accounts: summary cards, class tabs, New GL Account wizard', async ({ page }) => {
    await page.goto('/?view=coaList', { waitUntil: 'domcontentloaded' });
    await ensureAuthenticated(page);
    await expect(page.getByText(/Chart of Accounts/i).first()).toBeVisible({ timeout: 30000 });

    for (const tab of ['Assets', 'Liabilitys', 'Equitys', 'Revenues', 'Expenses', 'All Classes']) {
      await page.getByRole('button', { name: new RegExp(`^${tab}$`) }).first().click().catch(() => {});
    }

    await page.getByRole('button', { name: /New GL Account/i }).click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'test-results/finance-gl-wizard.png', fullPage: true });
  });
});

