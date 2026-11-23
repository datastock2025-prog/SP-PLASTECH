-- migrate:up
-- Migration: 20261110000001_reports_queue.sql
-- Purpose: Async Report Export Queue with Upsert Conflict Target (tenant_id, user_id, report_type)
-- Architecture: Hono + Drizzle Upsert + Node.js Chunked WriteStream + SSE Real-Time Delivery

CREATE TABLE IF NOT EXISTS reports_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  report_type TEXT NOT NULL,
  report_name TEXT NOT NULL DEFAULT 'Enterprise Report',
  format TEXT NOT NULL DEFAULT 'csv',
  parameters JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed')),
  file_path TEXT,
  row_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_reports_queue_tenant_user_report
  ON reports_queue (tenant_id, user_id, report_type);

CREATE INDEX IF NOT EXISTS idx_reports_queue_tenant_status
  ON reports_queue (tenant_id, status, updated_at DESC);

-- migrate:down
DROP TABLE IF EXISTS reports_queue;

