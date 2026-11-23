import { defineConfig, devices } from '@playwright/test';

/**
 * Nav-perf QA config: drives the ALREADY-RUNNING dev app (frontend :3000,
 * middleware :4000) to measure the 4 Golden Rules navigation transition gate.
 *
 * Why a dedicated config:
 *  - `playwright.qa.config.ts` has `testDir: './e2e/qa'`, so it cannot see the
 *    nav-perf spec in `e2e/ui/`.
 *  - `playwright.config.ts` (main) has a `webServer` block that rebuilds the
 *    frontend and starts a SECOND middleware on :4000, which fights the Podman
 *    container for the port (the documented source of ETIMEDOUT jitter).
 *
 * This config has NO webServer block: it measures the live container exactly as
 * a user sees it. Specs self-login (no storageState / globalSetup).
 */
export default defineConfig({
  testDir: './e2e/ui',
  testMatch: /nav-transition-perf\.spec\.ts/,
  timeout: 180 * 1000,
  expect: { timeout: 25000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'off',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'navperf-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
