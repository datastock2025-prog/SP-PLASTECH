import { Page, expect } from '@playwright/test';
import { E2E_ADMIN_PASSWORD, E2E_ADMIN_USER } from './global-setup';

export async function loginAndNavigate(page: Page, targetView: string = 'home') {
  await page.goto(targetView === 'home' ? '/' : `/?view=${encodeURIComponent(targetView)}`, { waitUntil: 'domcontentloaded' });

  // RACE-SAFE LOGIN (harness staleness fix):
  // The app boots with a valid `storageState` cookie, so the login form can
  // paint for a moment and then be swapped out for the authenticated app shell
  // as soon as the boot probe resolves. The old code did:
  //   if (await userField.isVisible({ timeout: 3000 })) { ...; page.click('button[type="submit"]'); }
  // which raced: `isVisible` returned true while the form was still on screen,
  // then the form was replaced before the click, so `page.click` waited the full
  // 180s test timeout for a button that no longer existed.
  //
  // Fix: race the login form against the app shell. If the shell wins, we are
  // already authenticated and skip the form entirely. If the form wins, we fill
  // and submit it, but only click when the submit button is actually present.
  const userField = page.locator('#login-username');
  const appShell = page.locator('header');
  const submitBtn = page.locator('button[type="submit"]');

  const winner = await Promise.race([
    userField.waitFor({ state: 'visible', timeout: 25000 }).then(() => 'form' as const).catch(() => 'shell' as const),
    appShell.waitFor({ state: 'visible', timeout: 25000 }).then(() => 'shell' as const).catch(() => 'form' as const),
  ]);

  if (winner === 'form' && (await submitBtn.isVisible().catch(() => false))) {
    await page.fill('#login-username', E2E_ADMIN_USER);
    await page.fill('#login-password', E2E_ADMIN_PASSWORD);
    await submitBtn.click();
  }

  await expect(appShell).toBeVisible({ timeout: 25000 });
}
