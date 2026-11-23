import type { Auth } from './modules/identity/auth.js';
import { requireSession, enforcePasswordChange, errorHandler } from './middleware/index.js';
import { createRouter } from './router.js';

// §1G Rule #16.1: Identity migrated to a native chained Hono sub-app (modules/identity/identity.hono.ts),
// mounted directly in app.ts. Its legacy `identityRoutes(r, auth)` registration is removed here.
// §1G Rule #16.1: BFF migrated to a native chained Hono sub-app (modules/bff/bff.hono.ts),
// mounted directly in app.ts. Its legacy `bffRoutes(r)` registration is removed here.
// §1G Rule #16.1: Org migrated to a native chained Hono sub-app (modules/org/org.hono.ts),
// mounted directly in app.ts. Its legacy `orgRoutes(r)` registration is removed here.
// §1G Rule #16.1: Approvals migrated to a native chained Hono sub-app (modules/approvals/approvals.hono.ts),
// mounted directly in app.ts. Its legacy `approvalsRoutes(r)` registration is removed here.
// §1G Rule #16.1: Platform migrated to a native chained Hono sub-app (modules/platform/platform.hono.ts),
// mounted directly in app.ts. Its legacy `platformRoutes(r)` registration is removed here.
// §1G Rule #16.1: Integrations migrated to a native chained Hono sub-app (modules/integrations/integrations.hono.ts),
// mounted directly in app.ts. Its legacy `integrationsRoutes(r)` registration is removed here.
// §1G Rule #16.1: Masterdata migrated to a native chained Hono sub-app (modules/masterdata/masterdata.hono.ts),
// mounted directly in app.ts. Its legacy `masterdataRoutes(r)` registration is removed here.
// §1G Rule #16.1: Procurement migrated to a native chained Hono sub-app (modules/procurement/procurement.hono.ts),
// mounted directly in app.ts. Its legacy `procurementRoutes(r)` registration is removed here.
// §1G Rule #16.1: Sales migrated to a native chained Hono sub-app (modules/sales/sales.hono.ts),
// mounted directly in app.ts. Its legacy `salesRoutes(r)` registration is removed here.
// §1G Rule #16.1: Warehouse migrated to a native chained Hono sub-app (modules/warehouse/warehouse.hono.ts),
// mounted directly in app.ts. Its legacy `warehouseRoutes(r)` registration is removed here.
// §1G Rule #16.1: Manufacturing migrated to a native chained Hono sub-app (modules/manufacturing/manufacturing.hono.ts),
// mounted directly in app.ts. Its legacy `manufacturingRoutes(r)` registration is removed here.
// §1G Rule #16.1: Engineering migrated to a native chained Hono sub-app (modules/engineering/engineering.hono.ts),
// mounted directly in app.ts. Its legacy `engineeringRoutes(r)` registration is removed here.
// §1G Rule #16.1: Quality migrated to a native chained Hono sub-app (modules/quality/quality.hono.ts),
// mounted directly in app.ts. Its legacy `qualityRoutes(r)` registration is removed here.
// §1G Rule #16.1: Finance migrated to a native chained Hono sub-app (modules/finance/finance.hono.ts),
// mounted directly in app.ts. Its legacy `financeRoutes(r)` registration is removed here.
// §1G Rule #16.1: HR migrated to a native chained Hono sub-app (modules/hr/hr.hono.ts),
// mounted directly in app.ts. Its legacy `hrRoutes(r)` registration is removed here.
// §1G Rule #16.1: Maintenance migrated to a native chained Hono sub-app (modules/maintenance/maintenance.hono.ts),
// mounted directly in app.ts. Its legacy `maintenanceRoutes(r)` registration is removed here.
// §1G Rule #16.1: CRM migrated to a native chained Hono sub-app (modules/crm/crm.hono.ts),
// mounted directly in app.ts. Its legacy `crmRoutes(r)` registration is removed here.
// §1G Rule #16.1: Planning migrated to a native chained Hono sub-app (modules/planning/planning.hono.ts),
// mounted directly in app.ts. Its legacy `planningRoutes(r)` registration is removed here.
// §1G Rule #16.1: Analytics migrated to a native chained Hono sub-app (modules/analytics/analytics.hono.ts),
// mounted directly in app.ts. Its legacy `analyticsRoutes(r)` registration is removed here.
// §1G Rule #16.1: Workspace migrated to a native chained Hono sub-app (modules/workspace/workspace.hono.ts),
// mounted directly in app.ts. Its legacy `workspaceRoutes(r)` registration is removed here.
// §1G Rule #16.1: Export migrated to a native chained Hono sub-app (modules/export/export.hono.ts),
// mounted directly in app.ts. Its legacy `asyncExportRoutes(r)` registration is removed here.

// §1G Rule #16.1: every feature module (including Identity and BFF) is now a native
// chained Hono sub-app mounted directly in app.ts. This legacy Express router is kept
// as an empty shell (session middleware only) so any future legacy route can be added
// without re-wiring app.ts.
export function buildRouter(auth: Auth) {
  const r = createRouter(errorHandler);
  r.use(requireSession(auth), enforcePasswordChange);

  return r.app;
}
