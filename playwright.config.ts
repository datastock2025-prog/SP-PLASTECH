import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 180 * 1000,
  expect: {
    timeout: 25000,
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 1,
  workers: process.env.CI ? 2 : 2,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    // E2E runs against the isolated preview build on 3100, NOT the Podman dev
    // container on 3000. This keeps the deterministic gate separate from the
    // manual dev server (which owns 3000 and keeps a long-lived module graph).
    baseURL: 'http://127.0.0.1:3100',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: 'Desktop Chromium',
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        storageState: 'playwright/.auth/admin.json',
      },
    },
  ],
  globalSetup: './e2e/setup/global-setup.ts',
  webServer: [
    {
      // Enterprise E2E runs against the PRODUCTION build, not the Vite dev
      // server. The dev server keeps a long-lived module graph + HMR state and
      // can serve stale modules between runs; the built `dist/` artifact is
      // deterministic and is exactly what ships. `vite preview` serves it and
      // proxies `/api` to the middleware (see frontend/vite.config.ts).
      //
      // `reuseExistingServer: false` is deliberate: a reused preview server
      // would serve a STALE `dist/` from a previous run. We always rebuild and
      // restart so the gate tests the current source. Data stays dynamic
      // because preview proxies `/api` to the live middleware.
      command: 'npm run build && npm run preview',
      cwd: './apps/web',
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: false,
      timeout: 180 * 1000,
    },
    {
      command: 'npm run start',
      cwd: './apps/api',
      port: 4000,
      reuseExistingServer: true,
      timeout: 180 * 1000,
      env: {
        BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL ?? 'admin@spplastech.com',
        BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91',
        DISABLE_PG_BOSS: 'true',
        // The E2E app is served from the isolated preview on 3100, but the
        // middleware's CSRF guard only trusts the dev origins on 3000 by default.
        // Without this, every state-changing request (e.g. the forced password
        // change in global-setup) is rejected with 403 FORBIDDEN_ORIGIN.
        AUTH_TRUSTED_ORIGINS:
          process.env.AUTH_TRUSTED_ORIGINS ??
          'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3100,http://127.0.0.1:3100',
        // E2E runs against the SAME migrated Podman Postgres the dev stack uses,
        // reached over the host loopback (localhost:5432). The root .env points
        // DATABASE_URL at the Podman-only host `db`, which is unresolvable from
        // the host machine, so we override it here with the host-reachable URL.
        //
        // We deliberately do NOT blank these to fall back to embedded Postgres:
        // the embedded DB starts EMPTY (no migrations), so every screen's data
        // query 500s and retries, which inflates the measured transition time
        // with backend failures instead of measuring routing performance. The
        // Podman DB is fully migrated (39 migrations) and seeded, so the gate
        // measures the real click -> painted transition.
        DATABASE_URL:
          process.env.E2E_DATABASE_URL ??
          'postgresql://app_user:app_local_only@localhost:5432/sp_plastech',
        AUTH_DATABASE_URL:
          process.env.E2E_DATABASE_URL ??
          'postgresql://app_user:app_local_only@localhost:5432/sp_plastech',
      },
    },
  ],
});
