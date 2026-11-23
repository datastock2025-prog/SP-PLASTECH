/**
 * §1G Rule #16 — Per-Module API Contract Types (type-graph split).
 *
 * The monolithic `AppType` (see `app.ts`) is the SSOT for the *whole* API, but
 * instantiating it in the frontend forces `tsc` to build the type graph of all
 * 22 module sub-apps at once — which is memory-heavy and can OOM the frontend
 * typecheck as the API grows.
 *
 * This barrel exposes a per-module `AppType` for each native chained Hono
 * sub-app. A frontend consumer imports ONLY the slice it needs (e.g.
 * `IdentityAppType`), so `tsc` instantiates just that module's route graph.
 * `AppType` in `app.ts` remains the full SSOT for whole-app consumers.
 *
 * These are TYPE-ONLY exports (`export type`), fully erased at build time, so
 * they respect Rule #7 (Zero Cross-Contamination): no server runtime code
 * crosses into the web bundle.
 */
import type { buildIdentityHonoApp } from './modules/identity/identity.hono.js';
import type { buildBffHonoApp } from './modules/bff/bff.hono.js';
import type { buildDocumentHubHonoApp } from './modules/document-hub/documentHub.hono.js';
import type { buildExportHonoApp } from './modules/export/export.hono.js';
import type { buildFilesHonoApp } from './modules/files/files.hono.js';
import type { buildCrmHonoApp } from './modules/crm/crm.hono.js';
import type { buildQualityHonoApp } from './modules/quality/quality.hono.js';
import type { buildWarehouseHonoApp } from './modules/warehouse/warehouse.hono.js';
import type { buildSalesHonoApp } from './modules/sales/sales.hono.js';
import type { buildProcurementHonoApp } from './modules/procurement/procurement.hono.js';
import type { buildManufacturingHonoApp } from './modules/manufacturing/manufacturing.hono.js';
import type { buildFinanceHonoApp } from './modules/finance/finance.hono.js';
import type { buildHrHonoApp } from './modules/hr/hr.hono.js';
import type { buildEngineeringHonoApp } from './modules/engineering/engineering.hono.js';
import type { buildMaintenanceHonoApp } from './modules/maintenance/maintenance.hono.js';
import type { buildPlanningHonoApp } from './modules/planning/planning.hono.js';
import type { buildAnalyticsHonoApp } from './modules/analytics/analytics.hono.js';
import type { buildWorkspaceHonoApp } from './modules/workspace/workspace.hono.js';
import type { buildMasterdataHonoApp } from './modules/masterdata/masterdata.hono.js';
import type { buildApprovalsHonoApp } from './modules/approvals/approvals.hono.js';
import type { buildIntegrationsHonoApp } from './modules/integrations/integrations.hono.js';
import type { buildOrgHonoApp } from './modules/org/org.hono.js';
import type { buildPlatformHonoApp } from './modules/platform/platform.hono.js';
import type { buildProductionSchedulingHonoApp } from './modules/production-scheduling/productionScheduling.hono.js';

export type IdentityAppType = ReturnType<typeof buildIdentityHonoApp>;
export type BffAppType = ReturnType<typeof buildBffHonoApp>;
export type DocumentHubAppType = ReturnType<typeof buildDocumentHubHonoApp>;
export type ExportAppType = ReturnType<typeof buildExportHonoApp>;
export type FilesAppType = ReturnType<typeof buildFilesHonoApp>;
export type CrmAppType = ReturnType<typeof buildCrmHonoApp>;
export type QualityAppType = ReturnType<typeof buildQualityHonoApp>;
export type WarehouseAppType = ReturnType<typeof buildWarehouseHonoApp>;
export type SalesAppType = ReturnType<typeof buildSalesHonoApp>;
export type ProcurementAppType = ReturnType<typeof buildProcurementHonoApp>;
export type ManufacturingAppType = ReturnType<typeof buildManufacturingHonoApp>;
export type FinanceAppType = ReturnType<typeof buildFinanceHonoApp>;
export type HrAppType = ReturnType<typeof buildHrHonoApp>;
export type EngineeringAppType = ReturnType<typeof buildEngineeringHonoApp>;
export type MaintenanceAppType = ReturnType<typeof buildMaintenanceHonoApp>;
export type PlanningAppType = ReturnType<typeof buildPlanningHonoApp>;
export type AnalyticsAppType = ReturnType<typeof buildAnalyticsHonoApp>;
export type WorkspaceAppType = ReturnType<typeof buildWorkspaceHonoApp>;
export type MasterdataAppType = ReturnType<typeof buildMasterdataHonoApp>;
export type ApprovalsAppType = ReturnType<typeof buildApprovalsHonoApp>;
export type IntegrationsAppType = ReturnType<typeof buildIntegrationsHonoApp>;
export type OrgAppType = ReturnType<typeof buildOrgHonoApp>;
export type PlatformAppType = ReturnType<typeof buildPlatformHonoApp>;
export type ProductionSchedulingAppType = ReturnType<typeof buildProductionSchedulingHonoApp>;
