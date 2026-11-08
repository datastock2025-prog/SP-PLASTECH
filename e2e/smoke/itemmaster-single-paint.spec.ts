import { test, expect } from '@playwright/test';

/**
 * Real-browser regression test for the Item Master "two screens on refresh" race.
 *
 * Symptom: on a refresh of /masterdata/items the app painted the app shell
 * (with the Suspense fallback) and then repainted the Item Master screen once
 * the lazy-loaded module chunk arrived — a visible two-screen flash.
 *
 * Fix: App.tsx now holds the first paint until BOTH the `/me` session probe
 * settles AND the active view's lazy chunk is loaded (`useModulePreload`), so
 * the shell paints only when the module can render synchronously.
 *
 * This test reuses the authenticated storage state (no fragile login fill),
 * installs a per-frame recorder before the reload, and asserts that the number
 * of distinct full-screen signatures is 1 (no flash).
 */

test.describe('Item Master — single paint on refresh', () => {
  test('refresh of /masterdata/items paints exactly one screen', async ({ page }) => {
    // 1. Land on Item Master and wait for the real screen to render.
    await page.goto('/masterdata/items', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="item-kpi-total-items"]')).toBeVisible({ timeout: 30000 });
    await page.waitForTimeout(1000);

    // 2. Install a per-frame recorder BEFORE the reload.
    await page.addInitScript(() => {
      (window as any).__frames = [];
      const sig = (): string => {
        const root = document.getElementById('root');
        if (!root || root.children.length === 0) return 'EMPTY';
        const first = root.firstElementChild as HTMLElement;
        const bg = getComputedStyle(first).backgroundColor;
        if (bg === 'rgb(2, 6, 23)') return 'BOOT_DARK';
        if (document.querySelector('#login-username')) return 'LOGIN';
        // The final Item Master screen is identified by its KPI chip.
        if (document.querySelector('[data-testid="item-kpi-total-items"]')) return 'ITEM_MASTER';
        // The app shell is the persistent chrome (Topbar/Sidebar) that wraps the
        // module. It is NOT a distinct screen on its own — the real "two screens"
        // flash is the shell showing the module's Suspense skeleton
        // (ModuleLoadingFallback, an `animate-pulse` block inside <main>) and then
        // repainting the module. Only classify APP_SHELL when that skeleton is
        // present, so the persistent header alone is not mistaken for a screen.
        const main = document.querySelector('main');
        if (main && main.querySelector('.animate-pulse')) return 'APP_SHELL';
        return 'OTHER';
      };
      const tick = () => {
        const s = sig();
        const f = (window as any).__frames as { t: number; s: string; pulse?: string | null; mainText?: string }[];
        if (!f.length || f[f.length - 1].s !== s) {
          const main = document.querySelector('main');
          const pulse = main?.querySelector('.animate-pulse') as HTMLElement | null;
          f.push({
            t: Math.round(performance.now()),
            s,
            // Diagnostic: which skeleton is painting (fallback vs grid).
            pulse: pulse ? (pulse.className || '').slice(0, 120) : null,
            mainText: (main?.textContent || '').replace(/\s+/g, ' ').slice(0, 80),
          });
        }
        (window as any).__raf = requestAnimationFrame(tick);
      };
      (window as any).__raf = requestAnimationFrame(tick);
    });

    // 3. Reload and let the boot gate + module chunk resolve.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-testid="item-kpi-total-items"]')).toBeVisible({ timeout: 30000 });
    await page.waitForTimeout(1500); // allow any late repaint to surface

    const frames: { t: number; s: string; pulse?: string | null; mainText?: string }[] = await page.evaluate(
      () => (window as any).__frames || [],
    );
    const timeline = frames
      .map((f) => `${String(f.t).padStart(6)}ms  ${f.s}  pulse=${f.pulse ?? '-'}  main="${f.mainText ?? ''}"`)
      .join('\n');
    // eslint-disable-next-line no-console
    console.log('\n===== ITEM MASTER REFRESH PAINT TIMELINE =====\n' + timeline + '\n==============================================\n');

    // 4. Only count full-screen signatures (ignore transient EMPTY/OTHER).
    const screens = frames
      .map((f) => f.s)
      .filter((s) => s === 'BOOT_DARK' || s === 'LOGIN' || s === 'APP_SHELL' || s === 'ITEM_MASTER');
    const distinct = Array.from(new Set(screens));
    // eslint-disable-next-line no-console
    console.log('DISTINCT SCREENS: ' + JSON.stringify(distinct));

    expect(
      distinct.length,
      `Expected a single screen on refresh but saw: ${JSON.stringify(frames)}`,
    ).toBeLessThanOrEqual(1);
  });
});
