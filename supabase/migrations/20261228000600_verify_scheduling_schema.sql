-- =============================================================================
-- Migration 20261228000600: Verify Class Scheduling Schema, Constraints & RLS
-- Read-only assertion block (raises exception on any missing object).
-- =============================================================================

DO $$
DECLARE
  v_cnt integer;
  v_tbl text;
  v_rls boolean;
BEGIN
  -- 1. Required new tables exist & have RLS enabled
  FOREACH v_tbl IN ARRAY ARRAY[
    'branch_closures',
    'class_schedule_exceptions',
    'class_schedule_generation_logs',
    'class_schedule_change_logs',
    'class_schedule_conflicts',
    'class_scheduling_settings'
  ] LOOP
    SELECT relrowsecurity INTO v_rls
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = v_tbl;

    IF v_rls IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Table public.% missing or RLS not enabled', v_tbl;
    END IF;
  END LOOP;

  -- 2. Buffer-aware GiST exclusion constraints exist
  SELECT count(*) INTO v_cnt
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  WHERE con.contype = 'x'
    AND con.conname IN ('ex_class_sessions_facility_no_overlap', 'ex_class_session_trainers_no_overlap')
    AND pg_get_constraintdef(con.oid) LIKE '%occupied_range%';

  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'Expected 2 occupied_range GiST exclusion constraints, found %', v_cnt;
  END IF;

  -- 3. Nullable facility_id on class_schedules and class_sessions
  SELECT count(*) INTO v_cnt
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name IN ('class_schedules', 'class_sessions')
    AND column_name = 'facility_id'
    AND is_nullable = 'YES';

  IF v_cnt <> 2 THEN
    RAISE EXCEPTION 'Expected facility_id nullable on both class_schedules and class_sessions, found %', v_cnt;
  END IF;

  -- 4. Permissions & screens seeded
  SELECT count(*) INTO v_cnt
  FROM public.permissions
  WHERE code LIKE 'class_scheduling.%' AND is_active = true;

  IF v_cnt < 30 THEN
    RAISE EXCEPTION 'Expected >= 30 class_scheduling.* permissions, found %', v_cnt;
  END IF;

  SELECT count(*) INTO v_cnt
  FROM public.app_screens
  WHERE code LIKE 'SCR-SCH-%' AND is_active = true;

  IF v_cnt < 14 THEN
    RAISE EXCEPTION 'Expected >= 14 SCR-SCH-* screens, found %', v_cnt;
  END IF;

  -- 5. Change log immutability trigger exists
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    WHERE c.relname = 'class_schedule_change_logs' AND t.tgname = 'trg_class_schedule_change_logs_immutable'
  ) THEN
    RAISE EXCEPTION 'Missing immutability trigger on public.class_schedule_change_logs';
  END IF;

  RAISE NOTICE 'Class Scheduling schema verification PASSED (tables=6, GiST=2, perms=%, screens=%).',
    (SELECT count(*) FROM public.permissions WHERE code LIKE 'class_scheduling.%' AND is_active = true),
    (SELECT count(*) FROM public.app_screens WHERE code LIKE 'SCR-SCH-%' AND is_active = true);
END $$;
