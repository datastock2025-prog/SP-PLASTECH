import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

/**
 * HEADED diagnostic: capture exactly what renders on an Item Master refresh.
 *
 * Run with:  npx playwright test e2e/smoke/_diag-itemmaster-refresh.spec.ts --project="Desktop Chromium" --headed
 *
 * It records a screenshot + a DOM signature at every animation frame for ~3s
 * after a reload of /masterdata/items, then writes a timeline to
 * test-results/itemmaster-refresh-timeline.txt and PNGs to test-results/frames/.
 */

const OUT_DIR = path.join('test-results', 'frames');

test.describe('DIAG — Item Master refresh paint timeline', () => {
  test('capture every frame on refresh', async ({ page }) => {
    fs.mkdirSync(OUT_DIR, { recursive: true });

    // 1. Sign in and land on Item Master.
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const userField = page.locator('#login-username');
    if (await userField.isVisible({ timeout: 5000 }).catch(() => false)) {
      await page.fill('#login-username', 'admin');
      await page.fill('#login-password', 'Plas!Tech#Boot91');
      await page.click('button[type="submit"]');
    }
    await expect(page.locator('header')).toBeVisible({ timeout: 20000 });

    // Dismiss the cookie consent banner so it does not cover the content.
    const acceptCookies = page.getByRole('button', { name: 'Accept All' });
    if (await acceptCookies.isVisible({ timeout: 4000 }).catch(() => false)) {
      await acceptCookies.click();
      await page.waitForTimeout(300);
    }

    await page.goto('/masterdata/items', { waitUntil: 'domcontentloaded' });
    // The Item Master screen renders an <h1>Item Master</h1> and the KPI chip.
    await expect(page.locator('[data-testid="item-kpi-total-items"]')).toBeVisible({ timeout: 25000 });
    await page.waitForTimeout(1500);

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
        if (document.querySelector('[data-testid="item-kpi-total-items"]')) return 'ITEM_MASTER';
        if (document.querySelector('header')) return 'APP_SHELL';
        return 'OTHER:' + (first.className || first.tagName).toString().slice(0, 40);
      };
      const tick = () => {
        const s = sig();
        const f = (window as any).__frames as { t: number; s: string }[];
        if (!f.length || f[f.length - 1].s !== s) f.push({ t: Math.round(performance.now()), s });
        (window as any).__raf = requestAnimationFrame(tick);
      };
      (window as any).__raf = requestAnimationFrame(tick);
    });

    // 3. Reload and sample screenshots at fixed intervals.
    await page.reload({ waitUntil: 'domcontentloaded' });
    const shots: string[] = [];
    for (let i = 0; i < 12; i++) {
      const file = path.join(OUT_DIR, `frame-${String(i).padStart(2, '0')}.png`);
      await page.screenshot({ path: file }).catch(() => {});
      shots.push(file);
      await page.waitForTimeout(250);
    }

    const frames: { t: number; s: string }[] = await page.evaluate(() => (window as any).__frames || []);
    const timeline = frames.map((f) => `${String(f.t).padStart(6)}ms  ${f.s}`).join('\n');
    fs.writeFileSync(path.join('test-results', 'itemmaster-refresh-timeline.txt'), timeline, 'utf8');

    // eslint-disable-next-line no-console
    console.log('\n===== ITEM MASTER REFRESH PAINT TIMELINE =====\n' + timeline + '\n==============================================\n');
    console.log('Screenshots written to: ' + OUT_DIR);

    const distinct = Array.from(new Set(frames.map((f) => f.s)));
    console.log('DISTINCT SCREENS: ' + JSON.stringify(distinct));

    expect(frames.length).toBeGreaterThan(0);
  });
});
