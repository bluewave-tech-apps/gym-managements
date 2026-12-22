-- =============================================================================
-- Migration 0001: Extensions, Private Security Schema, and Base Triggers
-- Rollback: DROP SCHEMA app_security CASCADE; (extensions retained safely)
-- =============================================================================

BEGIN;

-- Ensure required PostgreSQL extensions exist in `extensions` schema.
-- Note: pgcrypto and uuid-ossp are pre-installed in Supabase Postgres 17.6.
CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- Private schema NOT exposed via PostgREST (PGRST_DB_SCHEMAS=public,graphql_public).
-- Holds SECURITY DEFINER helpers and triggers to prevent RLS recursion and
-- direct untrusted RPC invocation.
CREATE SCHEMA IF NOT EXISTS app_security;

REVOKE ALL ON SCHEMA app_security FROM PUBLIC;
GRANT USAGE ON SCHEMA app_security TO authenticated, service_role, postgres;

COMMENT ON SCHEMA app_security IS
  'Internal security schema (non-exposed via PostgREST) for RLS helper functions and integrity triggers.';

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION app_security.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Append-only immutability guard for audit & security tables
CREATE OR REPLACE FUNCTION app_security.prevent_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Audit and security log records are immutable (% on %.% is forbidden)',
    TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

-- Lock down default execution privileges
REVOKE ALL ON FUNCTION app_security.set_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.prevent_log_mutation() FROM PUBLIC;

COMMIT;
