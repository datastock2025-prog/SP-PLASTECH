import {
  WipInventoryRecord,
  PlantStoreInventoryItem,
  MaterialTransferRecord,
  SecondaryOperationRecipeLine,
} from '../types/operationsWipTypes';

export const STANDARD_QC_REJECTION_REASONS = [
  { code: 'REJ-01', reason: 'Short Shot / Incomplete Cavity Fill', category: 'Molding Process', severity: 'Critical' },
  { code: 'REJ-02', reason: 'Sink Marks & Thick Wall Cavitation', category: 'Thermal/Cooling', severity: 'Major' },
  { code: 'REJ-03', reason: 'Flash / Parting Line Burrs (>0.15mm)', category: 'Tooling/Clamping', severity: 'Major' },
  { code: 'REJ-04', reason: 'Burn Marks / Dieseling Gas Trap', category: 'Venting/Injection Speed', severity: 'Critical' },
  { code: 'REJ-05', reason: 'Dimensional Out of Tolerance (CMM Check)', category: 'Shrinkage/Dimensional', severity: 'Critical' },
  { code: 'REJ-06', reason: 'Moisture Splay / Silver Streaks', category: 'Material Pre-Drying', severity: 'Major' },
  { code: 'REJ-07', reason: 'Warp / Distortion / Uneven Ejection', category: 'Ejection/Cooling', severity: 'Major' },
  { code: 'REJ-08', reason: 'Color Streaks / Masterbatch Inhomogeneity', category: 'Material Compounding', severity: 'Minor' },
  { code: 'REJ-09', reason: 'Black Specs / Foreign Particulate Contamination', category: 'Contamination', severity: 'Critical' },
  { code: 'REJ-10', reason: 'Weld Line / Knit Line Brittleness', category: 'Flow Front Fusion', severity: 'Major' },
  { code: 'REJ-11', reason: 'Ejector Pin Pin-Push / Surface Stress Mark', category: 'Tooling Mechanical', severity: 'Minor' },
  { code: 'REJ-12', reason: 'Deflash Over-cut / Gouging in Trimming', category: 'Secondary Deflash', severity: 'Major' },
  { code: 'REJ-13', reason: 'Assembly Hardware Stripped Thread / Brass Insert Misaligned', category: 'Secondary Assembly', severity: 'Critical' },
  { code: 'REJ-14', reason: 'Missing Fastener / Incomplete Sub-component', category: 'Secondary Assembly', severity: 'Critical' },
];

export const STANDARD_QC_HOLD_REASONS = [
  'First-Off Sample CMM Full Layout Dimensional Verification Pending',
  'Masterbatch Lot Spectrophotometer Delta-E Color Confirmation Pending',
  'Raw Material Certificate of Analysis (COA) MFI / Density Retest',
  'Process Parameter Drift (Cavity Pressure Peak Shifted > 10%)',
  'Customer Engineering Change Notice (ECN) Revision Hold',
  'Tooling Thermocouple Calibration Drift Quarantine',
];

// Assembly Recipe Components per unit of molded assembly part
export const ASSEMBLY_RECIPES: Record<string, SecondaryOperationRecipeLine[]> = {
  'FG-CTN-500': [
    { itemCode: 'BOP-INS-M4', itemName: 'Brass Threaded Ultrasonic Insert M4x8mm', category: 'BOP', qtyPerUnit: 4, uom: 'PCS', costPerUnit: 0.12 },
    { itemCode: 'BOP-SCR-M4X12', itemName: 'Stainless Steel Torx Screw M4x12mm DIN 7985', category: 'BOP', qtyPerUnit: 4, uom: 'PCS', costPerUnit: 0.08 },
    { itemCode: 'BOP-GSK-SIL', itemName: 'Silicone High-Temp Sealing Gasket Shore 60A', category: 'BOP', qtyPerUnit: 1, uom: 'PCS', costPerUnit: 0.35 },
    { itemCode: 'CON-ADH-LOCTITE', itemName: 'Loctite 406 Cyanoacrylate Adhesive', category: 'CON', qtyPerUnit: 0.002, uom: 'LTR', costPerUnit: 45.00 },
  ],
  'FG-BTL-01': [
    { itemCode: 'BOP-CAP-PP28', itemName: 'PP Tamper-Evident Closure Cap 28mm Neck', category: 'BOP', qtyPerUnit: 1, uom: 'PCS', costPerUnit: 0.05 },
    { itemCode: 'BOP-LIN-FOAM', itemName: 'Induction Heat Seal Wadded Foam Liner', category: 'BOP', qtyPerUnit: 1, uom: 'PCS', costPerUnit: 0.02 },
  ],
  'FG-CASE-AUTO': [
    { itemCode: 'BOP-PIN-STEEL', itemName: 'Hardened Steel Hinge Pin 3x45mm', category: 'BOP', qtyPerUnit: 2, uom: 'PCS', costPerUnit: 0.15 },
    { itemCode: 'BOP-LCH-POM', itemName: 'Delrin / POM Snap-Action Spring Latch', category: 'BOP', qtyPerUnit: 1, uom: 'PCS', costPerUnit: 0.22 },
  ],
};

// Deflash Recipe / Consumables per 1,000 units
export const DEFLASH_RECIPES: Record<string, SecondaryOperationRecipeLine[]> = {
  default: [
    { itemCode: 'CON-BLD-TRI', itemName: 'Carbide Trimming & Deburring Blades (Pack of 10)', category: 'CON', qtyPerUnit: 0.001, uom: 'PAC', costPerUnit: 12.50 },
    { itemCode: 'CON-WPE-ISO', itemName: 'Lint-Free Antistatic Isopropyl Degreasing Wipes', category: 'CON', qtyPerUnit: 0.005, uom: 'ROL', costPerUnit: 18.00 },
    { itemCode: 'CON-AIR-FLTR', itemName: 'Cryogenic Blast Media Polycarbonate Pellets', category: 'CON', qtyPerUnit: 0.008, uom: 'KG', costPerUnit: 6.20 },
  ],
};

// Rule #14 (Single Source of Truth): INITIAL_WIP_RECORDS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_WIP_RECORDS: WipInventoryRecord[] = [];

// Rule #14 (Single Source of Truth): INITIAL_PLANT_STORE_ITEMS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_PLANT_STORE_ITEMS: PlantStoreInventoryItem[] = [];

// Rule #14 (Single Source of Truth): INITIAL_MATERIAL_TRANSFERS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_MATERIAL_TRANSFERS: MaterialTransferRecord[] = [];
