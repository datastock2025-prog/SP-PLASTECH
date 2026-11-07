import { test as setup, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

export const authFile = 'playwright/.auth/admin.json';
const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
const E2E_ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91';
const BOOTSTRAP_PASSWORD = process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#Boot91';

setup('authenticate as enterprise admin', async ({ page, request }) => {
  const authDir = path.dirname(authFile);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  // Perform full browser UI session authentication to capture cookies and localStorage
  try {
    await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const userField = page.locator('#login-username');
    if (await userField.isVisible({ timeout: 5000 }).catch(() => false)) {
      await page.fill('#login-username', E2E_ADMIN_USER);
      await page.fill('#login-password', E2E_ADMIN_PASSWORD);
      await page.click('button[type="submit"]');
      await page.waitForTimeout(1500);
    }
    await page.context().storageState({ path: authFile });
  } catch {
    // Direct API fallback if browser navigation encounters timing issue
    let signInRes = await request.post(`${API}/api/auth/sign-in/username`, {
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
      data: { username: E2E_ADMIN_USER, password: E2E_ADMIN_PASSWORD },
      failOnStatusCode: false,
    });
    if (signInRes.ok()) {
      await request.storageState({ path: authFile });
    }
  }
});
