import { test, expect } from '@playwright/test';
import { loginAndNavigate } from '../setup/test-helpers';

test.describe('Quality (QC) Module & Quarantine Stock Hold Live Verification', () => {
  test('1. Quarantine & Non-Conforming Stock Hold renders lots, MRB disposition, and working header links', async ({ page }) => {
    await loginAndNavigate(page, 'quarantine');

    await expect(page.getByRole('heading', { name: /Quarantine & Non-Conforming Stock Hold/i })).toBeVisible();
    await expect(page.getByText('QRN-2026-0041')).toBeVisible();
    await expect(page.getByText('QRN-2026-0042')).toBeVisible();
    await expect(page.getByText('QRN-2026-0039')).toBeVisible();
    await expect(page.getByText('QRN-2026-0035')).toBeVisible();

    // Test + Log Quarantine Hold button & drawer
    await page.getByRole('button', { name: /\+ Log Quarantine Hold/i }).click();
    await expect(page.getByRole('button', { name: /Confirm Quarantine Hold/i })).toBeVisible();
    await page.getByRole('button', { name: /Confirm Quarantine Hold/i }).click();

    // Test MRB Disposition Action button & drawer
    const mrbBtn = page.getByRole('button', { name: /MRB Disposition Action/i }).first();
    await expect(mrbBtn).toBeVisible();
    await mrbBtn.click();
    await expect(page.getByRole('button', { name: /Authorize & Execute Disposition/i })).toBeVisible();
    await page.getByRole('button', { name: /Authorize & Execute Disposition/i }).click();

    // Test header navigation links on QuarantineHoldView
    await page.getByRole('button', { name: /Hold Cage Bin Location/i }).click();
    await expect(page.locator('text=Display Interruption Recovered')).not.toBeVisible();

    await loginAndNavigate(page, 'quarantine');
    await page.getByRole('button', { name: /Stock Overview/i }).click();
    await expect(page.locator('text=Display Interruption Recovered')).not.toBeVisible();

    await loginAndNavigate(page, 'quarantine');
    await page.getByRole('button', { name: /Quality Command Center/i }).click();
    await expect(page.getByRole('heading', { name: /Quality Command Center/i })).toBeVisible();
  });

  test('2. Quality Command Center renders formatted NCRs & CAPAs and all cards/buttons navigate properly', async ({ page }) => {
    await loginAndNavigate(page, 'qualityDash');

    await expect(page.getByRole('heading', { name: /Quality Command Center/i })).toBeVisible();

    // Verify Active NCRs show human-readable NCR codes (not raw UUIDs) and Active 8D CAPA Initiatives are populated
    await expect(page.getByText('NCR-2026-0114').first()).toBeVisible();
    await expect(page.getByText('CAPA-2026-0041').first()).toBeVisible();

    // Top Header Button 1: Quarantine Hold
    await page.getByRole('button', { name: /Quarantine Hold/i }).first().click();
    await expect(page.getByRole('heading', { name: /Quarantine & Non-Conforming Stock Hold/i })).toBeVisible();

    // Top Header Button 2: In-Process SPC
    await loginAndNavigate(page, 'qualityDash');
    await page.getByRole('button', { name: /In-Process SPC/i }).first().click();
    await expect(page.getByRole('heading', { name: /Statistical Process Control \(SPC\) Monitor/i })).toBeVisible();

    // Top Header Button 3: Incoming IQC
    await loginAndNavigate(page, 'qualityDash');
    await page.getByRole('button', { name: /Incoming IQC/i }).first().click();
    await expect(page.getByRole('heading', { name: /Incoming Raw Material & Masterbatch IQC/i })).toBeVisible();

    // Top Header Button 4: + Raise NCR
    await loginAndNavigate(page, 'qualityDash');
    await page.getByRole('button', { name: /\+ Raise NCR/i }).first().click();
    await expect(page.getByRole('heading', { name: /Non-Conformance Reports \(NCR\) & 5-Why RCA/i })).toBeVisible();

    // Plant Quality Execution Gateways (4 cards)
    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Raw Polymer & MB').click();
    await expect(page.getByRole('heading', { name: /Incoming Raw Material & Masterbatch IQC/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Line 1, 2, 3 Molding').click();
    await expect(page.getByRole('heading', { name: /Statistical Process Control \(SPC\) Monitor/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Batch Pallet Release').click();
    await expect(page.getByRole('heading', { name: /Final Quality Release \(FQC\) & Dispatch Gate/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Lab & Floor Gauges').click();
    await expect(page.getByRole('heading', { name: /Gauge Calibration \(MSA\) & Lab Equipment/i })).toBeVisible();

    // Bottom 7 Navigation Cards
    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Store QC Gate').click();
    await expect(page.getByRole('heading', { name: /Store Quality Check/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Inspection Plans').click();
    await expect(page.getByRole('heading', { name: /Inspection Plans & AQL Protocols/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Final FQC').click();
    await expect(page.getByRole('heading', { name: /Final Quality Release \(FQC\) & Dispatch Gate/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Certificates (COA)').click();
    await expect(page.getByRole('heading', { name: /Certificate of Analysis \(COA\) Engine/i })).toBeVisible();

    await loginAndNavigate(page, 'qualityDash');
    await page.getByText('Supplier Quality').click();
    await expect(page.locator('text=Display Interruption Recovered')).not.toBeVisible();
  });

  test('3. All remaining Quality module screens render cleanly without errors', async ({ page }) => {
    const qcViews = [
      { view: 'wipStoreQc', heading: /Store Quality Check/i },
      { view: 'inspectionPlanList', heading: /Inspection Plans & AQL Protocols/i },
      { view: 'incomingInspection', heading: /Incoming Raw Material & Masterbatch IQC/i },
      { view: 'spcMonitor', heading: /Statistical Process Control \(SPC\) Monitor/i },
      { view: 'finalInspection', heading: /Final Quality Release \(FQC\) & Dispatch Gate/i },
      { view: 'ncrList', heading: /Non-Conformance Reports \(NCR\) & 5-Why RCA/i },
      { view: 'capaList', heading: /8D CAPA Management & Effectiveness/i },
      { view: 'qcoaList', heading: /Certificate of Analysis \(COA\) Engine/i },
      { view: 'calibrationList', heading: /Gauge Calibration \(MSA\) & Lab Equipment/i },
      { view: 'labEquipmentList', heading: /Gauge Calibration \(MSA\) & Lab Equipment/i },
      { view: 'docControlList', heading: /ISO\/IATF Document Control & Quality Audits/i },
      { view: 'sqaAuditList', heading: /ISO\/IATF Document Control & Quality Audits/i },
      { view: 'qualityHolds', heading: /Quarantine & Non-Conforming Stock Hold/i },
    ];

    for (const item of qcViews) {
      await loginAndNavigate(page, item.view);
      await expect(page.locator('text=Display Interruption Recovered')).not.toBeVisible();
      await expect(page.getByRole('heading', { name: item.heading })).toBeVisible();
    }
  });
});

