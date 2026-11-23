# Specialized Analytics 3-Column Layout & Asynchronous Background File Processing Workflow — Implementation Plan

## 1. Executive Summary & Objectives

### Task 1: Specialized Analytics Dashboards — Strictly 3 Cards Per Row
1. **3-Column Responsive Grid in `frontend/src/modules/analytics/components/ModernAnalyticsDashboard.tsx`**:
   - Update the **Specialized Analytics Dashboards** container from a cramped 10-column row (`grid-cols-2 sm:grid-cols-5 lg:grid-cols-10`) to a clean **3-cards-per-row layout** (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5`).
   - Enhance card padding, typography, and single-line clarity so none of the 10 dashboard titles (`Finance →`, `Sales & Despatch →`, `Purchase & Sourcing →`, `Production (PRD) →`, `OEE & Losses →`, `Quality PPM →`, `Stock Aging →`, `SCM & OTIF →`, `ESG & Carbon →`, `MTBF & MTTR →`) wrap awkwardly.
2. **Top Document Intelligence Navigation Bar Alignment in `frontend/src/modules/analytics/screens/AnalyticsViews.tsx`**:
   - Add `Production Reports (15)` (`id: 'productionReportsHub'`) to `analyticsNavTabs` right after `Purchase Reports (18)` and render `<ProductionReportsHubView />` when selected.

---

### Task 2: Asynchronous Background File Processing Workflow (Reference PDF Specification)
Implement the 5-layer non-blocking, memory-safe report export architecture across **React 19**, **Hono (`hono/streaming`)**, **Drizzle ORM (`PostgreSQL 16`)**, and **Node.js Streams (`node:fs`)**:

1. **Non-Blocking Task Queue (`Hono + Drizzle Upsert`)**:
   - Define `reportsQueue` (`reports_queue`) table in `middleware/src/schema/documentHub.ts` & SQL migration `db/migrations/20261110000001_reports_queue.sql` with `UNIQUE (tenant_id, user_id, report_type)`.
   - Implement `POST /api/export/request` (and `/api/v1/export/request`) in `middleware/src/modules/export/asyncExportRoutes.ts` executing Drizzle `.insert(reportsQueue).values(...).onConflictDoUpdate(...)` and returning HTTP `202 Accepted` with `{ taskId, status: "processing" }`.
2. **Memory-Safe Background Generation (`Drizzle Streaming & Node Streams`)**:
   - Implement `runBackgroundReportStream(taskId)` using `db.execute(sql`... LIMIT ${batchSize} OFFSET ${offset}`)` in sequential chunks (`500` rows per batch) piped into `fs.createWriteStream` with backpressure (`drain`) handling.
   - Update `reports_queue` via Drizzle to `status: 'completed'`, `filePath`, `rowCount`, `updatedAt: new Date()`.
3. **Real-Time Signaling (`Hono SSE Helper`)**:
   - Implement `GET /api/export/stream` (and `/api/v1/export/stream`) using `streamSSE` from `'hono/streaming'` pushing `{ eventType: "DOC_READY", taskId, downloadUrl: "/api/v1/export/download/:taskId" }`.
4. **Streamed Download Handoff (`Set Content-Disposition`)**:
   - Implement `GET /api/export/download/:taskId` (and `/api/v1/export/download/:taskId`) using Hono's `stream` utility with explicit `c.header('Content-Type', 'text/csv')` and `c.header('Content-Disposition', 'attachment; filename="report-[taskId].csv"')` headers, piping `64KB` chunks from `fs.createReadStream`.
5. **React Client Consumer (`useAsyncExport` Custom Hook)**:
   - Create `frontend/src/shared/hooks/useAsyncExport.ts` and integrate into `ProductionReportsHubView.tsx`, `FinanceReportsHubView.tsx`, `SalesReportsHubView.tsx`, and `PurchaseReportsHubView.tsx`.

