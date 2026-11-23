import { defineConfig, devices } from '@playwright/test';

/**
 * QA config: drives the ALREADY-RUNNING dev app (frontend :3000, middleware :4000).
 * No webServer block — we do not rebuild or restart anything; the user is watching
 * the live app in the browser.
 */
export default defineConfig({
  testDir: './e2e/qa',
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
      name: 'qa-chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
