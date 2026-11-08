import { test as setup, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';

export const authFile = 'playwright/.auth/admin.json';
const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
// E2E app origin = the isolated preview build on 3100 (see playwright.config.ts).
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3100';
const E2E_ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
// Must match global-setup.ts: the bootstrap admin's forced password change is
// cleared by rotating to this password, so the session here is not gated.
const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#E2e91';
const BOOTSTRAP_PASSWORD = process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#Boot91';

setup('authenticate as enterprise admin', async ({ page, request, context }) => {
  const authDir = path.dirname(authFile);
  if (!fs.existsSync(authDir)) {
    fs.mkdirSync(authDir, { recursive: true });
  }

  // Authenticate via the API and inject the session cookie into the browser
  // context. This is deterministic and independent of the app's boot gate: the
  // UI login flow races the boot gate (which intentionally renders nothing while
  // the session probe is in flight), so relying on `#login-username` appearing
  // within a fixed timeout is fragile. The API returns the `better-auth` session
  // cookie directly, which we set on the context before persisting storageState.
  const signInRes = await request.post(`${API}/api/auth/sign-in/username`, {
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    data: { username: E2E_ADMIN_USER, password: E2E_ADMIN_PASSWORD },
    failOnStatusCode: false,
  });

  if (!signInRes.ok()) {
    throw new Error(
      `E2E auth setup failed: sign-in returned ${signInRes.status()} ${signInRes.statusText()}`,
    );
  }

  // Parse the Set-Cookie header(s) and mirror them onto the browser context so
  // the persisted storageState carries a valid session for every test.
  const setCookie = signInRes.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
  const cookies = setCookie
    .map((h) => h.value.split(';')[0])
    .map((pair) => {
      const eq = pair.indexOf('=');
      return { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim() };
    })
    .filter((c) => c.name && c.value);

  if (cookies.length === 0) {
    throw new Error('E2E auth setup failed: sign-in returned no session cookie');
  }

  // Use the `url` form (not `domain`) so Playwright scopes the cookie to the
  // exact origin the app is served from. A bare `domain: '127.0.0.1'` can be
  // treated as a domain cookie that the browser refuses to send back to the
  // host-only origin, which silently drops the session and renders the login
  // screen. `url` guarantees a host-only cookie for the app origin.
  await context.addCookies(
    cookies.map((c) => ({
      name: c.name,
      value: c.value,
      url: ORIGIN,
      httpOnly: true,
      sameSite: 'Lax' as const,
    })),
  );

  await context.storageState({ path: authFile });
});
