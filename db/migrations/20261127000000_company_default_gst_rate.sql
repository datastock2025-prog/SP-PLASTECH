-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Admin-configurable default GST rate (B2-013)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- The accounting outbox consumers (AR invoice from dispatch, AP invoice from GRN)
-- reverse-computed the pre-tax subtotal with a hardcoded `total / 1.18` divisor.
-- That silently assumed an 18% GST slab for every tenant and every document.
--
-- The GST rate is a tenant-level business parameter, so it must be configured by
-- an admin (the company-settings form) and read at posting time — never baked
-- into code. This migration adds the column that backs that form field.
--
-- Design rules honoured:
--   §1G Rule #15 — the pgTable SSOT lives in
--                  packages/shared/src/schema/identity.ts; this migration is the
--                  physical twin and must match it exactly.
--   §1R.3        — the rate is numeric(5,2); never a float.
--   §1L Rule #36 — expand-only, idempotent (ADD COLUMN IF NOT EXISTS), safe to
--                  re-run and safe on a fresh DB.
--   §1V.5        — money math stays exact; the rate is a decimal string.

ALTER TABLE public.company_settings
  ADD COLUMN IF NOT EXISTS default_gst_rate numeric(5, 2) NOT NULL DEFAULT 18.00;

-- migrate:down
ALTER TABLE public.company_settings
  DROP COLUMN IF EXISTS default_gst_rate;
