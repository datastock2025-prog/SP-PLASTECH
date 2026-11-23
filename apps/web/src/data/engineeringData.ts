import {
  BomMaster,
  EngineeringChangeRequest,
  EngineeringChangeOrder,
  RecipeFormula,
  AlternateMaterial,
  RegrindUsageSpec,
  BomRouting,
  MachineMoldRequirement,
  ItemCategoryNode,
} from '../types';

// Rule #14 (Single Source of Truth): INITIAL_BOMS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_BOMS: BomMaster[] = [];

// Rule #14 (Single Source of Truth): INITIAL_ECRS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_ECRS: EngineeringChangeRequest[] = [];

// Rule #14 (Single Source of Truth): INITIAL_ECOS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_ECOS: EngineeringChangeOrder[] = [];

// Rule #14 (Single Source of Truth): INITIAL_RECIPES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_RECIPES: RecipeFormula[] = [];

// Rule #14 (Single Source of Truth): INITIAL_ALTERNATES is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_ALTERNATES: AlternateMaterial[] = [];

// Rule #14 (Single Source of Truth): INITIAL_REGRIND_SPECS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_REGRIND_SPECS: RegrindUsageSpec[] = [];

// Rule #14 (Single Source of Truth): INITIAL_ROUTINGS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_ROUTINGS: BomRouting[] = [];

// Rule #14 (Single Source of Truth): INITIAL_MACHINE_MOLD_REQS is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_MACHINE_MOLD_REQS: MachineMoldRequirement[] = [];

// Rule #14 (Single Source of Truth): INITIAL_CATEGORY_TREE is loaded from the live API/DB.
// No fabricated seed rows are shipped here; kept as an empty array for type/back-compat.
export const INITIAL_CATEGORY_TREE: ItemCategoryNode[] = [];
