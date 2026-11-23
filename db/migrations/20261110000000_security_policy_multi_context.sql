-- migrate:up
-- Security policy: persist multi-context scope policies (geofence / MFA per plant context).
-- Backs the RBAC Security & Multi-Context screen toggles so they survive reload.
ALTER TABLE public.security_policies
  ADD COLUMN IF NOT EXISTS multi_context_policies jsonb NOT NULL DEFAULT '[]'::jsonb;

-- migrate:down
ALTER TABLE public.security_policies
  DROP COLUMN IF EXISTS multi_context_policies;
