-- =============================================================================
-- RLS & Immutability Verification Suite: Member Portal & Smart QR Check-in
-- Run as: psql -v ON_ERROR_STOP=1 -U supabase_admin -d gym -f scripts/verify-member-portal-rls.sql
-- =============================================================================

\set ON_ERROR_STOP on

DO $$
DECLARE
  v_tbl text;
  v_rls boolean;
  v_cnt integer;
BEGIN
  -- 1. Verify RLS is enabled on all 5 new tables
  FOREACH v_tbl IN ARRAY ARRAY[
    'branch_qr_codes',
    'self_checkin_challenges',
    'self_checkin_attempts',
    'self_checkin_requests',
    'member_portal_preferences'
  ] LOOP
    SELECT c.relrowsecurity INTO v_rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_tbl;

    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'FAIL: RLS not enabled on public.%', v_tbl;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS: RLS enabled on all 5 member portal tables';

  -- 2. Verify anon has ZERO privileges on all 5 tables
  FOREACH v_tbl IN ARRAY ARRAY[
    'branch_qr_codes',
    'self_checkin_challenges',
    'self_checkin_attempts',
    'self_checkin_requests',
    'member_portal_preferences'
  ] LOOP
    IF has_table_privilege('anon', 'public.' || v_tbl, 'SELECT')
       OR has_table_privilege('anon', 'public.' || v_tbl, 'INSERT')
       OR has_table_privilege('anon', 'public.' || v_tbl, 'UPDATE')
       OR has_table_privilege('anon', 'public.' || v_tbl, 'DELETE') THEN
      RAISE EXCEPTION 'FAIL: anon has unexpected privilege on public.%', v_tbl;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS: anon has zero privileges on all 5 tables';

  -- 3. Verify authenticated has ZERO privileges on self_checkin_challenges
  IF has_table_privilege('authenticated', 'public.self_checkin_challenges', 'SELECT')
     OR has_table_privilege('authenticated', 'public.self_checkin_challenges', 'INSERT')
     OR has_table_privilege('authenticated', 'public.self_checkin_challenges', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.self_checkin_challenges', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: authenticated must have zero privileges on self_checkin_challenges';
  END IF;
  RAISE NOTICE 'PASS: self_checkin_challenges is strictly server-only';

  -- 4. Verify authenticated has SELECT-only (zero write grants) on remaining 4 tables
  FOREACH v_tbl IN ARRAY ARRAY[
    'branch_qr_codes',
    'self_checkin_attempts',
    'self_checkin_requests',
    'member_portal_preferences'
  ] LOOP
    IF NOT has_table_privilege('authenticated', 'public.' || v_tbl, 'SELECT') THEN
      RAISE EXCEPTION 'FAIL: authenticated missing SELECT on public.%', v_tbl;
    END IF;
    IF has_table_privilege('authenticated', 'public.' || v_tbl, 'INSERT')
       OR has_table_privilege('authenticated', 'public.' || v_tbl, 'UPDATE')
       OR has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE') THEN
      RAISE EXCEPTION 'FAIL: authenticated has unexpected write privilege on public.%', v_tbl;
    END IF;
  END LOOP;
  RAISE NOTICE 'PASS: authenticated has SELECT-only on 4 member portal tables';

  -- 5. Verify immutability trigger exists on self_checkin_attempts
  SELECT count(*) INTO v_cnt
  FROM pg_trigger
  WHERE tgrelid = 'public.self_checkin_attempts'::regclass
    AND tgname = 'trg_self_checkin_attempts_immutable'
    AND NOT tgisinternal;
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL: immutability trigger missing on self_checkin_attempts';
  END IF;
  RAISE NOTICE 'PASS: immutability trigger present on self_checkin_attempts';

  -- 6. Verify member_self_check_in method CHECK constraints updated
  SELECT count(*) INTO v_cnt
  FROM pg_constraint
  WHERE conrelid = 'public.attendance_records'::regclass
    AND conname = 'ar_method_chk'
    AND pg_get_constraintdef(oid) LIKE '%member_self_check_in%';
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL: ar_method_chk missing member_self_check_in';
  END IF;
  SELECT count(*) INTO v_cnt
  FROM pg_constraint
  WHERE conrelid = 'public.membership_access_attempts'::regclass
    AND conname = 'maa_method_chk'
    AND pg_get_constraintdef(oid) LIKE '%member_self_check_in%';
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL: maa_method_chk missing member_self_check_in';
  END IF;
  RAISE NOTICE 'PASS: entry_method CHECK constraints include member_self_check_in';

  -- 7. Verify additive member self-read RLS policies exist
  SELECT count(*) INTO v_cnt
  FROM pg_policies
  WHERE schemaname = 'public'
    AND (
      (tablename = 'branch_qr_codes' AND policyname = 'bqr_select')
      OR (tablename = 'self_checkin_attempts' AND policyname = 'sca_select')
      OR (tablename = 'self_checkin_requests' AND policyname = 'scr_select')
      OR (tablename = 'member_portal_preferences' AND policyname = 'mpp_select')
      OR (tablename = 'attendance_records' AND policyname = 'ar_member_self_select')
      OR (tablename = 'membership_subscriptions' AND policyname = 'subs_member_self_select')
    );
  IF v_cnt <> 6 THEN
    RAISE EXCEPTION 'FAIL: expected 6 RLS policies, found %', v_cnt;
  END IF;
  RAISE NOTICE 'PASS: all 6 RLS policies verified';
END $$;
