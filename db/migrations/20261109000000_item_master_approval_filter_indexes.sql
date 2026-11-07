-- migrate:up
-- Item Master: fast filter/search indexes + approval workflow support.
-- Complements 20261031000006_grid_search_trgm_indexes.sql (code/name trigram)
-- and 20261101000000_keyset_cursor_indexes.sql (tenant/created keyset).

-- 1. Trigram search on description (the 4th ilike column in the item list search).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_items_description_trgm
  ON public.items USING gin (description gin_trgm_ops);

-- 2. Composite filter indexes (tenant-scoped, soft-delete aware).
--    Approval filter (draft/pending/approved/rejected) + KPI aggregates.
CREATE INDEX IF NOT EXISTS idx_items_tenant_approval
  ON public.items (tenant_id, approval) WHERE deleted_at IS NULL;

--    Item-type filter (entity_type drives Finished Good / Raw Material / etc.).
CREATE INDEX IF NOT EXISTS idx_items_tenant_entity_type
  ON public.items (tenant_id, entity_type) WHERE deleted_at IS NULL;

--    Plant filter (multi-plant scoping).
CREATE INDEX IF NOT EXISTS idx_items_tenant_plant
  ON public.items (tenant_id, plant_id) WHERE deleted_at IS NULL;

--    Status filter.
CREATE INDEX IF NOT EXISTS idx_items_tenant_status
  ON public.items (tenant_id, status) WHERE deleted_at IS NULL;

-- 3. Approval workflow: fast lookup of the active Item workflow + pending requests.
CREATE INDEX IF NOT EXISTS idx_approval_workflows_tenant_entity
  ON public.approval_workflows (tenant_id, entity_type) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_approval_requests_entity
  ON public.approval_requests (tenant_id, entity_type, entity_id) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_approval_requests_status
  ON public.approval_requests (tenant_id, status) WHERE deleted_at IS NULL;

-- migrate:down
DROP INDEX IF EXISTS idx_approval_requests_status;
DROP INDEX IF EXISTS idx_approval_requests_entity;
DROP INDEX IF EXISTS idx_approval_workflows_tenant_entity;
DROP INDEX IF EXISTS idx_items_tenant_status;
DROP INDEX IF EXISTS idx_items_tenant_plant;
DROP INDEX IF EXISTS idx_items_tenant_entity_type;
DROP INDEX IF EXISTS idx_items_tenant_approval;
DROP INDEX IF EXISTS idx_items_description_trgm;
