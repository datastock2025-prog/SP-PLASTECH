-- migrate:up
ALTER TABLE public.security_policies
  ADD COLUMN IF NOT EXISTS rls_rules jsonb NOT NULL DEFAULT '[]'::jsonb;

-- migrate:down
ALTER TABLE public.security_policies
  DROP COLUMN IF EXISTS rls_rules;
