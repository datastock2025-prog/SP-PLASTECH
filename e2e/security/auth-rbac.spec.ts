import { test, expect } from '@playwright/test';
import { E2E_ADMIN_PASSWORD, E2E_ADMIN_USER } from '../setup/global-setup';

test.describe('Authentication & Authorization E2E Suite', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    // The app shows a boot gate ("Loading SP-PLASTECH ERP...") until the /me probe
    // resolves, then mounts the login form. On a cold Vite dev-server start that can
    // take longer than a fixed 10s, so wait with the suite's boot budget instead.
    await page.waitForSelector('#login-username', { timeout: 30000 });
  });

  test('TC-AUTH-01: Invalid credentials are rejected', async ({ page }) => {
    await expect(page.locator('select')).toHaveCount(0);
    await page.fill('#login-username', 'invalid_unregistered_user_99');
    await page.fill('#login-password', 'WrongPassword123!');
    await page.click('button[type="submit"]');
    await expect(page.locator('#login-username')).toBeVisible();
    await expect(page.locator('header')).toHaveCount(0);
  });

  test('TC-AUTH-02: Admin login mounts the main header without a plant/shift picker', async ({ page }) => {
    await expect(page.locator('select')).toHaveCount(0);
    await page.fill('#login-username', E2E_ADMIN_USER);
    await page.fill('#login-password', E2E_ADMIN_PASSWORD);
    // Submit the form directly instead of clicking the button. On success the app swaps the
    // whole auth subtree for the app shell, which detaches the button mid-click and makes
    // Playwright retry until timeout. Dispatching the form's submit event is not tied to the
    // button node, so it survives the unmount; we then assert on the outcome (the header).
    await page.locator('form').evaluate((f: HTMLFormElement) => f.requestSubmit());
    await expect(page.locator('header')).toBeVisible({ timeout: 20000 });
  });
});
