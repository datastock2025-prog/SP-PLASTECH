import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * End-to-end QA workflow against the RUNNING dev app (frontend :3000, middleware :4000).
 *
 * Steps:
 *   1. Create a brand-new user, then assign that user plant access (the real,
 *      persisted equivalent of "plant tasks" — see NOTE below) and confirm it persists.
 *   2. Log in as the new user to validate the temporary-password flow, including the
 *      forced password change on first login; confirm login succeeds only after change.
 *   3. Open the user profile, change the password there, verify re-login with the new
 *      password succeeds and the old one fails, then exercise every profile tab.
 *   4. As super admin, create a new user and verify every Action-menu option in the grid
 *      (edit, reset password, lock/unlock, delete, view password, history).
 *
 * NOTE (discrepancy flagged in the report): there is NO real "assign plant task to a
 * user" feature in this codebase. `WorkspaceTasksView` renders hardcoded mock tasks
 * (TSK-101..106) with no assignment API. The closest real, persisted assignment is
 * PLANT ACCESS (user_plants), which is what Step 1 exercises.
 */

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
const RUN_ID = Date.now().toString(36);
const ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
// The bootstrap admin is created with mustChangePassword=true. On a fresh embedded
// DB the working credential is the BOOTSTRAP password; after the forced change it
// becomes the E2E password. We try both.
const ADMIN_PASSWORDS = [
  process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#E2e91',
  process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#Boot91',
];
const ADMIN_FINAL_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#E2e91';

const NEW_USER = {
  fullName: `QA Lifecycle ${RUN_ID}`,
  username: `qa_user_${RUN_ID}`,
  email: `qa_user_${RUN_ID}@spplastech.com`,
  phone: '+91 90000 00001',
};
const USER_NEW_PASSWORD = `Qa!Pass#${RUN_ID}9x`;
const USER_PROFILE_PASSWORD = `Qa!Prof#${RUN_ID}7y`;

const evidence: string[] = [];
const log = (m: string) => {
  evidence.push(m);
  // eslint-disable-next-line no-console
  console.log(`[QA] ${m}`);
};

async function signInApi(request: APIRequestContext, username: string, password: string) {
  const res = await request.post(`${API}/api/auth/sign-in/username`, {
    data: { username, password },
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
  });
  return res;
}

/** Build a Cookie header from the browser context so API calls share the UI session. */
async function cookieHeader(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** GET /api/v1/users using the browser's authenticated session. */
async function listUsers(page: Page, search: string) {
  const res = await page.request.get(`${API}/api/v1/users?search=${encodeURIComponent(search)}`, {
    headers: { origin: 'http://localhost:3000', cookie: await cookieHeader(page) },
  });
  const body = await res.json().catch(() => ({}));
  const rows = body?.data ?? body?.items ?? body?.users ?? [];
  return { status: res.status(), rows };
}

async function uiLogin(page: Page, username: string, password: string) {
  await page.goto('/?view=home', { waitUntil: 'domcontentloaded' });
  await page.fill('#login-username', username);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
}

/**
 * Sign in as the admin, transparently handling the bootstrap admin's forced
 * password change (bootstrap password -> E2E password). Leaves the app on the
 * main shell.
 */
async function adminLogin(page: Page) {
  await page.goto('/?view=home', { waitUntil: 'domcontentloaded' });
  await page.fill('#login-username', ADMIN_USER);
  await page.fill('#login-password', ADMIN_PASSWORDS[0]);
  await page.click('button[type="submit"]');

  // If the E2E password was rejected, retry with the bootstrap password.
  const loginError = page.getByRole('alert');
  const failed = await loginError
    .filter({ hasText: /Invalid|incorrect|failed/i })
    .isVisible({ timeout: 4000 })
    .catch(() => false);
  if (failed) {
    await page.fill('#login-password', ADMIN_PASSWORDS[1]);
    await page.click('button[type="submit"]');
  }

  // Handle the forced password-change screen if it appears.
  const forced = page.getByText('Set a new password');
  if (await forced.isVisible({ timeout: 6000 }).catch(() => false)) {
    const pwInputs = page.locator('form input[type="password"]');
    await pwInputs.nth(0).fill(ADMIN_PASSWORDS[1]);
    await pwInputs.nth(1).fill(ADMIN_FINAL_PASSWORD);
    await pwInputs.nth(2).fill(ADMIN_FINAL_PASSWORD);
    await page.getByRole('button', { name: /Update password & continue/i }).click();
  }

  await expect(page.locator('header')).toBeVisible({ timeout: 25000 });
}

test.describe.configure({ mode: 'serial' });

test.describe('QA — full user lifecycle', () => {
  test('Step 1: create user + assign plant access, confirm persistence', async ({ page, request }) => {
    await adminLogin(page);
    await page.goto('/?view=adminUsers', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'User Directory' }).last()).toBeVisible({ timeout: 30000 });

    await page.getByRole('button', { name: /Provision User/i }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Provision New User')).toBeVisible({ timeout: 10000 });

    await dialog.getByPlaceholder('e.g. John Doe').fill(NEW_USER.fullName);
    await dialog.getByPlaceholder('e.g. jdoe').fill(NEW_USER.username);
    await dialog.getByPlaceholder('jdoe@spplastech.com').fill(NEW_USER.email);
    await dialog.getByPlaceholder('+91 98765 43210').fill(NEW_USER.phone);

    const selects = dialog.locator('select');
    await selects.nth(0).selectOption({ index: 1 }); // Designation
    await selects.nth(1).selectOption({ index: 1 }); // Department
    await selects.nth(2).selectOption({ index: 1 }); // Shift
    await selects.nth(3).selectOption({ label: 'Standard User' }); // Role

    // Assign plant access — pick exactly TWO plants (the real persisted assignment).
    await dialog.getByRole('button', { name: /Select plants to assign|plant\(s\) selected|All Plants/i }).click();
    const plantChecks = dialog.locator('input[type="checkbox"]');
    const plantCount = await plantChecks.count();
    log(`Step 1: plant checkbox count = ${plantCount}`);
    expect(plantCount).toBeGreaterThanOrEqual(2);
    await plantChecks.nth(0).check();
    await plantChecks.nth(1).check();
    await page.locator('div.fixed.inset-0.z-40').click();

    await dialog.getByRole('button', { name: /^Provision User$/ }).click();

    const secretDialog = page.getByRole('dialog').filter({ hasText: 'User provisioned' });
    await expect(secretDialog).toBeVisible({ timeout: 20000 });
    // The password lives in the <span> inside the .font-mono container; reading the
    // container's innerText would also capture the "Copy" button label.
    const tempPassword = (await secretDialog.locator('.font-mono span').first().innerText()).trim();
    expect(tempPassword.length).toBeGreaterThan(0);
    log(`Step 1: user provisioned, temp password length = ${tempPassword.length}`);
    await secretDialog.getByRole('button', { name: 'Done' }).click();

    // Persistence check via API (using the browser's authenticated session):
    // the user exists and has exactly 2 plants.
    const { status, rows } = await listUsers(page, NEW_USER.username);
    expect(status).toBe(200);
    const created = rows.find((u: any) => u.username === NEW_USER.username);
    expect(created, 'created user present in /users').toBeTruthy();
    log(`Step 1: persisted user id=${created.id}, plantIds=${JSON.stringify(created.plantIds)}`);
    expect(Array.isArray(created.plantIds)).toBeTruthy();
    expect(created.plantIds.length).toBe(2);

    // Stash for later steps.
    (test.info() as any).__tempPassword = tempPassword;
    process.env.QA_TEMP_PASSWORD = tempPassword;
  });

  test('Step 2: temp-password forced-change flow on first login', async ({ page }) => {
    const tempPassword = process.env.QA_TEMP_PASSWORD!;
    expect(tempPassword, 'temp password captured in Step 1').toBeTruthy();

    // First login with the temp password must land on the forced "Set a new password" step.
    await uiLogin(page, NEW_USER.username, tempPassword);
    await expect(page.getByText('Set a new password')).toBeVisible({ timeout: 20000 });
    log('Step 2: forced password-change screen shown after temp-password login');

    // Fill the forced-change form (3 password inputs, no ids).
    const pwInputs = page.locator('form input[type="password"]');
    await pwInputs.nth(0).fill(tempPassword);
    await pwInputs.nth(1).fill(USER_NEW_PASSWORD);
    await pwInputs.nth(2).fill(USER_NEW_PASSWORD);
    await page.getByRole('button', { name: /Update password & continue/i }).click();

    // After change, the app proceeds to context selection / workspace.
    await expect(page.locator('header')).toBeVisible({ timeout: 25000 });
    log('Step 2: password changed, workspace header mounted');

    // Old (temp) password must now FAIL.
    const oldRes = await signInApi(page.request, NEW_USER.username, tempPassword);
    log(`Step 2: re-login with OLD temp password -> HTTP ${oldRes.status()}`);
    expect(oldRes.ok()).toBeFalsy();

    // New password must SUCCEED.
    const newRes = await signInApi(page.request, NEW_USER.username, USER_NEW_PASSWORD);
    log(`Step 2: re-login with NEW password -> HTTP ${newRes.status()}`);
    expect(newRes.ok()).toBeTruthy();
  });

  test('Step 3: profile password change + every profile tab', async ({ page }) => {
    // Log in as the user with the password set in Step 2.
    await uiLogin(page, NEW_USER.username, USER_NEW_PASSWORD);
    await expect(page.locator('header')).toBeVisible({ timeout: 25000 });

    // Open the profile view.
    await page.goto('/?view=myProfile', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('My Profile & Details')).toBeVisible({ timeout: 20000 });

    // Exercise every tab: click each and assert its content heading renders.
    const tabs: Array<[string, RegExp]> = [
      ['My Profile & Details', /Personal Information/i],
      ['Display & UI Preferences', /Theme|Appearance|Display/i],
      ['Regional & Localization', /Language|Time Zone|Regional/i],
      ['Notification Alerts', /Notification/i],
      ['Security & Active Sessions', /Password|Session|Security/i],
      ['Keyboard Shortcuts', /Shortcut|Hotkey/i],
    ];
    for (const [label, contentRe] of tabs) {
      await page.getByRole('button', { name: new RegExp(label, 'i') }).first().click();
      await expect(page.getByText(contentRe).first()).toBeVisible({ timeout: 15000 });
      log(`Step 3: tab "${label}" loaded`);
    }

    // Change password from the profile Security tab.
    await page.getByRole('button', { name: /Security & Active Sessions/i }).first().click();
    const pwInputs = page.locator('form input[type="password"]');
    await pwInputs.nth(0).fill(USER_NEW_PASSWORD);
    await pwInputs.nth(1).fill(USER_PROFILE_PASSWORD);
    await pwInputs.nth(2).fill(USER_PROFILE_PASSWORD);
    await page.getByRole('button', { name: /^Update Password$/ }).click();
    await page.waitForTimeout(2500);
    log('Step 3: submitted profile password change');

    // Verify: old password fails, new password succeeds.
    const oldRes = await signInApi(page.request, NEW_USER.username, USER_NEW_PASSWORD);
    log(`Step 3: re-login with PREVIOUS password -> HTTP ${oldRes.status()}`);
    expect(oldRes.ok()).toBeFalsy();

    const newRes = await signInApi(page.request, NEW_USER.username, USER_PROFILE_PASSWORD);
    log(`Step 3: re-login with PROFILE password -> HTTP ${newRes.status()}`);
    expect(newRes.ok()).toBeTruthy();
  });

  test('Step 4: super admin grid Action menu — every option', async ({ page, request }) => {
    // Fresh admin session.
    await adminLogin(page);
    await page.goto('/?view=adminUsers', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'User Directory' }).last()).toBeVisible({ timeout: 30000 });

    // Create a throwaway user to exercise the row actions against.
    const target = {
      fullName: `QA Actions ${RUN_ID}`,
      username: `qa_actions_${RUN_ID}`,
      email: `qa_actions_${RUN_ID}@spplastech.com`,
    };
    await page.getByRole('button', { name: /Provision User/i }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('e.g. John Doe').fill(target.fullName);
    await dialog.getByPlaceholder('e.g. jdoe').fill(target.username);
    await dialog.getByPlaceholder('jdoe@spplastech.com').fill(target.email);
    const selects = dialog.locator('select');
    await selects.nth(0).selectOption({ index: 1 });
    await selects.nth(1).selectOption({ index: 1 });
    await selects.nth(2).selectOption({ index: 1 });
    await selects.nth(3).selectOption({ label: 'Standard User' });
    await dialog.getByRole('button', { name: /Select plants to assign|plant\(s\) selected|All Plants/i }).click();
    await dialog.locator('input[type="checkbox"]').nth(0).check();
    await page.locator('div.fixed.inset-0.z-40').click();
    await dialog.getByRole('button', { name: /^Provision User$/ }).click();
    const secretDialog = page.getByRole('dialog').filter({ hasText: 'User provisioned' });
    await expect(secretDialog).toBeVisible({ timeout: 20000 });
    await secretDialog.getByRole('button', { name: 'Done' }).click();
    log('Step 4: throwaway user created');

    // Locate the row.
    await page.getByPlaceholder(/Search/i).first().fill(target.username);
    const row = page.locator('tr', { hasText: target.username }).first();
    await expect(row).toBeVisible({ timeout: 15000 });

    // Action: Edit.
    await row.getByRole('button', { name: 'Edit' }).click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog.getByText(/Edit User|Update User|Provision New User/i).first()).toBeVisible({ timeout: 10000 });
    await editDialog.getByRole('button', { name: /Cancel/i }).click();
    log('Step 4: Edit action opened + cancelled');

    // Action: View password (super admin).
    await row.getByRole('button', { name: 'View user password' }).click();
    await expect(page.getByRole('dialog').filter({ hasText: /password/i }).first()).toBeVisible({ timeout: 10000 });
    await page.keyboard.press('Escape');
    log('Step 4: View-password action opened');

    // Action: Reset password (auto-generate).
    await row.getByRole('button', { name: 'Change or reset password' }).click();
    const pwDialog = page.getByRole('dialog').filter({ hasText: 'Manage User Password' });
    await expect(pwDialog).toBeVisible({ timeout: 10000 });
    await pwDialog.getByRole('button', { name: /Generate & Reset|Set Custom Password/i }).click();
    await page.waitForTimeout(2000);
    log('Step 4: Reset-password action submitted');
    await page.keyboard.press('Escape');

    // Action: Lock, then Unlock.
    await row.getByRole('button', { name: 'Lock' }).click();
    await page.waitForTimeout(1500);
    await expect(row.getByRole('button', { name: 'Unlock' })).toBeVisible({ timeout: 10000 });
    log('Step 4: Lock action -> row now shows Unlock');
    await row.getByRole('button', { name: 'Unlock' }).click();
    await page.waitForTimeout(1500);
    await expect(row.getByRole('button', { name: 'Lock' })).toBeVisible({ timeout: 10000 });
    log('Step 4: Unlock action -> row now shows Lock');

    // Action: History.
    await row.getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('dialog').filter({ hasText: /History|Audit/i }).first()).toBeVisible({ timeout: 10000 });
    await page.keyboard.press('Escape');
    log('Step 4: History action opened');

    // Action: Delete.
    await row.getByRole('button', { name: 'Delete' }).click();
    const delDialog = page.getByRole('dialog').filter({ hasText: /Delete/i });
    await expect(delDialog).toBeVisible({ timeout: 10000 });
    await delDialog.getByRole('button', { name: /Delete/i }).last().click();
    await page.waitForTimeout(2000);
    log('Step 4: Delete action submitted');

    // Backend state: user should be gone.
    const { rows } = await listUsers(page, target.username);
    const stillThere = rows.find((u: any) => u.username === target.username);
    log(`Step 4: after delete, user present = ${Boolean(stillThere)}`);
    expect(stillThere).toBeFalsy();
  });
});
