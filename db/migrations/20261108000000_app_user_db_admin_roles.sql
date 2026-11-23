-- migrate:up
-- =============================================================================
-- Phase 2 — Least-privilege database roles
--
-- Two roles:
--   db_admin  : owns the schema, runs migrations, may DDL (CREATE/ALTER/DROP).
--   app_user  : the runtime role the API connects as. DML only
--               (SELECT/INSERT/UPDATE/DELETE). NO DDL — cannot DROP or ALTER
--               tables, cannot TRUNCATE, cannot create objects.
--
-- The migration runner (dbmate) connects as the owner (POSTGRES_USER=erp) and
-- therefore keeps full DDL rights. The API is switched to app_user in compose.
--
-- Idempotent: safe to re-run.
-- =============================================================================

-- 1. Create the roles if they do not exist (no password here — set via env/ALTER).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'db_admin') THEN
    CREATE ROLE db_admin NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END
$$;

-- 2. db_admin owns the schema and may create objects in it.
GRANT ALL ON SCHEMA public TO db_admin;
ALTER SCHEMA public OWNER TO db_admin;

-- 3. app_user may use the schema but NOT create objects in it.
GRANT USAGE ON SCHEMA public TO app_user;
REVOKE CREATE ON SCHEMA public FROM app_user;

-- 4. app_user: DML on all existing tables, USAGE on all sequences.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;

-- 5. app_user: explicitly NO DDL / destructive rights.
--    NOTE: CREATE is a SCHEMA-level privilege, not a table privilege — it is
--    already revoked on the schema at step 3. Including it here raises
--    "invalid privilege type CREATE for relation" on a fresh database.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM app_user;
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- 6. Future tables/sequences created by db_admin inherit the same grants.
ALTER DEFAULT PRIVILEGES FOR ROLE db_admin IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE db_admin IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user;

-- 7. app_user must not be able to create databases or roles.
ALTER ROLE app_user NOCREATEDB NOCREATEROLE NOSUPERUSER;

-- 8. erp_app (the RLS-enforcing runtime role) MUST be NOSUPERUSER + NOBYPASSRLS.
--    RLS is only enforced for roles that are NOT superusers and do NOT have
--    BYPASSRLS. If erp_app is ever created as a superuser (a DBA running the
--    migration as superuser, or a managed-Postgres default), EVERY RLS policy
--    becomes a no-op and tenant isolation silently disappears — no error, no
--    log, no failing test. Assert it explicitly and idempotently.
--    (Enterprise Audit Must-fix #4.)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
    ALTER ROLE erp_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

-- migrate:down
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_user;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_user;
REVOKE ALL ON SCHEMA public FROM app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE db_admin IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE db_admin IN SCHEMA public
  REVOKE USAGE, SELECT ON SEQUENCES FROM app_user;
DROP ROLE IF EXISTS app_user;
DROP ROLE IF EXISTS db_admin;
