-- migrate:up
-- ----------------------------------------------------------------------------
-- SP-PLASTECH ERP — Machine Cycle-Time & Shift Capacity Ceiling (§3.2)
-- ----------------------------------------------------------------------------
-- WHY THIS MIGRATION EXISTS:
--
-- §3.1 lets operators submit production into a staging queue. §3.2 adds the
-- physical-capacity guardrail that stops over-stated / typo-inflated / mismatched
-- quantities at the entry edge. The Golden Rule: a machine cannot physically
-- produce more parts in a time window than its cycle time, active cavities, and
-- available shift runtime allow.
--
-- This migration adds the master-data parameters to ps_machines and the
-- immutable supervisor calculation snapshot to ps_production_staging.
--
-- Design rules honoured:
--   §1G Rule #15 — the pgTable SSOT lives in
--                  packages/shared/src/schema/productionScheduling.ts; this
--                  migration is the physical twin and must match it exactly.
--   §1R.3        — quantities are numeric(18,4); never floats.
--   §1L Rule #36 — expand-only, idempotent (ADD COLUMN IF NOT EXISTS), safe to
--                  re-run and safe on a fresh DB.

-- ============================================================================
-- 1. ps_machines — capacity master data (§3.2)
-- ============================================================================
-- cycle_time_seconds     : seconds to mould one shot (one full cavity set).
-- active_cavities        : number of parts produced per shot.
-- capacity_buffer_pct    : tolerance % above the theoretical ceiling before a
--                          hard block (soft-warn tier sits at 1.5x the interval).
-- shift_duration_minutes : planned runtime of one shift (default 480 = 8h).
-- min_elapsed_minutes    : minimum elapsed window used for the first-entry
--                          ceiling (avoids divide-by-near-zero at shift start).
ALTER TABLE public.ps_machines
  ADD COLUMN IF NOT EXISTS cycle_time_seconds     integer,
  ADD COLUMN IF NOT EXISTS active_cavities        integer,
  ADD COLUMN IF NOT EXISTS capacity_buffer_pct    integer NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS shift_duration_minutes integer NOT NULL DEFAULT 480,
  ADD COLUMN IF NOT EXISTS min_elapsed_minutes    integer NOT NULL DEFAULT 15;

-- ============================================================================
-- 2. ps_production_staging — supervisor calculation snapshot (§3.2)
-- ============================================================================
-- Stores the exact ceilings + inputs used at submission time so a reviewer can
-- see WHY a row was flagged. Immutable proof of the decision context.
ALTER TABLE public.ps_production_staging
  ADD COLUMN IF NOT EXISTS capacity_snapshot jsonb;

-- ============================================================================
-- 3. CHECK constraints — non-negative master data (§1R.5 expand-only)
-- ============================================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE constraint_name = 'ps_machines_capacity_master_chk') THEN
    ALTER TABLE public.ps_machines
      ADD CONSTRAINT ps_machines_capacity_master_chk
      CHECK (
        (cycle_time_seconds IS NULL OR cycle_time_seconds > 0)
        AND (active_cavities IS NULL OR active_cavities > 0)
        AND capacity_buffer_pct >= 0
        AND shift_duration_minutes > 0
        AND min_elapsed_minutes > 0
      );
  END IF;
END $$;

-- migrate:down
ALTER TABLE public.ps_production_staging
  DROP COLUMN IF EXISTS capacity_snapshot;

ALTER TABLE public.ps_machines
  DROP CONSTRAINT IF EXISTS ps_machines_capacity_master_chk;

ALTER TABLE public.ps_machines
  DROP COLUMN IF EXISTS cycle_time_seconds,
  DROP COLUMN IF EXISTS active_cavities,
  DROP COLUMN IF EXISTS capacity_buffer_pct,
  DROP COLUMN IF EXISTS shift_duration_minutes,
  DROP COLUMN IF EXISTS min_elapsed_minutes;
