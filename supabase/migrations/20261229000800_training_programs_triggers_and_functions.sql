-- =============================================================================
-- Migration 20261229000800: Triggers & app_security Helper Functions
-- - updated_at triggers on all mutable new tables.
-- - prevent_log_mutation append-only guards on status history, extensions, audit logs.
-- - Immutability triggers protecting published training_program_versions and
--   their child rows (goals, phases, weeks, sessions, session exercises).
-- - Non-recursive RLS helper functions for assigned trainers & own members.
-- - Atomic sequence generator for assessments & assignments.
-- - Publish-readiness validator function.
-- =============================================================================

BEGIN;

-- 1. updated_at triggers ------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'training_program_settings',
    'training_number_sequences',
    'exercise_categories',
    'muscle_groups',
    'exercise_equipment',
    'exercises',
    'training_goals',
    'training_program_versions',
    'training_program_phases',
    'training_program_weeks',
    'training_program_sessions',
    'training_session_exercises',
    'member_training_assessments',
    'member_assessment_metrics',
    'member_training_programs',
    'member_program_trainers',
    'member_program_phases',
    'member_program_weeks',
    'member_program_sessions',
    'member_program_exercises',
    'member_workout_sessions',
    'member_exercise_logs',
    'member_exercise_set_logs',
    'member_program_pause_periods'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at()',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- 2. Append-only immutability triggers ----------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'member_program_status_history',
    'member_program_extensions',
    'training_program_audit_logs',
    'trainer_program_reviews'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_immutable ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_immutable BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation()',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- 3. Immutability for published training_program_versions ---------------------
CREATE OR REPLACE FUNCTION app_security.guard_training_program_version_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'archived') THEN
      RAISE EXCEPTION 'Cannot delete published or archived training program version %', OLD.id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  -- Allow ONLY published -> archived (plus updated_at/updated_by/archived_at)
  IF OLD.status = 'published' THEN
    IF NEW.status = 'archived'
       AND NEW.organization_id = OLD.organization_id
       AND NEW.program_id = OLD.program_id
       AND NEW.version_number = OLD.version_number
       AND NEW.title = OLD.title
       AND NEW.description IS NOT DISTINCT FROM OLD.description
       AND NEW.target_fitness_level IS NOT DISTINCT FROM OLD.target_fitness_level
       AND NEW.duration_weeks = OLD.duration_weeks
       AND NEW.days_per_week IS NOT DISTINCT FROM OLD.days_per_week
       AND NEW.estimated_session_minutes IS NOT DISTINCT FROM OLD.estimated_session_minutes
       AND NEW.published_at IS NOT DISTINCT FROM OLD.published_at
       AND NEW.published_by IS NOT DISTINCT FROM OLD.published_by
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Published training program version % is immutable. Create a new draft version instead.', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD.status = 'archived' THEN
    RAISE EXCEPTION 'Archived training program version % is immutable.', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tpv_immutable ON public.training_program_versions;
CREATE TRIGGER trg_tpv_immutable
  BEFORE UPDATE OR DELETE ON public.training_program_versions
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_training_program_version_immutable();

-- 4. Immutability for child tables of published/archived program versions -----
CREATE OR REPLACE FUNCTION app_security.guard_training_program_version_child_immutable()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_version_id uuid;
  v_status text;
BEGIN
  v_version_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.version_id ELSE NEW.version_id END;
  SELECT status INTO v_status
  FROM public.training_program_versions
  WHERE id = v_version_id;

  IF v_status IN ('published', 'archived') THEN
    RAISE EXCEPTION 'Cannot modify % on % training program version %', TG_TABLE_NAME, v_status, v_version_id
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.version_id IS DISTINCT FROM NEW.version_id THEN
    SELECT status INTO v_status
    FROM public.training_program_versions
    WHERE id = OLD.version_id;
    IF v_status IN ('published', 'archived') THEN
      RAISE EXCEPTION 'Cannot detach % from % training program version %', TG_TABLE_NAME, v_status, OLD.version_id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'training_program_goals',
    'training_program_phases',
    'training_program_weeks',
    'training_program_sessions',
    'training_session_exercises'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_version_immutable ON public.%I', v_tbl, v_tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_%I_version_immutable BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_security.guard_training_program_version_child_immutable()',
      v_tbl, v_tbl
    );
  END LOOP;
END $$;

-- 5. Cross-entity integrity for member_training_programs ----------------------
CREATE OR REPLACE FUNCTION app_security.guard_member_training_program_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_asm_member uuid;
  v_asm_status text;
  v_ver_status text;
  v_ver_program uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT member_id, status INTO v_asm_member, v_asm_status
    FROM public.member_training_assessments
    WHERE organization_id = NEW.organization_id AND id = NEW.assessment_id;

    IF v_asm_member IS DISTINCT FROM NEW.member_id THEN
      RAISE EXCEPTION 'Assessment % does not belong to member %', NEW.assessment_id, NEW.member_id
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_asm_status <> 'approved' THEN
      RAISE EXCEPTION 'Assessment % must be approved before program assignment (current: %)', NEW.assessment_id, v_asm_status
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT status, program_id INTO v_ver_status, v_ver_program
    FROM public.training_program_versions
    WHERE organization_id = NEW.organization_id AND id = NEW.source_version_id;

    IF v_ver_program IS DISTINCT FROM NEW.source_program_id THEN
      RAISE EXCEPTION 'Source version % does not belong to program %', NEW.source_version_id, NEW.source_program_id
        USING ERRCODE = 'check_violation';
    END IF;

    IF v_ver_status <> 'published' THEN
      RAISE EXCEPTION 'Only published training program versions can be assigned (current: %)', v_ver_status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_mtp_integrity ON public.member_training_programs;
CREATE TRIGGER trg_mtp_integrity
  BEFORE INSERT ON public.member_training_programs
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_member_training_program_integrity();

-- 6. Atomic sequence generator ------------------------------------------------
CREATE OR REPLACE FUNCTION app_security.next_training_number(
  p_org_id uuid,
  p_sequence_type text,
  p_at timestamptz DEFAULT now()
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_period text;
  v_prefix text;
  v_next bigint;
BEGIN
  IF p_sequence_type = 'assessment' THEN
    v_prefix := 'ASM';
  ELSIF p_sequence_type = 'assignment' THEN
    v_prefix := 'TPG';
  ELSE
    RAISE EXCEPTION 'Invalid training sequence type: %', p_sequence_type;
  END IF;

  v_period := to_char(p_at AT TIME ZONE 'UTC', 'YYYYMM');

  INSERT INTO public.training_number_sequences (organization_id, sequence_type, period_key, last_value)
  VALUES (p_org_id, p_sequence_type, v_period, 1)
  ON CONFLICT (organization_id, sequence_type, period_key)
  DO UPDATE SET
    last_value = public.training_number_sequences.last_value + 1,
    updated_at = now()
  RETURNING last_value INTO v_next;

  RETURN v_prefix || '-' || v_period || '-' || lpad(v_next::text, 5, '0');
END;
$$;

-- 7. Non-recursive RLS helpers (assigned trainer & own member) ----------------
CREATE OR REPLACE FUNCTION app_security.is_trainer_assigned_to_member_program(
  p_org_id uuid,
  p_member_program_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.member_program_trainers mpt
    JOIN public.trainers t
      ON t.organization_id = mpt.organization_id
     AND t.id = mpt.trainer_id
    JOIN public.employees e
      ON e.organization_id = t.organization_id
     AND e.id = t.employee_id
    WHERE mpt.organization_id = p_org_id
      AND mpt.member_program_id = p_member_program_id
      AND mpt.is_active = true
      AND e.user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_trainer_assigned_to_member(
  p_org_id uuid,
  p_member_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.member_training_programs mtp
    JOIN public.member_program_trainers mpt
      ON mpt.organization_id = mtp.organization_id
     AND mpt.member_program_id = mtp.id
     AND mpt.is_active = true
    JOIN public.trainers t
      ON t.organization_id = mpt.organization_id
     AND t.id = mpt.trainer_id
    JOIN public.employees e
      ON e.organization_id = t.organization_id
     AND e.id = t.employee_id
    WHERE mtp.organization_id = p_org_id
      AND mtp.member_id = p_member_id
      AND e.user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_own_member_record(
  p_org_id uuid,
  p_member_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.members m
    WHERE m.organization_id = p_org_id
      AND m.id = p_member_id
      AND m.user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_own_member_program(
  p_org_id uuid,
  p_member_program_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.member_training_programs mtp
    JOIN public.members m
      ON m.organization_id = mtp.organization_id
     AND m.id = mtp.member_id
    WHERE mtp.organization_id = p_org_id
      AND mtp.id = p_member_program_id
      AND m.user_id = p_user_id
  );
$$;

-- 8. Publish readiness validator (called before publishing a draft version) ---
CREATE OR REPLACE FUNCTION app_security.validate_training_program_version_publishable(
  p_org_id uuid,
  p_version_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_status text;
  v_goals int;
  v_weeks int;
  v_sessions int;
  v_errors text[] := ARRAY[]::text[];
BEGIN
  SELECT status INTO v_status
  FROM public.training_program_versions
  WHERE organization_id = p_org_id AND id = p_version_id;

  IF v_status IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'errors', ARRAY['Program version not found.']);
  END IF;

  IF v_status <> 'draft' THEN
    RETURN jsonb_build_object('valid', false, 'errors', ARRAY['Only draft versions can be published.']);
  END IF;

  SELECT count(*) INTO v_goals FROM public.training_program_goals WHERE organization_id = p_org_id AND version_id = p_version_id;
  SELECT count(*) INTO v_weeks FROM public.training_program_weeks WHERE organization_id = p_org_id AND version_id = p_version_id;
  SELECT count(*) INTO v_sessions FROM public.training_program_sessions WHERE organization_id = p_org_id AND version_id = p_version_id;

  IF v_goals < 1 THEN
    v_errors := array_append(v_errors, 'At least one training goal is required before publishing.');
  END IF;
  IF v_weeks < 1 THEN
    v_errors := array_append(v_errors, 'At least one training week is required before publishing.');
  END IF;
  IF v_sessions < 1 THEN
    v_errors := array_append(v_errors, 'At least one training session is required before publishing.');
  END IF;

  RETURN jsonb_build_object(
    'valid', array_length(v_errors, 1) IS NULL,
    'errors', COALESCE(v_errors, ARRAY[]::text[]),
    'counts', jsonb_build_object('goals', v_goals, 'weeks', v_weeks, 'sessions', v_sessions)
  );
END;
$$;

-- Restrict execute grants cleanly
REVOKE ALL ON FUNCTION app_security.next_training_number(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_security.next_training_number(uuid, text, timestamptz) TO service_role, postgres;

REVOKE ALL ON FUNCTION app_security.is_trainer_assigned_to_member_program(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.is_trainer_assigned_to_member_program(uuid, uuid, uuid) TO authenticated, service_role, postgres;

REVOKE ALL ON FUNCTION app_security.is_trainer_assigned_to_member(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.is_trainer_assigned_to_member(uuid, uuid, uuid) TO authenticated, service_role, postgres;

REVOKE ALL ON FUNCTION app_security.is_own_member_record(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.is_own_member_record(uuid, uuid, uuid) TO authenticated, service_role, postgres;

REVOKE ALL ON FUNCTION app_security.is_own_member_program(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.is_own_member_program(uuid, uuid, uuid) TO authenticated, service_role, postgres;

REVOKE ALL ON FUNCTION app_security.validate_training_program_version_publishable(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_security.validate_training_program_version_publishable(uuid, uuid) TO authenticated, service_role, postgres;

COMMIT;
