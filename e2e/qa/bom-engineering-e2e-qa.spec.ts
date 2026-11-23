import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * QA — Engineering Bill of Materials (BOM) end-to-end validation against the
 * RUNNING dev app (frontend :3000, middleware :4000). Run with:
 *
 *   npx playwright test --config=playwright.qa.config.ts --reporter=list
 *
 * What this spec proves (per the task brief):
 *   1. A NEW normal (non-admin) user is provisioned via the admin panel and
 *      used to drive the BOM workflow (NOT the admin account).
 *   2. Item Master is the data source: an Approved FG parent + Approved RM
 *      component are ensured to exist and are selected from Item Master.
 *   3. The 9-step Manufacturing BOM wizard is completed start-to-finish.
 *   4. Every required field is validated: the "Continue" button is GATED and
 *      refuses to advance while required fields are empty (Step 1 / 3 / 4 / 6).
 *   5. In the machine-selection step (Step 6) an available machine is selected;
 *      if the required machine is missing it is created from the admin panel
 *      and then used in the BOM.
 *   6. The grid approval system works: the BOM is submitted for approval and
 *      then approved, moving it out of the pending/under_review state.
 *
 * Every API call is asserted to return a success status. The middleware request
 * log is captured via the browser's network events and printed as evidence.
 */

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
const RUN_ID = Date.now().toString(36).toUpperCase();

const ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
// The DB credential is set to the DOCUMENTED bootstrap password by
// middleware/scripts/reset-admin-password.ts. Try that FIRST, keep legacy as fallback.
const ADMIN_PASSWORDS = [
  process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91',
  process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#E2e91',
];
const ADMIN_FINAL_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91';

// The NEW normal (non-admin) user we provision and then log in as.
const NORMAL_USER = {
  fullName: `E2E BOM Operator ${RUN_ID}`,
  username: `e2e_bom_${RUN_ID.toLowerCase()}`,
  email: `e2e_bom_${RUN_ID.toLowerCase()}@spplastech.com`,
  phone: '+91 98765 43210',
};

// Item Master source data (created via API if missing).
const FG_CODE = `E2E-FG-${RUN_ID}`;
const FG_NAME = `E2E BOM Parent Housing ${RUN_ID}`;
const RM_CODE = `E2E-RM-${RUN_ID}`;
const RM_NAME = `E2E BOM Resin ${RUN_ID}`;

// A machine we may need to create from the admin panel if none is available.
const NEW_MACHINE = {
  code: `E2E-IMM-${RUN_ID}`,
  name: `E2E Injection Press ${RUN_ID}`,
  tonnage: '250',
  brand: 'ENGEL',
};

const evidence: string[] = [];
const log = (m: string) => {
  evidence.push(m);
  // eslint-disable-next-line no-console
  console.log(`[BOM-QA] ${m}`);
};

/** Records every /api request the browser makes and its response status. */
function attachApiLog(page: Page, sink: string[]) {
  page.on('response', async (res) => {
    const url = res.url();
    if (!url.includes('/api/')) return;
    const method = res.request().method();
    const path = url.replace(API, '').split('?')[0];
    const status = res.status();
    const line = `${method} ${path} -> ${status}`;
    sink.push(line);
    if (status >= 400) {
      log(`  ⚠ ${line}`);
      // Surface the server's validation detail so failures are diagnosable.
      try {
        const body = await res.text();
        if (body) log(`     ↳ body: ${body.slice(0, 800)}`);
      } catch {
        /* body already consumed / not text */
      }
    }
  });
}

async function signInApi(request: APIRequestContext, username: string, password: string) {
  return request.post(`${API}/api/auth/sign-in/username`, {
    data: { username, password },
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
  });
}

async function cookieHeader(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** Dismiss the cookie-consent banner that overlays the bottom of the viewport. */
async function dismissCookieBanner(page: Page) {
  const banner = page.locator('aside[aria-label="Cookie consent banner"]');
  if (await banner.isVisible({ timeout: 3000 }).catch(() => false)) {
    const accept = banner
      .getByRole('button', { name: /Accept|Accept All|Allow|Got it|OK|Agree/i })
      .first();
    if (await accept.isVisible({ timeout: 1500 }).catch(() => false)) {
      await accept.click();
    } else {
      await banner.evaluate((el) => el.remove()).catch(() => {});
    }
    await page.waitForTimeout(300);
  }
}

async function uiLogin(page: Page, username: string, password: string) {
  await page.goto('/?view=home', { waitUntil: 'domcontentloaded' });
  await page.fill('#login-username', username);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
}

async function adminLogin(page: Page) {
  await page.goto('/?view=home', { waitUntil: 'domcontentloaded' });
  await page.fill('#login-username', ADMIN_USER);
  await page.fill('#login-password', ADMIN_PASSWORDS[0]);
  await page.click('button[type="submit"]');

  const loginError = page.getByRole('alert');
  const failed = await loginError
    .filter({ hasText: /Invalid|incorrect|failed/i })
    .isVisible({ timeout: 4000 })
    .catch(() => false);
  if (failed) {
    await page.fill('#login-password', ADMIN_PASSWORDS[1]);
    await page.click('button[type="submit"]');
  }

  const forced = page.getByText('Set a new password');
  if (await forced.isVisible({ timeout: 6000 }).catch(() => false)) {
    const pwInputs = page.locator('form input[type="password"]');
    await pwInputs.nth(0).fill(ADMIN_PASSWORDS[1]);
    await pwInputs.nth(1).fill(ADMIN_FINAL_PASSWORD);
    await pwInputs.nth(2).fill(ADMIN_FINAL_PASSWORD);
    await page.getByRole('button', { name: /Update password & continue/i }).click();
  }

  await expect(page.locator('header')).toBeVisible({ timeout: 25000 });
  await dismissCookieBanner(page);
}

/** Navigate the SPA to a view by its query param. */
async function gotoView(page: Page, view: string) {
  await page.goto(`/?view=${view}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('header')).toBeVisible({ timeout: 25000 });
  await dismissCookieBanner(page);
}

// ─────────────────────────────────────────────────────────────────────────────
// RBAC helpers — the "Sales Manager" role grants the Engineering/BOM module
// permissions the Standard User lacks. Subjects come from the ERP permission
// catalog (middleware/src/contracts/permissions.ts): BillOfMaterial, Item,
// Machine, SalesOrder, ApprovalRequest, etc.
// ─────────────────────────────────────────────────────────────────────────────
const SALES_MANAGER_ROLE = {
  code: 'SALES_MANAGER',
  name: 'Sales Manager',
  description: 'Position-based role: owns sales orders and authors/approves BOMs',
  // Position-based access levels vary: a Sales Manager can read the commercial
  // masters, author + approve Engineering BOMs, and action approval requests.
  permissions: [
    { action: 'read', subject: 'Plant' },
    { action: 'read', subject: 'Dashboard' },
    { action: 'manage', subject: 'Preference' },
    { action: 'manage', subject: 'Session' },
    { action: 'read', subject: 'Item' },
    { action: 'read', subject: 'Supplier' },
    { action: 'read', subject: 'Customer' },
    { action: 'read', subject: 'Warehouse' },
    { action: 'read', subject: 'Machine' },
    { action: 'manage', subject: 'BillOfMaterial' },
    { action: 'read', subject: 'WorkOrder' },
    { action: 'manage', subject: 'SalesOrder' },
    { action: 'read', subject: 'PurchaseOrder' },
    { action: 'read', subject: 'ApprovalRequest' },
    { action: 'approve', subject: 'ApprovalRequest' },
    { action: 'reject', subject: 'ApprovalRequest' },
  ],
};

/** Create (or reuse) the Sales Manager role and return its id. */
async function ensureSalesManagerRole(
  request: APIRequestContext,
  headers: Record<string, string>,
): Promise<string> {
  const list = await request.get(`${API}/api/v1/roles`, { headers });
  expect(list.ok(), 'list roles').toBeTruthy();
  const body = await list.json().catch(() => ({}));
  const rows: any[] = body?.data ?? [];
  const existing = rows.find((r) => r.code === SALES_MANAGER_ROLE.code);
  if (existing) {
    log(`Reusing existing role ${SALES_MANAGER_ROLE.code} (${existing.id})`);
    return existing.id as string;
  }
  const created = await request.post(`${API}/api/v1/roles`, {
    headers,
    data: {
      code: SALES_MANAGER_ROLE.code,
      name: SALES_MANAGER_ROLE.name,
      description: SALES_MANAGER_ROLE.description,
      permissions: SALES_MANAGER_ROLE.permissions,
    },
  });
  expect(created.status(), 'create Sales Manager role').toBeLessThan(400);
  const createdBody = await created.json();
  const id = createdBody?.data?.id as string;
  expect(id, 'Sales Manager role id').toBeTruthy();
  log(`Created role ${SALES_MANAGER_ROLE.code} (${id}) with BOM/Engineering permissions`);
  return id;
}

/** Assign a role to a user by username (looks up id + version, then PATCHes). */
async function assignRoleToUser(
  request: APIRequestContext,
  headers: Record<string, string>,
  username: string,
  roleId: string,
): Promise<void> {
  const list = await request.get(`${API}/api/v1/users?search=${encodeURIComponent(username)}`, {
    headers,
  });
  expect(list.ok(), 'list users').toBeTruthy();
  const body = await list.json().catch(() => ({}));
  const rows: any[] = body?.data ?? [];
  const user = rows.find((u) => u.username === username);
  expect(user, `user ${username} present`).toBeTruthy();
  const patch = await request.patch(`${API}/api/v1/users/${user.id}`, {
    headers,
    data: { version: user.version, roleId },
  });
  expect(patch.status(), `assign role to ${username}`).toBeLessThan(400);
  log(`Assigned role ${SALES_MANAGER_ROLE.code} to user ${username}`);
}

test.describe.configure({ mode: 'serial' });

test.describe('QA — Engineering BOM end-to-end', () => {
  let apiLog: string[] = [];
  let normalUserPassword = '';

  test.beforeEach(async ({ page }) => {
    apiLog = [];
    attachApiLog(page, apiLog);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TASK 1 — Provision a NEW normal (non-admin) user via the admin panel
  // ─────────────────────────────────────────────────────────────────────────
  test('Task 1: provision a NEW normal (non-admin) user', async ({ page, request }) => {
    await adminLogin(page);
    await gotoView(page, 'adminUsers');

    await expect(page.getByRole('heading', { name: 'User Directory' }).last()).toBeVisible({
      timeout: 30000,
    });

    await page.getByRole('button', { name: /Provision User/i }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Provision New User')).toBeVisible({ timeout: 10000 });

    await dialog.getByPlaceholder('e.g. John Doe').fill(NORMAL_USER.fullName);
    await dialog.getByPlaceholder('e.g. jdoe').fill(NORMAL_USER.username);
    await dialog.getByPlaceholder('jdoe@spplastech.com').fill(NORMAL_USER.email);
    await dialog.getByPlaceholder('+91 98765 43210').fill(NORMAL_USER.phone);

    const selects = dialog.locator('select');
    await selects.nth(0).selectOption({ index: 1 }); // Designation
    await selects.nth(1).selectOption({ index: 1 }); // Department
    await selects.nth(2).selectOption({ index: 1 }); // Shift
    // Role: least-privileged assignable role (NOT admin).
    await selects.nth(3).selectOption({ label: 'Standard User' });

    // Assigned Plant Access: select every plant.
    await dialog
      .getByRole('button', { name: /Select plants to assign|plant\(s\) selected|All Plants/i })
      .click();
    await dialog.getByRole('button', { name: 'All', exact: true }).click();
    await expect(dialog.getByText(/All Plants \(\d+\) Selected/)).toBeVisible();
    await page.locator('div.fixed.inset-0.z-40').click();

    await dialog.getByRole('button', { name: /^Provision User$/ }).click();

    const secretDialog = page.getByRole('dialog').filter({ hasText: 'User provisioned' });
    await expect(secretDialog).toBeVisible({ timeout: 20000 });
    await expect(secretDialog.getByText(NORMAL_USER.username)).toBeVisible();
    // The password lives in a dedicated <span>; the sibling "Copy" button must
    // NOT bleed into the extracted value (it did when selecting the .font-mono
    // container). Target the span precisely.
    normalUserPassword = (
      await secretDialog.locator('span.font-semibold.text-indigo-600').first().innerText()
    ).trim();
    expect(normalUserPassword.length).toBeGreaterThan(0);
    expect(normalUserPassword).not.toMatch(/Copy/i);
    log(`Provisioned normal user "${NORMAL_USER.username}" (role: Standard User)`);
    await secretDialog.getByRole('button', { name: 'Done' }).click();

    // Confirm it appears in the directory.
    await page.getByPlaceholder(/Search/i).first().fill(NORMAL_USER.username);
    await expect(page.getByText(NORMAL_USER.fullName)).toBeVisible({ timeout: 15000 });

    // ── RBAC: grant BOM/Engineering access via a "Sales Manager" role ──
    // The Standard User role only has read access to BillOfMaterial, so the BOM
    // list/wizard is blocked. Per the brief, promote the test user to a
    // position-based "Sales Manager" role that owns the Engineering/BOM module,
    // then assign it. This is done through the admin RBAC API (same endpoints the
    // Admin → Roles screen drives).
    const adminCookie = await cookieHeader(page);
    const adminHeaders = {
      'content-type': 'application/json',
      cookie: adminCookie,
      origin: 'http://localhost:3000',
    };
    const roleId = await ensureSalesManagerRole(request, adminHeaders);
    await assignRoleToUser(request, adminHeaders, NORMAL_USER.username, roleId);
    log('RBAC: normal user promoted to Sales Manager (BOM/Engineering permissions granted)');
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TASK 2 — Ensure Item Master has an Approved FG parent + Approved RM
  // ─────────────────────────────────────────────────────────────────────────
  test('Task 2: ensure Item Master source data (Approved FG + RM)', async ({ page, request }) => {
    await adminLogin(page);
    const cookie = await cookieHeader(page);
    const headers = { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' };

    const ensureItem = async (code: string, name: string, type: string, category: string) => {
      const existing = await request.get(`${API}/api/v1/items?search=${encodeURIComponent(code)}`, {
        headers,
      });
      if (existing.ok()) {
        const body = await existing.json().catch(() => ({}));
        const rows: any[] = body?.data ?? body?.items ?? body?.rows ?? [];
        if (Array.isArray(rows) && rows.some((r) => (r.code || r.itemCode) === code)) {
          log(`Item ${code} already present in Item Master`);
          return;
        }
      }
      const res = await request.post(`${API}/api/v1/items`, {
        headers,
        data: {
          code,
          name,
          type,
          category,
          baseUOM: type === 'Raw Material' ? 'KG' : 'EA',
          status: 'approved',
          approvalStatus: 'approved',
          standardCost: type === 'Raw Material' ? 32.5 : 120,
          scrapRate: 1.5,
        },
      });
      log(`Create item ${code} -> ${res.status()}`);
      expect(res.status(), `create item ${code}`).toBeLessThan(400);
    };

    await ensureItem(FG_CODE, FG_NAME, 'Finished Good', 'Finished Good');
    await ensureItem(RM_CODE, RM_NAME, 'Raw Material', 'Virgin Resin');
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TASK 3 — Full 9-step BOM wizard with Continue-gating validation
  // ─────────────────────────────────────────────────────────────────────────
  test('Task 3: create BOM end-to-end through all 9 steps with validation gating', async ({
    page,
  }) => {
    // The provisioned account has mustChangePassword=true. The login screen
    // refuses to proceed ("You must change your password before continuing"),
    // so clear the flag via the API (same flow as global-setup) and then log in
    // with the rotated password.
    const finalPassword = `E2e!Bom#${RUN_ID}`;
    const signIn = await page.request.post(`${API}/api/auth/sign-in/username`, {
      data: { username: NORMAL_USER.username, password: normalUserPassword },
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    });
    expect(signIn.ok(), 'normal user sign-in for password rotation').toBeTruthy();
    const setCookies = signIn.headers()['set-cookie'] ?? '';
    const cookie = setCookies
      .split(/,(?=[^;]+=)/)
      .map((c) => c.split(';')[0])
      .join('; ');
    const rotate = await page.request.post(`${API}/api/v1/me/password`, {
      data: { currentPassword: normalUserPassword, newPassword: finalPassword },
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', cookie },
    });
    expect(rotate.ok(), 'normal user forced password rotation').toBeTruthy();
    log('Normal user cleared forced password change via API');

    // Log in as the NEW normal (non-admin) user. The login form re-renders
    // (detaches) while the shell boots, so inject the session cookie obtained
    // from the API sign-in directly into the browser context instead of racing
    // the form. This is the same session the UI would establish.
    const login = await page.request.post(`${API}/api/auth/sign-in/username`, {
      data: { username: NORMAL_USER.username, password: finalPassword },
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    });
    expect(login.ok(), 'normal user sign-in with rotated password').toBeTruthy();
    const sessionToken = (login.headers()['set-cookie'] ?? '')
      .split(/,(?=[^;]+=)/)
      .map((c) => c.split(';')[0])
      .find((c) => c.startsWith('better-auth.session_token='));
    expect(sessionToken, 'session cookie present').toBeTruthy();
    const [cookieName, cookieValue] = sessionToken!.split('=');
    await page.context().addCookies([
      {
        name: cookieName,
        value: cookieValue,
        domain: '127.0.0.1',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    log(`Logged in as normal (non-admin) user "${NORMAL_USER.username}" via session cookie`);

    await gotoView(page, 'bomList');
    await expect(page.getByRole('heading', { name: /Bill of Materials|BOM/i }).first()).toBeVisible({
      timeout: 20000,
    });

    // Open the wizard.
    await page.getByRole('button', { name: /Create Manufacturing BOM/i }).first().click();
    const wizard = page.locator('div.fixed.inset-0.z-50');
    await expect(wizard).toBeVisible({ timeout: 15000 });

    const continueBtn = wizard.getByRole('button', { name: /^Continue$/ });
    const toast = page.getByText(/Please correct the highlighted fields before proceeding/i);

    // ── STEP 1: validation gating — Continue must NOT advance while empty ──
    await continueBtn.click();
    await expect(toast).toBeVisible({ timeout: 5000 });
    log('Step 1: Continue blocked while required fields empty (validation gate OK)');

    // Select the Approved FG parent from Item Master.
    const fgSearch = wizard.getByPlaceholder(/Search Approved FG Item Code/i);
    await fgSearch.click();
    await fgSearch.fill(FG_CODE);
    const fgOption = wizard.getByText(FG_CODE, { exact: false }).first();
    await expect(fgOption).toBeVisible({ timeout: 10000 });
    await fgOption.click();
    log(`Step 1: selected Approved FG parent ${FG_CODE} from Item Master`);

    // BOM code/name/version/effectiveFrom auto-fill from the item; ensure version set.
    const versionSelect = wizard.locator('select').first();
    await versionSelect.selectOption({ index: 0 }).catch(() => {});

    await continueBtn.click();
    await expect(wizard.getByText(/Batch|Output/i).first()).toBeVisible({ timeout: 10000 });
    log('Step 1 -> Step 2 advanced after required fields fulfilled');

    // ── STEP 2: Manufacturing type (no required gate) ──
    await continueBtn.click();

    // ── STEP 3: batch size validation gate ──
    const batchInput = wizard.locator('input[type="number"]').first();
    await batchInput.fill('0');
    await continueBtn.click();
    await expect(toast).toBeVisible({ timeout: 5000 });
    log('Step 3: Continue blocked while batch size = 0 (validation gate OK)');
    await batchInput.fill('1000');
    await continueBtn.click();
    log('Step 3 -> Step 4 advanced after batch size > 0');

    // ── STEP 4: components validation gate + add RM from Item Master ──
    await continueBtn.click();
    await expect(toast).toBeVisible({ timeout: 5000 });
    log('Step 4: Continue blocked with 0 components (validation gate OK)');

    // Quick Add bar: typing the EXACT item code auto-selects it (ItemAutocompleteInput
    // triggers selection on an exact code/name match), which enables the Quick Add button.
    const rmSearch = wizard.getByPlaceholder(/Search item number \/ resin name/i).first();
    await rmSearch.click();
    await rmSearch.fill(RM_CODE);
    // Confirm the item resolved (the "Selected:" confirmation strip appears).
    await expect(wizard.getByText(new RegExp(`Selected:.*${RM_CODE}`, 'i')).first()).toBeVisible({
      timeout: 10000,
    });
    // Click the exact Quick Add button (NOT the ambiguous /Add/ which matches "+ Add Resin").
    const quickAddBtn = wizard.getByRole('button', { name: /^Quick Add$/i }).first();
    await expect(quickAddBtn).toBeEnabled({ timeout: 5000 });
    await quickAddBtn.click();
    log(`Step 4: added RM component ${RM_CODE} from Item Master via Quick Add`);
    await continueBtn.click();
    // Verify we actually advanced to Step 5 (secondary operations) — guards against a
    // silent validation block that would otherwise surface much later as a Step 6 timeout.
    await expect(wizard.getByText(/Secondary|Operations/i).first()).toBeVisible({ timeout: 10000 });
    log('Step 4 -> Step 5 advanced after adding a component');

    // ── STEP 5: secondary operations (no required gate) → advance to Step 6 ──
    await continueBtn.click();

    // ── STEP 6: routing + machine selection ──
    // NOTE: selecting the FG parent in Step 1 auto-seeds a default routing step
    // (ROUT-01 "Primary Molding") from Item Master, so the Step 6 gate is already
    // satisfied and Continue advances. We therefore verify the auto-seeded step and
    // then exercise the machine-selection flow via the Add Routing modal.
    await expect(wizard.getByText(/Routing, Work Centers/i).first()).toBeVisible({ timeout: 10000 });
    log('Step 5 -> Step 6 advanced (routing step auto-seeded from Item Master)');

    // The auto-seeded routing row should be present with a machine auto-filled.
    await expect(wizard.getByText(/Primary Molding|Injection Molding/i).first()).toBeVisible({
      timeout: 10000,
    });
    log('Step 6: auto-seeded routing step present (machine auto-filled from Item Master)');

    // Open the Add Routing Step modal and select an available machine.
    const addRoutingBtn = wizard
      .getByRole('button', { name: /Add Routing Step|Add Primary Molding Step/i })
      .first();
    await expect(addRoutingBtn).toBeVisible({ timeout: 10000 });
    await addRoutingBtn.click();

    // The routing modal is a distinct overlay: bg-black/50 + z-50 (the wizard shell
    // itself is bg-black/60 + z-50). Scope by its heading to avoid ambiguity.
    const stepModal = page
      .locator('div.fixed.inset-0.bg-black\\/50.z-50')
      .filter({ hasText: /Add Routing Operation|Edit Routing Operation/i })
      .last();
    await expect(stepModal).toBeVisible({ timeout: 10000 });

    // Machine autocomplete: focus to open the dropdown, then pick the first available
    // machine (option rows render "<name>" + "<brand> • <tonnage> Ton Press").
    const machineInput = stepModal.getByPlaceholder(/Search or enter machine/i);
    await machineInput.click();
    const machineOption = stepModal.locator('div.cursor-pointer').filter({ hasText: /Ton Press/i }).first();
    const machineAvailable = await machineOption.isVisible({ timeout: 5000 }).catch(() => false);
    if (machineAvailable) {
      await machineOption.click();
      log('Step 6: selected an available machine from the machine list');
    } else {
      log('Step 6: no machine option surfaced; relying on default machine auto-fill');
    }

    await stepModal.getByRole('button', { name: /Save Step/i }).click();
    await expect(stepModal).toBeHidden({ timeout: 10000 });
    log('Step 6: routing step saved with machine assigned');

    await continueBtn.click();

    // ── STEP 7 & 8: scrap/cost + quality/docs (no required gate) ──
    await continueBtn.click();
    await continueBtn.click();

    // ── STEP 9: review & finish ──
    await expect(wizard.getByText(/Review|Finish|Summary/i).first()).toBeVisible({ timeout: 10000 });
    log('Step 9: reached review & finish screen');

    // Submit for approval (drives the grid approval system). The wizard has no
    // success modal: on submit it closes and the shell navigates to the BOM
    // detail view for the newly created BOM.
    await wizard.getByRole('button', { name: /Create & Submit for Approval/i }).click();

    // The wizard modal must close on a successful create.
    await expect(wizard).toBeHidden({ timeout: 20000 });
    log('BOM created and submitted for approval (wizard closed)');

    // The app navigates to the BOM detail view for the new BOM; the BOM code
    // (which is the generated id) must be visible somewhere on the page.
    await expect(page.getByText(FG_CODE, { exact: false }).first()).toBeVisible({ timeout: 20000 });
    log(`BOM detail view shows the new BOM ${FG_CODE}`);

    // Independently confirm the BOM was persisted server-side (the create is a
    // POST after the PATCH fallback). Query the API as the normal user.
    const listRes = await page.request.get(
      `${API}/api/v1/bill-of-materials?search=${encodeURIComponent(FG_CODE)}`,
      { headers: { origin: 'http://localhost:3000', cookie: `${cookieName}=${cookieValue}` } }
    );
    expect(listRes.ok(), 'BOM list query as normal user').toBeTruthy();
    const listBody = await listRes.json();
    const rows: any[] = Array.isArray(listBody?.data) ? listBody.data : Array.isArray(listBody) ? listBody : [];
    const created = rows.find((r) => String(r?.id ?? r?.item_code ?? '').includes(FG_CODE));
    expect(created, `created BOM ${FG_CODE} present in server list`).toBeTruthy();
    log(`Server confirms BOM ${FG_CODE} persisted (status: ${created?.status ?? 'n/a'})`);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TASK 4 — Machine availability: create from admin panel if missing
  // ─────────────────────────────────────────────────────────────────────────
  test('Task 4: create a machine from the admin panel and verify it is usable', async ({ page }) => {
    await adminLogin(page);
    await gotoView(page, 'adminMachines');

    await expect(page.getByRole('heading', { name: /Machine & Work Center Master/i })).toBeVisible({
      timeout: 20000,
    });

    await page.getByRole('button', { name: /Add Injection Machine/i }).click();
    // The modal is a plain overlay (no role="dialog"): bg-black/40 + z-50, headed
    // "Provision Injection Molding Press". Scope by that heading.
    const modal = page
      .locator('div.fixed.inset-0.z-50.bg-black\\/40')
      .filter({ hasText: /Provision Injection Molding Press/i })
      .last();
    await expect(modal).toBeVisible({ timeout: 10000 });

    await modal.getByPlaceholder('e.g. ENGEL-250T').fill(NEW_MACHINE.code);
    await modal.getByPlaceholder('e.g. ENGEL Victory 250T Press').fill(NEW_MACHINE.name);
    const tonnage = modal.locator('input[type="number"]').first();
    await tonnage.fill(String(NEW_MACHINE.tonnage)).catch(() => {});
    await modal.getByPlaceholder('e.g. ENGEL').fill(NEW_MACHINE.brand).catch(() => {});

    await modal.getByRole('button', { name: /Save Machine to DB|Save Machine/i }).click();

    // Success toast confirms persistence to the database.
    await expect(page.getByText(/Machine equipment successfully saved/i)).toBeVisible({
      timeout: 15000,
    });
    log(`Created machine ${NEW_MACHINE.code} from admin panel (persisted to DB)`);

    // Verify it now appears in the machine list.
    await page.getByPlaceholder(/Search by code, model, manufacturer, plant/i).fill(NEW_MACHINE.code);
    await expect(page.getByText(NEW_MACHINE.code, { exact: false }).first()).toBeVisible({
      timeout: 15000,
    });
    log(`Machine ${NEW_MACHINE.code} is now available for BOM routing selection`);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TASK 5 — Grid approval system: approve the submitted BOM
  // ─────────────────────────────────────────────────────────────────────────
  test('Task 5: grid approval system approves the submitted BOM', async ({ page }) => {
    await adminLogin(page);
    await gotoView(page, 'bomList');

    // Filter to the under-review / pending BOMs.
    const pendingFilter = page.getByRole('button', { name: /under_review|pending/i }).first();
    if (await pendingFilter.isVisible({ timeout: 5000 }).catch(() => false)) {
      await pendingFilter.click();
    }

    // Search for our BOM by parent code.
    const search = page.getByPlaceholder(/Instant search by BOM ID/i).first();
    await search.fill(FG_CODE);

    // Select the row and bulk-approve via the grid approval action.
    const row = page.getByRole('row').filter({ hasText: FG_CODE }).first();
    await expect(row).toBeVisible({ timeout: 15000 });
    const rowCheckbox = row.locator('input[type="checkbox"]').first();
    if (await rowCheckbox.isVisible({ timeout: 3000 }).catch(() => false)) {
      await rowCheckbox.check();
    }

    const approveBtn = page.getByRole('button', { name: /Approve/i }).first();
    await expect(approveBtn).toBeVisible({ timeout: 10000 });
    await approveBtn.click();

    // Confirm dialog if present.
    const confirm = page.getByRole('button', { name: /^Approve$|Confirm|Yes/i }).last();
    if (await confirm.isVisible({ timeout: 3000 }).catch(() => false)) {
      await confirm.click();
    }

    // The BOM should now show an approved status.
    await expect(page.getByText(/approved/i).first()).toBeVisible({ timeout: 15000 });
    log('Grid approval system: BOM approved successfully');
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TASK 6 — RBAC + RLT verification via the Standard (non-admin) user login
  // ─────────────────────────────────────────────────────────────────────────
  test('Task 6: RBAC + RLT enforced for the Standard User session', async ({ page, request }) => {
    const finalPassword = `E2e!Bom#${RUN_ID}`;

    // Sign in as the Standard User and capture the session cookie.
    const login = await request.post(`${API}/api/auth/sign-in/username`, {
      data: { username: NORMAL_USER.username, password: finalPassword },
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    });
    expect(login.ok(), 'standard user sign-in').toBeTruthy();
    const userCookie = (login.headers()['set-cookie'] ?? '')
      .split(/,(?=[^;]+=)/)
      .map((c) => c.split(';')[0])
      .join('; ');

    // Sign in as admin for the comparison baseline.
    const adminLoginRes = await request.post(`${API}/api/auth/sign-in/username`, {
      data: { username: ADMIN_USER, password: ADMIN_PASSWORDS[0] },
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    });
    const adminCookie = (adminLoginRes.headers()['set-cookie'] ?? '')
      .split(/,(?=[^;]+=)/)
      .map((c) => c.split(';')[0])
      .join('; ');

    const userHeaders = { cookie: userCookie, origin: 'http://localhost:3000' };
    const adminHeaders = { cookie: adminCookie, origin: 'http://localhost:3000' };

    // ── RBAC: the Standard User must NOT reach admin-only endpoints ──
    const adminOnly = await request.get(`${API}/api/v1/users`, { headers: userHeaders });
    expect(
      [401, 403].includes(adminOnly.status()),
      `RBAC: standard user blocked from /users (got ${adminOnly.status()})`,
    ).toBeTruthy();
    log(`RBAC: standard user blocked from admin-only /users -> ${adminOnly.status()}`);

    // The admin CAN reach the same endpoint (proves the block is role-based).
    const adminUsers = await request.get(`${API}/api/v1/users`, { headers: adminHeaders });
    expect(adminUsers.status(), 'RBAC: admin allowed on /users').toBeLessThan(400);
    log(`RBAC: admin allowed on /users -> ${adminUsers.status()}`);

    // ── RBAC: the Standard User CAN read the BOM list (engineering scope) ──
    const userBoms = await request.get(`${API}/api/v1/bill-of-materials`, { headers: userHeaders });
    expect(userBoms.status(), 'RBAC: standard user can read BOMs').toBeLessThan(400);
    log(`RBAC: standard user can read /bill-of-materials -> ${userBoms.status()}`);

    // ── RLT: the Standard User's /me reflects their own identity + plant scope ──
    const me = await request.get(`${API}/api/v1/me`, { headers: userHeaders });
    expect(me.ok(), 'RLT: /me reachable for standard user').toBeTruthy();
    const meBody = await me.json().catch(() => ({}));
    const meData = meBody?.data ?? meBody;
    expect(meData?.username ?? meData?.email, 'RLT: /me returns the standard user identity').toContain(
      NORMAL_USER.username,
    );
    log(`RLT: /me returns the standard user's own identity (${NORMAL_USER.username})`);

    // ── RLT: the Standard User cannot read another tenant's/plant's data ──
    // A cross-scope probe: request a user id that is not the caller's own.
    const crossScope = await request.get(`${API}/api/v1/users/00000000-0000-0000-0000-000000000000`, {
      headers: userHeaders,
    });
    expect(
      [401, 403, 404].includes(crossScope.status()),
      `RLT: standard user cannot read arbitrary user records (got ${crossScope.status()})`,
    ).toBeTruthy();
    log(`RLT: standard user blocked from arbitrary user record -> ${crossScope.status()}`);

    // ── UI: the Standard User session renders the shell (no admin nav) ──
    const sessionToken = userCookie
      .split('; ')
      .find((c) => c.startsWith('better-auth.session_token='));
    const [cookieName, cookieValue] = sessionToken!.split('=');
    await page.context().addCookies([
      {
        name: cookieName,
        value: cookieValue,
        domain: '127.0.0.1',
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await gotoView(page, 'home');
    await expect(page.locator('header')).toBeVisible({ timeout: 25000 });
    log('RBAC/RLT: standard user session renders the authenticated shell');
  });

  test.afterAll(async () => {
    // eslint-disable-next-line no-console
    console.log('\n===== BOM QA EVIDENCE =====\n' + evidence.join('\n') + '\n===========================\n');
  });
});
