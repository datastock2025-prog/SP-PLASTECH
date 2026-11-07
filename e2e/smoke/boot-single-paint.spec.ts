import { test, expect } from '@playwright/test';

/**
 * Real-browser regression test for the "two screens on refresh" race condition.
 *
 * Symptom: on a browser refresh the app painted one screen (cached/optimistic
 * shell or a dark boot screen) and then repainted a second screen once the
 * `/me` session probe resolved.
 *
 * Fix: App.tsx now holds the first paint until the session probe settles
 * (`probePending`), and only reveals a loader when the probe is genuinely slow
 * (`useDelayedFlag`, 400ms grace). A fast probe transitions straight from blank
 * to the correct screen — exactly one paint.
 *
 * This test installs a MutationObserver before the app boots, records every
 * distinct top-level screen signature during a reload, and asserts that the
 * number of distinct screens is 1 (no flash).
 */

const SCREEN_SIGNATURES = {
  boot: 'boot', // dark #020617 boot screen / spinner
  login: 'login', // AuthLayout + LoginScreen
  app: 'app', // authenticated app shell
} as const;

test.describe('Boot gate — single paint on refresh', () => {
  test('refresh paints exactly one screen (no two-screen flash)', async ({ page }) => {
    // 1. Warm the session so the reload exercises the authenticated path.
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // 2. Install a recorder that classifies each top-level paint.
    await page.addInitScript(() => {
      (window as any).__paints = [];
      const classify = (): string => {
        const root = document.getElementById('root') || document.body;
        if (!root) return 'empty';
        const bg = getComputedStyle(root.firstElementChild as Element || root).backgroundColor;
        // Dark boot screen (#020617 => rgb(2, 6, 23))
        if (bg === 'rgb(2, 6, 23)') return 'boot';
        // Login screen renders the auth layout (no app sidebar/nav)
        if (document.querySelector('[data-testid="login-screen"], form input[type="password"]')) return 'login';
        // Authenticated shell renders the app layout nav
        if (document.querySelector('nav, [data-testid="app-layout"]')) return 'app';
        return 'other';
      };
      const record = () => {
        const sig = classify();
        const paints = (window as any).__paints as string[];
        if (paints[paints.length - 1] !== sig) paints.push(sig);
      };
      const start = () => {
        record();
        const obs = new MutationObserver(record);
        obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
      } else {
        start();
      }
    });

    // 3. Reload and let the session probe settle.
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1200); // allow any late repaint to surface

    const paints: string[] = await page.evaluate(() => (window as any).__paints || []);

    // 4. Filter out the transient 'empty'/'other' frames that are not full screens.
    const screens = paints.filter((p) => p === 'boot' || p === 'login' || p === 'app');

    // The core assertion: at most ONE distinct screen should ever be painted.
    const distinct = Array.from(new Set(screens));
    expect(
      distinct.length,
      `Expected a single screen on refresh but saw: ${JSON.stringify(paints)}`,
    ).toBeLessThanOrEqual(1);
  });
});
