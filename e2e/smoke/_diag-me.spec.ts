import { test, expect } from '@playwright/test';

/**
 * DIAGNOSTIC (temporary): dump the live /me query state + DOM after landing on
 * /masterdata/items, to explain why the app renders LOGIN despite /me returning 200.
 */
test.describe('DIAG — /me session probe state', () => {
  test('dump meQuery state and DOM', async ({ page }) => {
    const consoleLines: string[] = [];
    page.on('console', (m) => consoleLines.push(`[${m.type()}] ${m.text()}`));
    page.on('pageerror', (e) => consoleLines.push(`[pageerror] ${e.message}`));
    page.on('response', async (res) => {
      if (res.url().includes('/api/v1/me')) {
        let body = '';
        try { body = (await res.text()).slice(0, 200); } catch {}
        consoleLines.push(`[NET] ${res.status()} ${res.url()} :: ${body}`);
      }
    });
    page.on('requestfailed', (req) => {
      if (req.url().includes('/api/v1/me')) consoleLines.push(`[NET-FAIL] ${req.url()} :: ${req.failure()?.errorText}`);
    });

    await page.goto('/masterdata/items', { waitUntil: 'domcontentloaded' });

    // Poll for up to 20s and record what the app shows.
    const deadline = Date.now() + 20000;
    let last = '';
    while (Date.now() < deadline) {
      const snap = await page.evaluate(() => {
        const qc = (window as any).__queryClient;
        const me = qc?.getQueryData?.(['identity', 'me']);
        const meState = qc?.getQueryState?.(['identity', 'me']);
        return {
          hasLogin: !!document.querySelector('#login-username'),
          hasKpi: !!document.querySelector('[data-testid="item-kpi-total-items"]'),
          hasHeader: !!document.querySelector('header'),
          rootChildren: document.getElementById('root')?.children.length ?? -1,
          meData: me ? { id: me.id, roleCode: me.roleCode, mustChangePassword: me.mustChangePassword } : null,
          meStatus: meState?.status ?? null,
          meFetchStatus: meState?.fetchStatus ?? null,
          meError: meState?.error ? String((meState.error as any)?.message ?? meState.error) : null,
          cachedSession: (() => {
            try { return sessionStorage.getItem('sp_me_session') ? 'present' : 'absent'; } catch { return 'err'; }
          })(),
        };
      });
      const s = JSON.stringify(snap);
      if (s !== last) {
        // eslint-disable-next-line no-console
        console.log('SNAP ' + new Date().toISOString() + ' ' + s);
        last = s;
      }
      await page.waitForTimeout(500);
    }

    // eslint-disable-next-line no-console
    console.log('\n===== CONSOLE =====\n' + consoleLines.join('\n') + '\n===================\n');

    const final = await page.evaluate(() => ({
      hasLogin: !!document.querySelector('#login-username'),
      hasKpi: !!document.querySelector('[data-testid="item-kpi-total-items"]'),
      hasHeader: !!document.querySelector('header'),
    }));
    // eslint-disable-next-line no-console
    console.log('FINAL ' + JSON.stringify(final));
    expect(true).toBe(true);
  });
});
