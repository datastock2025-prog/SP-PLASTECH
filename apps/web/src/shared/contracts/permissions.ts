/**
 * SP-PLASTECH ERP — RBAC permission TYPES (frontend mirror).
 *
 * §1G Rule #17 — RBAC Permissions SSOT.
 *
 * The AUTHORITATIVE registry (actions, subject catalog, SoD rules) lives in the
 * backend at `middleware/src/contracts/permissions.ts` and is served to the
 * frontend at runtime via `GET /api/v1/permissions/catalog`
 * (see `identityApi.permissionCatalog()`).
 *
 * This file intentionally holds **types only** — no duplicated data arrays.
 * A second copy of the catalog/SOD data on the client is exactly the drift risk
 * Rule #17 forbids: the two copies can silently diverge. The unions below are
 * the client-side shape of the backend contract; the values arrive over the wire.
 *
 * When the Phase-10 monorepo split lands, these types move to
 * `packages/shared/src/permissions.ts` and both sides import from there.
 */

/** The action verbs the backend RBAC engine understands (mirror of `ERP_ACTIONS`). */
export type ErpAction =
  | 'manage'
  | 'create'
  | 'read'
  | 'update'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'export'
  | 'import'
  | 'reset-password'
  | 'lock';

/**
 * A subject code (mirror of `ErpSubjectCode`). Kept as a permissive `string`
 * because the authoritative list is fetched at runtime from the catalog
 * endpoint - hardcoding the 30+ codes here would re-introduce the duplication
 * this file exists to remove.
 *
 * Trade-off: a typo'd subject code is caught at runtime (403), not compile time.
 * `assertSubjectCode` below closes that gap in development only.
 */
export type ErpSubjectCode = string;

/**
 * Dev-only guard: fails loudly on a typo'd subject code instead of silently
 * 403-ing in production. No-op in production builds (tree-shaken).
 * Call once after the catalog loads, e.g. in AbilityProvider.
 */
export function assertSubjectCode(code: string, catalog: PermissionCatalog | undefined): void {
  if (!import.meta.env.DEV || !catalog) return;
  if (code === 'all') return;
  if (!catalog.subjects.some((s) => s.code === code)) {
    console.error(`[RBAC] Unknown subject code "${code}" - not in the permission catalog.`);
  }
}

/** A single subject definition as returned by `GET /api/v1/permissions/catalog`. */
export interface ErpSubjectDef {
  code: string;
  label: string;
  module: string;
  description: string;
  supportedActions: readonly ErpAction[];
}

/** A module grouping as returned by `GET /api/v1/permissions/catalog`. */
export interface ErpModuleDef {
  id: string;
  name: string;
}

/** A Segregation-of-Duties conflict rule as returned by the catalog endpoint. */
export interface SoDConflictRule {
  id: string;
  name: string;
  description: string;
  riskLevel: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  conflictingActions: {
    first: { subject: ErpSubjectCode; action: ErpAction };
    second: { subject: ErpSubjectCode; action: ErpAction };
  };
}

/** The full catalog payload shape returned by `GET /api/v1/permissions/catalog`. */
export interface PermissionCatalog {
  modules: ErpModuleDef[];
  subjects: ErpSubjectDef[];
  actions: ErpAction[];
}
