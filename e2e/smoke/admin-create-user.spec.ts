import { test, expect } from '@playwright/test';

/**
 * Task-1: create one new user via the admin screen, selecting ALL fields.
 *
 * Flow exercised (matches the current AdminUsersView implementation):
 *   1. Navigate to the User Directory (view=adminUsers).
 *   2. Click "Provision User" to open the Provision New User dialog.
 *   3. Fill every field: Full Name, Username, Email, Phone, Designation,
 *      Department, Shift, Role, and Assigned Plant Access (all plants).
 *   4. Submit and assert the "User provisioned" credentials dialog appears
 *      with a temporary password.
 *   5. Assert the new user now appears in the directory table.
 *
 * This reuses the authenticated storage state (no fragile login fill).
 */

const RUN_ID = Date.now().toString(36);
const NEW_USER = {
  fullName: `E2E Provisioned ${RUN_ID}`,
  username: `e2e_user_${RUN_ID}`,
  email: `e2e_user_${RUN_ID}@spplastech.com`,
  phone: '+91 98765 43210',
};

test.describe('Admin — provision a new user with all fields', () => {
  test('creates a user selecting every field', async ({ page }) => {
    // 1. Land on the User Directory. The heading appears twice (sidebar nav +
    // page header), so scope to the page-level heading (the larger one).
    await page.goto('/?view=adminUsers', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'User Directory' }).last()).toBeVisible({ timeout: 30000 });

    // 2. Open the Provision New User dialog.
    await page.getByRole('button', { name: /Provision User/i }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Provision New User')).toBeVisible({ timeout: 10000 });

    // 3. Fill every field.
    await dialog.getByPlaceholder('e.g. John Doe').fill(NEW_USER.fullName);
    await dialog.getByPlaceholder('e.g. jdoe').fill(NEW_USER.username);
    await dialog.getByPlaceholder('jdoe@spplastech.com').fill(NEW_USER.email);
    await dialog.getByPlaceholder('+91 98765 43210').fill(NEW_USER.phone);

    // Designation / Department / Shift are <select> elements. Pick the first
    // real option (index 1) so a concrete value is chosen for each.
    const selects = dialog.locator('select');
    // Order in the form: Designation, Department, Shift, Role.
    await selects.nth(0).selectOption({ index: 1 }); // Designation
    await selects.nth(1).selectOption({ index: 1 }); // Department
    await selects.nth(2).selectOption({ index: 1 }); // Shift
    // Role: pick the least-privileged assignable role. Selecting a
    // higher-privilege role (e.g. Super Administrator) is rejected by the
    // server's assertAssignable guard with HTTP 400.
    await selects.nth(3).selectOption({ label: 'Standard User' });

    // Assigned Plant Access: open the dropdown and click "All" to select every
    // plant. The popover renders a full-screen backdrop (fixed inset-0 z-40)
    // that intercepts pointer events, so dismiss it by clicking the backdrop
    // rather than the trigger button.
    await dialog.getByRole('button', { name: /Select plants to assign|plant\(s\) selected|All Plants/i }).click();
    await dialog.getByRole('button', { name: 'All', exact: true }).click();
    await expect(dialog.getByText(/All Plants \(\d+\) Selected/)).toBeVisible();
    await page.locator('div.fixed.inset-0.z-40').click();

    // 4. Submit.
    await dialog.getByRole('button', { name: /^Provision User$/ }).click();

    // The credentials dialog ("User provisioned") must appear with a temp password.
    const secretDialog = page.getByRole('dialog').filter({ hasText: 'User provisioned' });
    await expect(secretDialog).toBeVisible({ timeout: 20000 });
    await expect(secretDialog.getByText(NEW_USER.username)).toBeVisible();
    // A non-empty temporary password is shown.
    const shownPassword = await secretDialog.locator('.font-mono').first().innerText();
    expect(shownPassword.trim().length).toBeGreaterThan(0);
    await secretDialog.getByRole('button', { name: 'Done' }).click();

    // 5. The new user appears in the directory.
    await page.getByPlaceholder(/Search/i).first().fill(NEW_USER.username);
    await expect(page.getByText(NEW_USER.fullName)).toBeVisible({ timeout: 15000 });
  });
});
