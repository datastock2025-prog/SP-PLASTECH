import '../setup';
import { describe, it, expect } from 'vitest';
import {
  validateStep,
  validateUpTo,
  type WizardFormSnapshot,
} from '../../src/modules/masterdata/components/createItemWizardValidation';
import { ITEM_TYPES, normalizeItemType, type ItemType } from '../../src/types';

/**
 * Task-02 / Task-05: the Create Item wizard must support exactly 10 item types
 * and must block "Next" on every step whose mandatory (`*`) fields are empty.
 * These tests pin the pure validator that owns those rules.
 */

/** A fully-populated snapshot that passes every step. */
const completeSnapshot = (overrides: Partial<WizardFormSnapshot> = {}): WizardFormSnapshot => ({
  selectedType: 'Finished Good',
  itemCode: 'FG-TEST-001',
  itemName: 'Test Finished Good',
  category: 'Molded Automotive Parts',
  itemGroup: 'Automotive Assemblies',
  plant: 'Plant 1',
  cycleTime: '21.5',
  partWeight: '42.5',
  cavityCount: '2',
  runnerWeight: '7.25',
  resinType: 'Polypropylene',
  color: 'Natural',
  masterbatchDosage: '2.5',
  packagingStandard: 'Corrugated Carton',
  machineFitment: 'Injection Molding Machine',
  baseUOM: 'NOS',
  purchaseUOM: 'NOS',
  stockUOM: 'NOS',
  defaultWarehouse: 'RM-WH-01',
  defaultBin: 'A-01-01',
  preferredSupplier: 'SUP-001',
  hsnCode: '39021000',
  standardSalesPrice: '125.50',
  ...overrides,
});

describe('Create Item wizard — item type catalogue (Task-01/02)', () => {
  it('exposes exactly the 10 canonical item types', () => {
    expect(ITEM_TYPES).toHaveLength(10);
    expect([...ITEM_TYPES]).toEqual([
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
    ]);
  });

  it('never exposes the removed "Packaging"/"Packaging Material" literals', () => {
    expect((ITEM_TYPES as readonly string[]).includes('Packaging')).toBe(false);
    expect((ITEM_TYPES as readonly string[]).includes('Packaging Material')).toBe(false);
  });

  it('normalises legacy packaging values to "Packing" (back-compat)', () => {
    expect(normalizeItemType('Packaging')).toBe('Packing');
    expect(normalizeItemType('Packaging Material')).toBe('Packing');
    expect(normalizeItemType('  Packing  ')).toBe('Packing');
    expect(normalizeItemType('Finished Good')).toBe('Finished Good');
    expect(normalizeItemType('')).toBe('Raw Material');
    expect(normalizeItemType(null)).toBe('Raw Material');
    expect(normalizeItemType('Not A Real Type')).toBe('Raw Material');
  });

  it('accepts every one of the 10 types as a valid step-1 selection', () => {
    for (const type of ITEM_TYPES) {
      const failure = validateStep(1, completeSnapshot({ selectedType: type }));
      expect(failure, `type ${type} should be valid on step 1`).toBeNull();
    }
  });

  it('rejects an unknown item type on step 1', () => {
    const failure = validateStep(1, completeSnapshot({ selectedType: 'Bogus' as ItemType }));
    expect(failure).not.toBeNull();
    expect(failure?.field).toBe('Item type');
  });
});

describe('Create Item wizard — per-step mandatory field validation (Task-02)', () => {
  it('passes every step for a fully-populated snapshot', () => {
    for (let step = 1; step <= 10; step++) {
      expect(validateStep(step, completeSnapshot()), `step ${step} should pass`).toBeNull();
    }
  });

  it('blocks step 2 when the item code is empty', () => {
    const failure = validateStep(2, completeSnapshot({ itemCode: '' }));
    expect(failure?.field).toBe('Item code');
    expect(failure?.step).toBe(2);
  });

  it('blocks step 2 when the item name is empty', () => {
    const failure = validateStep(2, completeSnapshot({ itemName: '   ' }));
    expect(failure?.field).toBe('Item name');
  });

  it('blocks step 2 when category / item group / plant are empty', () => {
    expect(validateStep(2, completeSnapshot({ category: '' }))?.field).toBe('Category');
    expect(validateStep(2, completeSnapshot({ itemGroup: '' }))?.field).toBe('Item group');
    expect(validateStep(2, completeSnapshot({ plant: '' }))?.field).toBe('Plant');
  });

  it('requires molding parameters for Finished Good / Semi-Finished Good', () => {
    for (const type of ['Finished Good', 'Semi-Finished Good'] as ItemType[]) {
      expect(validateStep(2, completeSnapshot({ selectedType: type, cycleTime: '' }))?.field).toBe('Cycle time');
      expect(validateStep(2, completeSnapshot({ selectedType: type, partWeight: '' }))?.field).toBe('Part weight');
      expect(validateStep(2, completeSnapshot({ selectedType: type, cavityCount: '' }))?.field).toBe('Cavity count');
      expect(validateStep(2, completeSnapshot({ selectedType: type, runnerWeight: '' }))?.field).toBe('Runner weight');
    }
  });

  it('requires a resin family for Raw Material / Regrind', () => {
    for (const type of ['Raw Material', 'Regrind'] as ItemType[]) {
      expect(validateStep(2, completeSnapshot({ selectedType: type, resinType: '' }))?.field).toBe('Resin type');
    }
  });

  it('requires color + dosage for Masterbatch / Colorant / Additive', () => {
    for (const type of ['Masterbatch', 'Colorant', 'Additive'] as ItemType[]) {
      expect(validateStep(2, completeSnapshot({ selectedType: type, color: '' }))?.field).toBe('Color');
      expect(validateStep(2, completeSnapshot({ selectedType: type, masterbatchDosage: '' }))?.field).toBe('Dosage');
    }
  });

  it('requires a packaging standard for Packing', () => {
    expect(validateStep(2, completeSnapshot({ selectedType: 'Packing', packagingStandard: '' }))?.field).toBe(
      'Packaging standard'
    );
  });

  it('requires a machine fitment for Spare Part / Consumable', () => {
    for (const type of ['Spare Part', 'Consumable'] as ItemType[]) {
      expect(validateStep(2, completeSnapshot({ selectedType: type, machineFitment: '' }))?.field).toBe(
        'Machine fitment'
      );
    }
  });

  it('blocks step 3 when any UOM is empty', () => {
    expect(validateStep(3, completeSnapshot({ baseUOM: '' }))?.field).toBe('Base UOM');
    expect(validateStep(3, completeSnapshot({ purchaseUOM: '' }))?.field).toBe('Purchase UOM');
    expect(validateStep(3, completeSnapshot({ stockUOM: '' }))?.field).toBe('Stock UOM');
  });

  it('blocks step 4 when resin type or color is empty', () => {
    expect(validateStep(4, completeSnapshot({ resinType: '' }))?.field).toBe('Resin type');
    expect(validateStep(4, completeSnapshot({ color: '' }))?.field).toBe('Color');
  });

  it('blocks step 5 when warehouse or bin is empty', () => {
    expect(validateStep(5, completeSnapshot({ defaultWarehouse: '' }))?.field).toBe('Warehouse');
    expect(validateStep(5, completeSnapshot({ defaultBin: '' }))?.field).toBe('Bin');
  });

  it('blocks step 7 when supplier or HSN code is empty', () => {
    expect(validateStep(7, completeSnapshot({ preferredSupplier: '' }))?.field).toBe('Supplier');
    expect(validateStep(7, completeSnapshot({ hsnCode: '' }))?.field).toBe('HSN code');
  });

  it('blocks step 8 when the sales price is empty', () => {
    expect(validateStep(8, completeSnapshot({ standardSalesPrice: '' }))?.field).toBe('Sales price');
  });

  it('treats steps 6, 9 and 10 as having no mandatory fields', () => {
    const empty = completeSnapshot({
      baseUOM: '',
      itemCode: '',
      preferredSupplier: '',
      standardSalesPrice: '',
    });
    expect(validateStep(6, empty)).toBeNull();
    expect(validateStep(9, empty)).toBeNull();
    expect(validateStep(10, empty)).toBeNull();
  });
});

describe('Create Item wizard — validateUpTo (no skipping required fields)', () => {
  it('returns the earliest failure across the whole journey', () => {
    const failure = validateUpTo(10, completeSnapshot({ itemCode: '', standardSalesPrice: '' }));
    expect(failure?.step).toBe(2);
    expect(failure?.field).toBe('Item code');
  });

  it('returns null when every step up to the target passes', () => {
    expect(validateUpTo(10, completeSnapshot())).toBeNull();
  });
});
