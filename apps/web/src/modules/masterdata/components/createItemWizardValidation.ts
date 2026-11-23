import { ItemType, ITEM_TYPES } from '@/src/types';

/**
 * Pure, framework-free validation for the Create Item wizard.
 *
 * Kept out of the (very large) modal component so the per-step mandatory-field
 * rules are unit-testable and reviewable in isolation. The wizard feeds the
 * current form snapshot in and gets back the first failing field, if any.
 */

/** A snapshot of every field the wizard validates. */
export interface WizardFormSnapshot {
  selectedType: ItemType;
  itemCode: string;
  itemName: string;
  category: string;
  itemGroup: string;
  plant: string;
  // Type-specific (step 2 dynamic cards)
  cycleTime: string;
  partWeight: string;
  cavityCount: string;
  runnerWeight: string;
  resinType: string;
  color: string;
  masterbatchDosage: string;
  packagingStandard: string;
  machineFitment: string;
  // Units (step 3)
  baseUOM: string;
  purchaseUOM: string;
  stockUOM: string;
  // Inventory (step 5)
  defaultWarehouse: string;
  defaultBin: string;
  // Purchasing (step 7)
  preferredSupplier: string;
  hsnCode: string;
  // Sales (step 8)
  standardSalesPrice: string;
}

export interface ValidationFailure {
  /** Step the failing field lives on (1-10). */
  step: number;
  /** Human-readable field label, used for the inline error + toast. */
  field: string;
  message: string;
}

const isBlank = (v: string | null | undefined): boolean => !v || !String(v).trim();

/** Types whose step-2 card requires molding parameters. */
const MOLDING_TYPES: readonly ItemType[] = ['Finished Good', 'Semi-Finished Good'];
/** Types whose step-2 card requires a resin family. */
const RESIN_TYPES: readonly ItemType[] = ['Raw Material', 'Regrind'];
/** Types whose step-2 card requires a color/shade + dosage. */
const COLOR_TYPES: readonly ItemType[] = ['Masterbatch', 'Colorant', 'Additive'];
/** Types whose step-2 card requires a machine fitment. */
const ASSET_TYPES: readonly ItemType[] = ['Spare Part', 'Consumable'];

/**
 * Validate a single step. Returns the first failure, or null when the step is
 * satisfied. Steps with no mandatory fields (9 documents, 10 review) always pass.
 */
export function validateStep(step: number, f: WizardFormSnapshot): ValidationFailure | null {
  const fail = (field: string, message: string): ValidationFailure => ({ step, field, message });

  switch (step) {
    case 1:
      if (!(ITEM_TYPES as readonly string[]).includes(f.selectedType)) {
        return fail('Item type', 'Select a valid item type before proceeding.');
      }
      return null;

    case 2: {
      if (isBlank(f.itemCode)) return fail('Item code', 'Item Code is required.');
      if (isBlank(f.itemName)) return fail('Item name', 'Item Name is required.');
      if (isBlank(f.category)) return fail('Category', 'Classification / Category is required.');
      if (isBlank(f.itemGroup)) return fail('Item group', 'Item Group is required.');
      if (isBlank(f.plant)) return fail('Plant', 'Plant / Unit is required.');

      if (MOLDING_TYPES.includes(f.selectedType)) {
        if (isBlank(f.cycleTime)) return fail('Cycle time', 'Cycle Time is required for molded items.');
        if (isBlank(f.partWeight)) return fail('Part weight', 'Part Weight is required for molded items.');
        if (isBlank(f.cavityCount)) return fail('Cavity count', 'Mold Cavities is required for molded items.');
        if (isBlank(f.runnerWeight)) return fail('Runner weight', 'Runner Weight is required for molded items.');
      }
      if (RESIN_TYPES.includes(f.selectedType) && isBlank(f.resinType)) {
        return fail('Resin type', 'Resin Type / Polymer Family is required.');
      }
      if (COLOR_TYPES.includes(f.selectedType)) {
        if (isBlank(f.color)) return fail('Color', 'Color / Shade Reference is required.');
        if (isBlank(f.masterbatchDosage)) return fail('Dosage', 'Masterbatch Dosage % (LDR) is required.');
      }
      if (f.selectedType === 'Packing' && isBlank(f.packagingStandard)) {
        return fail('Packaging standard', 'Packaging Standard Type is required.');
      }
      if (ASSET_TYPES.includes(f.selectedType) && isBlank(f.machineFitment)) {
        return fail('Machine fitment', 'Equipment / Machine Fitment is required.');
      }
      return null;
    }

    case 3:
      if (isBlank(f.baseUOM)) return fail('Base UOM', 'Base UOM is required.');
      if (isBlank(f.purchaseUOM)) return fail('Purchase UOM', 'Purchase UOM is required.');
      if (isBlank(f.stockUOM)) return fail('Stock UOM', 'Stock UOM is required.');
      return null;

    case 4:
      if (isBlank(f.resinType)) return fail('Resin type', 'Resin Type is required.');
      if (isBlank(f.color)) return fail('Color', 'Color / Finish is required.');
      return null;

    case 5:
      if (isBlank(f.defaultWarehouse)) return fail('Warehouse', 'Default warehouse is required.');
      if (isBlank(f.defaultBin)) return fail('Bin', 'Default bin is required.');
      return null;

    case 7:
      if (isBlank(f.preferredSupplier)) return fail('Supplier', 'Preferred supplier is required.');
      if (isBlank(f.hsnCode)) return fail('HSN code', 'HSN / Tariff Code is required.');
      return null;

    case 8:
      if (isBlank(f.standardSalesPrice)) return fail('Sales price', 'Standard Sales Price is required.');
      return null;

    // Steps 6 (quality), 9 (documents) and 10 (review) have no mandatory fields.
    default:
      return null;
  }
}

/**
 * Validate every step up to and including `upTo`. Returns the first failure
 * across the whole journey, so a user can never skip a required field by
 * jumping ahead.
 */
export function validateUpTo(upTo: number, f: WizardFormSnapshot): ValidationFailure | null {
  for (let step = 1; step <= upTo; step++) {
    const failure = validateStep(step, f);
    if (failure) return failure;
  }
  return null;
}
