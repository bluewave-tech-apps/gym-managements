-- =============================================================================
-- Migration 0015: Automated Schema, Security, and RLS Verification Assertions
-- Safe read-only assertions; fails loudly if any security invariant is violated.
-- =============================================================================

DO $$
DECLARE
  v_missing_rls text;
  v_pw_cols text;
  v_table_count int;
  v_role_count int;
  v_module_count int;
BEGIN
  -- 1. Confirm expected table count (25 tables in public)
  SELECT count(*) INTO v_table_count
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE';

  IF v_table_count <> 25 THEN
    RAISE EXCEPTION 'Expected 25 public tables, found %', v_table_count;
  END IF;

  -- 2. Confirm EVERY public table has RLS enabled
  SELECT string_agg(c.relname, ', ') INTO v_missing_rls
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relrowsecurity IS NOT TRUE;

  IF v_missing_rls IS NOT NULL THEN
    RAISE EXCEPTION 'RLS NOT enabled on public tables: %', v_missing_rls;
  END IF;

  -- 3. Confirm NO password credential columns exist in public schema
  --    (allow typed policy settings on organization_settings only)
  SELECT string_agg(table_name || '.' || column_name, ', ') INTO v_pw_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND column_name ILIKE '%password%'
    AND NOT (
      table_name = 'organization_settings'
      AND column_name IN ('password_min_length', 'password_require_complexity')
    );

  IF v_pw_cols IS NOT NULL THEN
    RAISE EXCEPTION 'Forbidden password column(s) found in public schema: %', v_pw_cols;
  END IF;

  -- 4. Confirm system roles & modules seeded
  SELECT count(*) INTO v_role_count FROM public.roles WHERE is_system = true;
  SELECT count(*) INTO v_module_count FROM public.app_modules;

  IF v_role_count <> 10 THEN
    RAISE EXCEPTION 'Expected 10 system roles, found %', v_role_count;
  END IF;

  IF v_module_count <> 11 THEN
    RAISE EXCEPTION 'Expected 11 app modules, found %', v_module_count;
  END IF;

  -- 5. Confirm anon cannot execute has_permission
  IF has_function_privilege('anon', 'app_security.has_permission(uuid, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Security violation: anon can execute app_security.has_permission';
  END IF;

  RAISE NOTICE 'ALL PHASE 1 DATABASE ASSERTIONS PASSED (% tables, % system roles, % modules)',
    v_table_count, v_role_count, v_module_count;
END;
$$;
