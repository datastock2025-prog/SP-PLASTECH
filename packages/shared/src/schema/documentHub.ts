// §1G Rule #15 — Database Schema & Validation SSOT (derive-don't-duplicate).
// Document Hub (db/migrations/20261102000000_document_hub.sql) + Async Export & SSE
// Streaming Queue (db/migrations/20261110000001_reports_queue.sql). The pgTable is declared
// ONCE here; insert/update/select schemas are DERIVED via drizzle-zod.
// Read-only consumer of business tables; owns only job + file metadata. No FK to `user`
// so the module can be extracted into its own service without cross-schema coupling.
import { pgTable, text, timestamp, uuid, integer, jsonb, uniqueIndex } from 'drizzle-orm/pg-core';
import { createInsertSchema, createSelectSchema, createUpdateSchema } from 'drizzle-zod';
import { z } from 'zod';
import { tenants, plants } from './identity.js';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const documentReportJobs = pgTable('document_report_jobs', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  plantId: uuid('plant_id').references(() => plants.id, { onDelete: 'set null' }),
  requestedBy: text('requested_by').notNull(),
  reportType: text('report_type').notNull(),
  reportVersion: integer('report_version').notNull().default(1),
  status: text('status').notNull().default('QUEUED'),
  outputFormat: text('output_format').notNull(),
  filters: jsonb('filters').notNull().default({}),
  options: jsonb('options').notNull().default({}),
  idempotencyKey: text('idempotency_key'),
  attemptCount: integer('attempt_count').notNull().default(0),
  rowCount: integer('row_count').notNull().default(0),
  durationMs: integer('duration_ms').notNull().default(0),
  errorCode: text('error_code'),
  errorSummary: text('error_summary'),
  startedAt: ts('started_at'),
  completedAt: ts('completed_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const generatedDocuments = pgTable('generated_documents', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
  jobId: uuid('job_id').notNull().references(() => documentReportJobs.id, { onDelete: 'cascade' }),
  ownerUserId: text('owner_user_id').notNull(),
  storageProvider: text('storage_provider').notNull().default('local'),
  storageKey: text('storage_key').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  checksumSha256: text('checksum_sha256'),
  downloadCount: integer('download_count').notNull().default(0),
  lastDownloadedAt: ts('last_downloaded_at'),
  expiresAt: ts('expires_at'),
  createdAt: ts('created_at').notNull().defaultNow(),
  deletedAt: ts('deleted_at'),
});

// Async Export & SSE Streaming Queue (db/migrations/20261110000001_reports_queue.sql)
// Supports Drizzle .insert(reportsQueue).values(...).onConflictDoUpdate({ target: [tenantId, userId, reportType], ... }).returning()
export const reportsQueue = pgTable(
  'reports_queue',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull(),
    reportType: text('report_type').notNull(),
    reportName: text('report_name').notNull().default('Enterprise Report'),
    format: text('format').notNull().default('csv'),
    parameters: jsonb('parameters').notNull().default({}),
    status: text('status').notNull().default('processing'), // 'processing' | 'completed' | 'failed'
    filePath: text('file_path'),
    rowCount: integer('row_count').notNull().default(0),
    errorMessage: text('error_message'),
    createdAt: ts('created_at').notNull().defaultNow(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (table) => ({
    uqTenantUserReport: uniqueIndex('uq_reports_queue_tenant_user_report').on(
      table.tenantId,
      table.userId,
      table.reportType,
    ),
  }),
);

// ── Derived schemas (SSOT) ────────────────────────────────────────────────────
export const selectDocumentReportJobSchema = createSelectSchema(documentReportJobs);
export const insertDocumentReportJobSchema = createInsertSchema(documentReportJobs, {
  reportType: (s) => s.min(1).max(64),
  outputFormat: (s) => s.min(1).max(32),
}).strict();
export const updateDocumentReportJobSchema = createUpdateSchema(documentReportJobs).partial().strict();

export const selectGeneratedDocumentSchema = createSelectSchema(generatedDocuments);
export const insertGeneratedDocumentSchema = createInsertSchema(generatedDocuments, {
  fileName: (s) => s.min(1).max(255),
  mimeType: (s) => s.min(1).max(128),
}).strict();
export const updateGeneratedDocumentSchema = createUpdateSchema(generatedDocuments).partial().strict();

export const selectReportsQueueSchema = createSelectSchema(reportsQueue);
export const insertReportsQueueSchema = createInsertSchema(reportsQueue, {
  reportType: (s) => s.min(1).max(64),
}).strict();
export const updateReportsQueueSchema = createUpdateSchema(reportsQueue).partial().strict();

// ── Inferred types ────────────────────────────────────────────────────────────
export type DocumentReportJob = z.infer<typeof selectDocumentReportJobSchema>;
export type NewDocumentReportJob = z.infer<typeof insertDocumentReportJobSchema>;
export type DocumentReportJobUpdate = z.infer<typeof updateDocumentReportJobSchema>;

export type GeneratedDocument = z.infer<typeof selectGeneratedDocumentSchema>;
export type NewGeneratedDocument = z.infer<typeof insertGeneratedDocumentSchema>;
export type GeneratedDocumentUpdate = z.infer<typeof updateGeneratedDocumentSchema>;

export type ReportsQueueRow = z.infer<typeof selectReportsQueueSchema>;
export type NewReportsQueueRow = z.infer<typeof insertReportsQueueSchema>;
export type ReportsQueueRowUpdate = z.infer<typeof updateReportsQueueSchema>;
