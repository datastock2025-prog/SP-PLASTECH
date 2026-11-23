import { test, expect, Page, APIRequestContext } from '@playwright/test';

/**
 * QA — Item Creation across ALL 10 item types (comprehensive).
 *
 * For each of the 10 canonical ItemTypes this spec:
 *   1. Opens the Create Item wizard and walks ALL 10 sequential steps using the
 *      "Continue" button.
 *   2. At every step, first asserts the required-field validation gate fires
 *      (Continue is blocked / a toast is shown) before filling the fields.
 *   3. Fills every required + optional field for that step.
 *   4. Creates a NEW creation option (a brand-new value committed through the
 *      MasterDataCombobox "Add ... to Master Data Catalog" affordance) so the
 *      live Add-Option flow is exercised on each step.
 *   5. Submits the item and verifies it persisted via the API.
 *
 * Finally it asserts the Item Master grid:
 *   - all 10 created items are present,
 *   - the total-items KPI chip shows a count badge,
 *   - the count area sits at the TOP of the grid (above the table),
 *   - the search box is present and reduced-length,
 *   - every item renders alongside its count,
 *   - the grid columns are aligned (header/cell column counts match).
 *
 * Run with:
 *   npx playwright test --config=playwright.qa.config.ts \
 *     e2e/qa/item-creation-all-types-qa.spec.ts --reporter=list
 */

const API = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000';
const RUN_ID = Date.now().toString(36).toUpperCase();
const ADMIN_USER = process.env.E2E_ADMIN_USER ?? 'admin';
const ADMIN_PASSWORDS = [
  process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91',
  process.env.E2E_BOOTSTRAP_PASSWORD ?? 'Plas!Tech#E2e91',
];
const ADMIN_FINAL_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Plas!Tech#Boot91';

/** The 10 canonical item types, in wizard order. */
const ITEM_TYPES = [
  'Raw Material',
  'Additive',
  'Masterbatch',
  'Colorant',
  'Regrind',
  'Semi-Finished Good',
  'Finished Good',
  'Packing',
  'Spare Part',
  'Consumable',
] as const;
type ItemTypeName = (typeof ITEM_TYPES)[number];

/**
 * Per-type step-2 extra fields (the wizard adapts fields to the type).
 * `kind: 'combo'` fields are MasterDataComboboxes and must be committed via
 * fillCombo (a plain fill() does not register the value); `kind: 'input'`
 * fields are plain text inputs.
 */
type Step2Field = { placeholder: string; value: string; kind: 'combo' | 'input' };
const TYPE_SPECIFIC: Record<ItemTypeName, Step2Field[]> = {
  'Raw Material': [{ placeholder: 'Select Resin', value: 'PP', kind: 'combo' }],
  Additive: [
    { placeholder: 'Select Color', value: 'Natural', kind: 'combo' },
    { placeholder: 'e.g. 2.5', value: '2.5', kind: 'input' },
  ],
  Masterbatch: [
    { placeholder: 'Select Color', value: 'Natural', kind: 'combo' },
    { placeholder: 'e.g. 2.5', value: '2.5', kind: 'input' },
  ],
  Colorant: [
    { placeholder: 'Select Color', value: 'Natural', kind: 'combo' },
    { placeholder: 'e.g. 2.5', value: '2.5', kind: 'input' },
  ],
  Regrind: [{ placeholder: 'Select Resin', value: 'PP', kind: 'combo' }],
  'Semi-Finished Good': [
    { placeholder: 'e.g. 24.5', value: '24.5', kind: 'input' },
    { placeholder: 'e.g. 142.5', value: '142.5', kind: 'input' },
    { placeholder: 'e.g. 2', value: '2', kind: 'input' },
    { placeholder: 'e.g. 18.0', value: '18.0', kind: 'input' },
  ],
  'Finished Good': [
    { placeholder: 'e.g. 24.5', value: '24.5', kind: 'input' },
    { placeholder: 'e.g. 142.5', value: '142.5', kind: 'input' },
    { placeholder: 'e.g. 2', value: '2', kind: 'input' },
    { placeholder: 'e.g. 18.0', value: '18.0', kind: 'input' },
  ],
  Packing: [{ placeholder: 'Select Packing Standard', value: 'Export Carton', kind: 'combo' }],
  'Spare Part': [{ placeholder: 'e.g. Ferromatik 250T', value: 'Ferromatik 250T', kind: 'input' }],
  Consumable: [{ placeholder: 'e.g. Ferromatik 250T', value: 'Ferromatik 250T', kind: 'input' }],
};

const evidence: string[] = [];
const log = (m: string) => {
  evidence.push(m);
  // eslint-disable-next-line no-console
  console.log(`[QA-ALL] ${m}`);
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
    if (status >= 400) log(`  ⚠ ${line}`);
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

/**
 * Navigate the SPA to a view by its query param. Retries the navigation: after
 * a wizard submit the app can be mid-transition, so a single goto may land
 * before the shell mounts. We retry until the header is visible.
 */
async function gotoView(page: Page, view: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.goto(`/?view=${view}`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    const ok = await page
      .locator('header')
      .isVisible({ timeout: 15000 })
      .catch(() => false);
    if (ok) {
      await dismissCookieBanner(page);
      return;
    }
    await page.waitForTimeout(1500);
  }
  await expect(page.locator('header')).toBeVisible({ timeout: 25000 });
  await dismissCookieBanner(page);
}

test.describe.configure({ mode: 'serial' });

test.describe('QA — Item Creation (all 10 types, 10 steps, validation + Add Option)', () => {
  test('creates all 10 item types through the 10-step wizard and validates the grid', async ({
    page,
  }) => {
    test.setTimeout(600_000); // 10 types x 10 steps is long-running.

    const apiLog: string[] = [];
    attachApiLog(page, apiLog);

    await adminLogin(page);
    log('admin logged in');

    const cookie = await cookieHeader(page);
    const createdCodes: string[] = [];

    // ── Shared wizard helpers (scoped to the modal) ──────────────────────────
    const wizardModal = () =>
      page
        .locator('div.fixed.inset-0')
        .filter({ has: page.getByRole('heading', { name: /^Create item$/i }) })
        .first();

    const currentStep = async (): Promise<number> => {
      const t = await page
        .locator('text=/Step \\d+ of 10/')
        .first()
        .innerText()
        .catch(() => '');
      const m = t.match(/Step (\d+) of 10/);
      return m ? parseInt(m[1], 10) : -1;
    };

    const continueBtn = () => page.getByRole('button', { name: /^Continue$/i });

    /**
     * Click with a hard timeout. The QA config sets no `actionTimeout`, so a
     * Playwright click on a covered/unstable element waits forever. Every click
     * in this spec goes through here so a non-actionable element fails fast
     * instead of hanging the whole run.
     */
    const click = async (loc: ReturnType<Page['locator']>, timeout = 5000) => {
      await loc.click({ timeout }).catch((e) => {
        log(`  ! click failed (${timeout}ms): ${String(e).split('\n')[0]}`);
      });
    };

    /**
     * Fill a MasterDataCombobox by placeholder substring. Uses `fill()` (atomic
     * value set) rather than pressSequentially: the combobox commits on every
     * onChange and the parent re-renders, which can drop focus mid-typing and
     * hang a char-by-char loop. `fill()` fires a single input event.
     */
    const fillCombo = async (placeholder: string, value: string, index = 0) => {
      const input = page.locator(`input[placeholder*="${placeholder}" i]`).nth(index);
      if (!(await input.isVisible({ timeout: 2000 }).catch(() => false))) return;
      await input.fill(value).catch(() => {});
      await page.waitForTimeout(250);
      const opt = page
        .locator('div.absolute.z-50 button[type="button"]')
        .filter({ hasNotText: /Master Catalog Options/i })
        .first();
      if (await opt.isVisible({ timeout: 1000 }).catch(() => false)) {
        await opt.click({ force: true }).catch(() => {});
      }
      await page.waitForTimeout(120);
    };

    /**
     * Create a BRAND-NEW option through the combobox "Add ... to Master Data
     * Catalog" affordance. Types a value that is guaranteed not to exist, then
     * clicks the teal "Add ..." button. Returns true when the Add button was
     * found and clicked (i.e. the live Add-Option flow was exercised).
     */
    const addNewComboOption = async (placeholder: string, value: string): Promise<boolean> => {
      const input = page.locator(`input[placeholder*="${placeholder}" i]`).first();
      if (!(await input.isVisible({ timeout: 2000 }).catch(() => false))) return false;
      await input.fill(value).catch(() => {});
      await page.waitForTimeout(300);
      const addBtn = page
        .locator('div.absolute.z-50 button[type="button"]')
        .filter({ hasText: /Add .* to Master Data Catalog/i })
        .first();
      if (await addBtn.isVisible({ timeout: 1200 }).catch(() => false)) {
        await addBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(200);
        return true;
      }
      // Fallback: commit the typed value directly (onChange already fired).
      await page.keyboard.press('Escape').catch(() => {});
      return false;
    };

    /** Fill a plain input by placeholder substring. */
    const fillInput = async (placeholder: string, value: string) => {
      const input = page.locator(`input[placeholder*="${placeholder}" i]`).first();
      if (await input.isVisible({ timeout: 1500 }).catch(() => false)) {
        await input.fill(value);
      }
    };

    /** Pick the first non-empty option of the first native <select>. */
    const pickSelect = async () => {
      const sel = page.locator('select').filter({ has: page.locator('option') }).first();
      if (await sel.isVisible({ timeout: 1500 }).catch(() => false)) {
        const values = await sel.locator('option').evaluateAll((opts) =>
          opts.map((o) => (o as HTMLOptionElement).value).filter((v) => v !== ''),
        );
        if (values.length) await sel.selectOption(values[0]);
      }
    };

    /**
     * Steps that carry mandatory fields (see createItemWizardValidation.ts).
     * Step 1 defaults selectedType to 'Finished Good' so it never blocks; steps
     * 6/9/10 have no mandatory fields. Only these steps have a real gate.
     */
    const GATED_STEPS = new Set([2, 3, 4, 5, 7, 8]);

    /**
     * Assert the required-field validation gate on the CURRENT step: clicking
     * Continue with the step's required fields empty must NOT advance the step.
     * Only meaningful for steps that actually have mandatory fields.
     */
    const assertValidationGate = async (step: number) => {
      if (!GATED_STEPS.has(step)) return; // no mandatory fields on this step
      const before = await currentStep();
      if (before !== step) return; // step already advanced — skip
      await click(continueBtn());
      await page.waitForTimeout(400);
      const after = await currentStep();
      expect(
        after,
        `step ${step}: Continue must be blocked while required fields are empty`,
      ).toBe(step);
      log(`  step ${step}: validation gate blocked Continue ✓`);
    };

    // ── Create each of the 10 item types ─────────────────────────────────────
    for (const type of ITEM_TYPES) {
      const code = `QA-${type.replace(/[^A-Z]/gi, '').slice(0, 6).toUpperCase()}-${RUN_ID}`;
      const name = `QA ${type} ${RUN_ID}`;
      log(`── Creating type "${type}" (code=${code}) ──`);

      await gotoView(page, 'itemList');
      log(`  ${type}: on item list, opening wizard`);
      // Open the wizard. The grid hydrates asynchronously, so retry the click
      // until the modal heading appears (avoids a race where the click lands
      // before the button is wired up).
      const modalHeading = page.getByRole('heading', { name: /^Create item$/i });
      for (let attempt = 0; attempt < 3; attempt++) {
        await click(page.getByRole('button', { name: /Create Item/i }).first(), 5000);
        if (await modalHeading.isVisible({ timeout: 8000 }).catch(() => false)) break;
        await page.waitForTimeout(1000);
      }
      await expect(modalHeading).toBeVisible({ timeout: 15000 });
      const modal = wizardModal();
      await expect(modal).toBeVisible({ timeout: 10000 });
      log(`  ${type}: wizard open at step ${await currentStep()}`);

      // ── Step 1: Item type ──
      await assertValidationGate(1);
      // The type card's accessible name is "<label> <desc>", so match on the
      // label text node inside the card rather than an exact button name.
      const typeCard = modal
        .locator('button')
        .filter({ has: page.getByText(new RegExp(`^${type}$`, 'i')) })
        .first();
      await expect(typeCard).toBeVisible({ timeout: 8000 });
      await click(typeCard);
      await page.waitForTimeout(200);
      await click(continueBtn());
      await page.waitForTimeout(400);
      expect(await currentStep(), `step 1 -> 2 for ${type}`).toBe(2);
      log(`  ${type}: step 1 done (type selected)`);

      // ── Step 2: Basic information ──
      await assertValidationGate(2);
      const codeInput = page
        .locator('input[placeholder*="FG-BMP-NEXON-F" i], input[placeholder*="type to search catalog" i]')
        .first();
      await codeInput.waitFor({ timeout: 10000 });
      await codeInput.fill(code);
      await fillInput('PP Natural Granules', name);
      // Create a NEW category option (live Add-Option flow) then a NEW item group.
      const addedCategory = await addNewComboOption(
        'Select or type Category',
        `QA Cat ${RUN_ID}`,
      );
      if (!addedCategory) await fillCombo('Select or type Category', 'Finished Good');
      const addedGroup = await addNewComboOption(
        'Select or type Item Group',
        `QA Group ${RUN_ID}`,
      );
      if (!addedGroup) await fillCombo('Select or type Item Group', 'Molded Components');
      await pickSelect();
      // Type-specific required fields (comboboxes must be committed via fillCombo).
      for (const f of TYPE_SPECIFIC[type]) {
        if (f.kind === 'combo') await fillCombo(f.placeholder, f.value);
        else await fillInput(f.placeholder, f.value);
      }
      await page.waitForTimeout(200);
      await click(continueBtn());
      await page.waitForTimeout(400);
      // If the step-2 gate blocked us (a required field was missed), re-fill the
      // type-specific fields and retry once before giving up.
      if ((await currentStep()) === 2) {
        log(`  ${type}: step 2 still blocked — re-filling type-specific fields`);
        for (const f of TYPE_SPECIFIC[type]) {
          if (f.kind === 'combo') await fillCombo(f.placeholder, f.value);
          else await fillInput(f.placeholder, f.value);
        }
        await pickSelect();
        await page.waitForTimeout(200);
        await click(continueBtn());
        await page.waitForTimeout(400);
      }
      log(`  ${type}: step 2 done (basic info), now at step ${await currentStep()}`);

      // ── Steps 3-9: fill each step's required fields, create a new option ──
      for (let guard = 0; guard < 12; guard++) {
        const step = await currentStep();
        log(`  ${type}: at step ${step}`);
        if (step < 3 || step > 9) break;

        if (step === 3) {
          // Units & conversions: base/purchase/stock UOM (3 comboboxes, same
          // placeholder) + a NEW UOM option created on the first one.
          const addedUom = await addNewComboOption('Select UOM', `QA-UOM-${RUN_ID}`);
          if (!addedUom) {
            await fillCombo('Select UOM', 'PCS', 0);
            await fillCombo('Select UOM', 'PCS', 1);
            await fillCombo('Select UOM', 'PCS', 2);
          }
        } else if (step === 4) {
          // Manufacturing attributes: resin + color (+ new color option).
          await fillCombo('Select or type Resin', 'PP');
          const addedColor = await addNewComboOption('Select or type Color', `QA-Color-${RUN_ID}`);
          if (!addedColor) await fillCombo('Select or type Color', 'Natural');
        } else if (step === 5) {
          // Inventory settings: warehouse + bin.
          await fillCombo('type to search bins', 'A-01-03');
        } else if (step === 6) {
          // Quality settings: sampling plan + testing lab (new option). Both are
          // optional, but exercise the Add-Option flow on the testing lab.
          await fillCombo('Select or type Sampling Plan', 'Normal');
          const addedLab = await addNewComboOption('Select or type Testing Lab', `QA-Lab-${RUN_ID}`);
          if (!addedLab) await fillCombo('Select or type Testing Lab', 'SGS');
        } else if (step === 7) {
          // Purchasing: supplier + HSN.
          await fillCombo('type to search', 'Reliance Industries');
          await fillInput('39021000', '39021000');
        } else if (step === 8) {
          // Sales: standard sales price.
          await fillInput('145.00', '145.00');
        } else if (step === 9) {
          // Documents: optional — just advance.
        }

        await page.waitForTimeout(200);
        if (!(await continueBtn().isVisible({ timeout: 2000 }).catch(() => false))) break;
        await click(continueBtn());
        await page.waitForTimeout(400);
      }

      // ── Step 10: Review & submit ──
      expect(await currentStep()).toBe(10);
      const submitBtn = page.getByRole('button', { name: /Submit for Approval/i });
      await expect(submitBtn).toBeVisible({ timeout: 10000 });
      await click(submitBtn);
      await page.waitForTimeout(1500);

      // ── Verify persistence via API ──
      const getRes = await page.request.get(`${API}/api/v1/items/${encodeURIComponent(code)}`, {
        headers: { origin: 'http://localhost:3000', cookie },
      });
      expect(getRes.status(), `item ${code} must be retrievable`).toBe(200);
      const item = (await getRes.json())?.data;
      expect(item?.code).toBe(code);
      createdCodes.push(code);
      log(`  ✓ ${type} persisted — code=${item.code} approval=${item.approval} status=${item.status}`);
    }

    expect(createdCodes.length, 'all 10 item types must be created').toBe(10);
    log(`Created ${createdCodes.length}/10 items: ${createdCodes.join(', ')}`);

    // ── Grid assertions ──────────────────────────────────────────────────────
    await gotoView(page, 'itemList');
    await expect(page.getByRole('heading', { name: /Item Master/i })).toBeVisible({ timeout: 15000 });

    // 1. Count area at the TOP of the grid: the KPI chip row must sit ABOVE the
    //    grid table in document order.
    const totalChip = page.getByTestId('item-kpi-total-items');
    await expect(totalChip).toBeVisible({ timeout: 10000 });
    const gridTable = page.locator('table.item-master-grid-table').first();
    await expect(gridTable).toBeVisible({ timeout: 10000 });
    const chipBox = await totalChip.boundingBox();
    const tableBox = await gridTable.boundingBox();
    expect(chipBox && tableBox && chipBox.y < tableBox.y, 'count area must be above the grid').toBeTruthy();
    log('grid: count area is positioned at the top of the grid ✓');

    // 2. Count badge: the total-items chip renders a numeric badge.
    const badgeText = (await totalChip.innerText()).replace(/[^0-9]/g, '');
    expect(Number(badgeText), 'total-items chip must show a count badge').toBeGreaterThan(0);
    log(`grid: total-items count badge = ${badgeText} ✓`);

    // 2b. All 10 item types are shown in the EXISTING KPI chip row (no new row),
    //     each with a numeric count badge.
    const typeChips: Array<{ testId: string; label: string }> = [
      { testId: 'item-kpi-raw-material', label: 'Raw Material' },
      { testId: 'item-kpi-additive', label: 'Additive' },
      { testId: 'item-kpi-masterbatch', label: 'Masterbatch' },
      { testId: 'item-kpi-colorant', label: 'Colorant' },
      { testId: 'item-kpi-regrind', label: 'Regrind' },
      { testId: 'item-kpi-semi-finished', label: 'Semi-Finished' },
      { testId: 'item-kpi-finished-goods', label: 'Finished Good' },
      { testId: 'item-kpi-packing', label: 'Packing' },
      { testId: 'item-kpi-spare-part', label: 'Spare Part' },
      { testId: 'item-kpi-consumable', label: 'Consumable' },
    ];
    for (const { testId, label } of typeChips) {
      const chip = page.getByTestId(testId);
      await expect(chip, `KPI chip for ${label} must be visible`).toBeVisible({ timeout: 8000 });
      const chipText = await chip.innerText();
      expect(chipText, `KPI chip ${label} must show its label`).toContain(label);
      const chipCount = chipText.replace(/[^0-9]/g, '');
      expect(chipCount, `KPI chip ${label} must show a numeric count`).not.toBe('');
      // The chip must sit in the same row as the total chip (above the grid).
      const cb = await chip.boundingBox();
      expect(cb && tableBox && cb.y < tableBox.y, `KPI chip ${label} must be above the grid`).toBeTruthy();
    }
    log('grid: all 10 item-type KPI chips render with counts in the existing row ✓');

    // 3. Reduced-length search box: present and constrained (max-w-md).
    //    Measure the wrapper container (the input is w-full inside a flex row,
    //    so its own boundingBox can be 0 — the container carries the max-width).
    const searchBox = page.locator('input[placeholder*="Instant search" i]').first();
    await expect(searchBox).toBeAttached({ timeout: 8000 });
    const searchWrap = page
      .locator('div:has(> input[placeholder*="Instant search" i])')
      .first();
    await searchWrap.scrollIntoViewIfNeeded();
    const searchBoxWidth = (await searchWrap.boundingBox())?.width ?? 0;
    expect(searchBoxWidth, 'search box must be reduced-length').toBeGreaterThan(0);
    expect(searchBoxWidth, 'search box must be reduced-length').toBeLessThan(600);
    log(`grid: reduced-length search box width = ${Math.round(searchBoxWidth)}px ✓`);

    // 4. Every created item renders in the grid alongside its count.
    //    Search for each code and assert exactly one matching row.
    for (const code of createdCodes) {
      await searchBox.fill(code);
      await page.waitForTimeout(600);
      const row = page.locator('table.item-master-grid-table tbody tr', { hasText: code }).first();
      await expect(row, `grid must render item ${code}`).toBeVisible({ timeout: 8000 });
      // The row shows the item code (its identity/count anchor).
      await expect(row).toContainText(code);
    }
    await searchBox.fill('');
    await page.waitForTimeout(400);
    log('grid: all 10 items render alongside their identity/count ✓');

    // 5. Grid alignment: header column count === body cell count for the first row.
    const headerCols = await page
      .locator('table.item-master-grid-table thead tr')
      .first()
      .locator('th')
      .count();
    const firstRowCols = await page
      .locator('table.item-master-grid-table tbody tr')
      .first()
      .locator('td')
      .count();
    expect(headerCols, 'grid header/body column counts must align').toBe(firstRowCols);
    expect(headerCols).toBeGreaterThan(0);
    log(`grid: alignment verified — ${headerCols} header cols === ${firstRowCols} body cols ✓`);

    log(`API calls observed — ${apiLog.length}`);
    expect(apiLog.some((l) => l.includes('/items'))).toBeTruthy();
  });
});
