const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
// E2E app origin = the isolated preview build on 3100 (see playwright.config.ts).
const ORIGIN = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3100';
export const E2E_ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
// The bootstrap admin is created with `mustChangePassword: true`, so the app
// renders the forced "Set a new password" screen until the flag is cleared.
// The E2E admin password is therefore deliberately DIFFERENT from the bootstrap
// password so globalSetup always performs the change and clears the flag.
export const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#E2e91';
const BOOTSTRAP_PASSWORD = process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#Boot91';

async function signIn(password: string): Promise<string | null> {
  const res = await fetch(`${API}/api/auth/sign-in/username`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify({ username: E2E_ADMIN_USER, password }),
  });
  if (!res.ok) return null;
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

/** True when the signed-in session is still gated behind a forced password change. */
async function mustChangePassword(cookie: string): Promise<boolean> {
  const res = await fetch(`${API}/api/v1/me`, {
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie },
  });
  if (!res.ok) return false;
  const body = (await res.json()) as { data?: { mustChangePassword?: boolean } };
  return body.data?.mustChangePassword === true;
}

/** Clears the forced-change flag by rotating the password to the E2E password. */
async function changePassword(cookie: string, currentPassword: string): Promise<string | null> {
  const res = await fetch(`${API}/api/v1/me/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: cookie },
    body: JSON.stringify({ currentPassword, newPassword: E2E_ADMIN_PASSWORD }),
  });
  if (!res.ok) return null;
  return signIn(E2E_ADMIN_PASSWORD);
}

// Ensures a usable admin credential exists so the app can reach the main shell.
//
// Plant provisioning is intentionally NOT done here: the middleware bootstrap()
// is the single source of truth for first-run data and already creates the default
// plants and assigns the first admin to all of them. Duplicating that here caused a
// 500 (unique-constraint collision on the plant code) and a fragile response-shape check.
export default async function globalSetup() {
  // 1. Prefer the already-rotated E2E password (reused DB from a previous run).
  let cookie = await signIn(E2E_ADMIN_PASSWORD);
  let current = E2E_ADMIN_PASSWORD;

  // 2. Fall back to the bootstrap password (fresh DB). Track which password
  //    actually authenticated so the change request uses the correct current one.
  if (!cookie) {
    cookie = await signIn(BOOTSTRAP_PASSWORD);
    current = BOOTSTRAP_PASSWORD;
    if (!cookie) throw new Error('E2E setup: could not sign in with the admin or bootstrap password');
  }

  // 3. Already rotated and not gated — nothing to do.
  if (current === E2E_ADMIN_PASSWORD && !(await mustChangePassword(cookie))) return;

  // 4. Clear the forced password change so the app renders the shell, not the
  //    "Set a new password" screen. The bootstrap admin is created with
  //    mustChangePassword=true, which otherwise blocks every route.
  const rotated = await changePassword(cookie, current);
  if (!rotated) throw new Error('E2E setup: password change failed');
  if (await mustChangePassword(rotated)) {
    throw new Error('E2E setup: forced password change flag was not cleared');
  }
}
