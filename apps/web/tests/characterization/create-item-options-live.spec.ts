import '../setup';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { masterDataGovernanceService } from '../../src/modules/masterdata/api/masterDataGovernanceService';
import { adminEventBus } from '../../src/services/adminEventBus';

/**
 * Task-03 / Task-05: "Add Option" must persist AND reflect live in the open
 * screen. The governance service is the single source of truth; every save
 * emits MASTER_OPTIONS_UPDATED so subscribed screens (the wizard) re-read the
 * list without a reload. These tests pin that contract.
 */

describe('Create Item — Add Option live reflection (Task-03)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('emits MASTER_OPTIONS_UPDATED when a category is added', () => {
    const listener = vi.fn();
    const unsub = adminEventBus.on('MASTER_OPTIONS_UPDATED', listener);

    const unique = `QA Category ${Date.now()}`;
    masterDataGovernanceService.saveCategory(unique);

    expect(listener).toHaveBeenCalledTimes(1);
    const payload = listener.mock.calls[0][0];
    expect(payload).toMatchObject({ key: 'reboot_erp_catalog_categories', item: unique });

    unsub();
  });

  it('reflects a newly added category immediately via the getter (single source of truth)', () => {
    const unique = `QA Group ${Date.now()}`;
    masterDataGovernanceService.saveItemGroup(unique);
    expect(masterDataGovernanceService.getItemGroups()).toContain(unique);
  });

  it('does not duplicate an option that already exists (case-insensitive)', () => {
    const unique = `QA Dedup ${Date.now()}`;
    masterDataGovernanceService.saveCategory(unique);
    const listener = vi.fn();
    const unsub = adminEventBus.on('MASTER_OPTIONS_UPDATED', listener);

    // Same value, different casing -> must be treated as a no-op.
    masterDataGovernanceService.saveCategory(unique.toUpperCase());

    const list = masterDataGovernanceService.getCategories();
    const matches = list.filter((c) => c.toLowerCase() === unique.toLowerCase());
    expect(matches).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();

    unsub();
  });

  it('notifies every subscribed screen so all open comboboxes update together', () => {
    const screenA = vi.fn();
    const screenB = vi.fn();
    const unsubA = adminEventBus.on('MASTER_OPTIONS_UPDATED', screenA);
    const unsubB = adminEventBus.on('MASTER_OPTIONS_UPDATED', screenB);

    masterDataGovernanceService.saveCategory(`QA Multi ${Date.now()}`);

    expect(screenA).toHaveBeenCalledTimes(1);
    expect(screenB).toHaveBeenCalledTimes(1);

    unsubA();
    unsubB();
  });
});
