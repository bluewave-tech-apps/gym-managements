-- =============================================================================
-- Migration 0025: Membership Lifecycle Schema & Security Verification Assertions
-- =============================================================================

DO $$
DECLARE
  v_table_count int;
  v_missing_rls text;
  v_role_count int;
  v_module_count int;
  v_anon_grants int;
  v_missing_triggers text;
BEGIN
  -- 1. Confirm expected public table count (25 Phase 1 + 17 Lifecycle = 42)
  SELECT count(*) INTO v_table_count
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE';

  IF v_table_count <> 42 THEN
    RAISE EXCEPTION 'Expected 42 public tables, found %', v_table_count;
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

  -- 3. Confirm zero anon table grants
  SELECT count(*) INTO v_anon_grants
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND grantee = 'anon';

  IF v_anon_grants > 0 THEN
    RAISE EXCEPTION 'Security violation: anon holds % table grant(s) in public schema', v_anon_grants;
  END IF;

  -- 4. Confirm system roles & modules seeded (10 + 2 = 12 roles, 11 + 6 = 17 modules)
  SELECT count(*) INTO v_role_count FROM public.roles WHERE is_system = true AND organization_id IS NULL;
  SELECT count(*) INTO v_module_count FROM public.app_modules;

  IF v_role_count <> 12 THEN
    RAISE EXCEPTION 'Expected 12 system roles, found %', v_role_count;
  END IF;

  IF v_module_count <> 17 THEN
    RAISE EXCEPTION 'Expected 17 app modules, found %', v_module_count;
  END IF;

  -- 5. Confirm critical immutability & payment-gate triggers exist
  SELECT string_agg(expected.tg, ', ') INTO v_missing_triggers
  FROM (VALUES
    ('trg_payments_immutable'),
    ('trg_payments_full_amount'),
    ('trg_payment_refunds_immutable'),
    ('trg_payment_refunds_amount_guard'),
    ('trg_sbs_immutable'),
    ('trg_ssh_immutable'),
    ('trg_maa_immutable'),
    ('trg_attendance_no_delete'),
    ('trg_subs_payment_gate'),
    ('trg_members_guard_duplicates')
  ) AS expected(tg)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_trigger t WHERE t.tgname = expected.tg AND NOT t.tgisinternal
  );

  IF v_missing_triggers IS NOT NULL THEN
    RAISE EXCEPTION 'Missing critical trigger(s): %', v_missing_triggers;
  END IF;

  RAISE NOTICE 'ALL MEMBERSHIP LIFECYCLE DB ASSERTIONS PASSED (% tables, % system roles, % modules)',
    v_table_count, v_role_count, v_module_count;
END;
$$;
