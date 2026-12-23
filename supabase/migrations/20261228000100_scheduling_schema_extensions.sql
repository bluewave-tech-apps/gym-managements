-- =============================================================================
-- Migration 20261228000100: Class Scheduling Schema Extensions (Additive)
-- Extends existing live tables:
--   - public.classes (requires_facility)
--   - public.class_schedules (series metadata, monthly/RRULE, end condition, generation tracking, nullable facility_id)
--   - public.class_schedule_trainers (role)
--   - public.class_sessions (session_type, timezone, duration, booking_availability, buffers, occupied_range, replacement, occurrence key, audit cols, nullable facility_id)
--   - public.class_session_trainers (assigned_by, trainer_buffer_minutes, occupied_range, notes)
--   - public.session_status_history (widen change_scope to include all_future_unexecuted)
-- Updates triggers & GiST exclusion constraints to enforce buffer-aware overlap protection.
-- Rollback: Drop added triggers/constraints/columns carefully (additive only; zero data loss).
-- =============================================================================

BEGIN;

SET LOCAL search_path = public, extensions;

-- Precondition: verify live base Operations tables exist before altering
DO $$
DECLARE
  v_missing text[];
BEGIN
  SELECT array_agg(t) INTO v_missing
  FROM unnest(ARRAY[
    'classes', 'class_schedules', 'class_schedule_trainers',
    'class_sessions', 'class_session_trainers', 'session_status_history',
    'facilities', 'facility_areas', 'branches'
  ]) AS t
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = t
  );

  IF array_length(v_missing, 1) > 0 THEN
    RAISE EXCEPTION 'Missing prerequisite live tables for Class Scheduling extension: %', array_to_string(v_missing, ', ');
  END IF;
END $$;

-- 1. public.classes -----------------------------------------------------------
ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS requires_facility boolean NOT NULL DEFAULT true;

-- 2. public.class_schedules ---------------------------------------------------
ALTER TABLE public.class_schedules
  ALTER COLUMN facility_id DROP NOT NULL;

ALTER TABLE public.class_schedules
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS series_code text,
  ADD COLUMN IF NOT EXISTS duration_minutes integer,
  ADD COLUMN IF NOT EXISTS recurrence_interval integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS monthly_pattern jsonb,
  ADD COLUMN IF NOT EXISTS rrule_string text,
  ADD COLUMN IF NOT EXISTS end_condition text NOT NULL DEFAULT 'never',
  ADD COLUMN IF NOT EXISTS max_occurrences integer,
  ADD COLUMN IF NOT EXISTS booking_open_offset_minutes integer,
  ADD COLUMN IF NOT EXISTS booking_close_offset_minutes integer,
  ADD COLUMN IF NOT EXISTS generation_horizon_days integer,
  ADD COLUMN IF NOT EXISTS last_generated_until date,
  ADD COLUMN IF NOT EXISTS generation_due_at timestamptz,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL;

-- Safe backfill for any pre-existing schedule rows
UPDATE public.class_schedules
SET duration_minutes = GREATEST(1, ROUND(EXTRACT(EPOCH FROM (local_end_time - local_start_time)) / 60)::int)
WHERE duration_minutes IS NULL;

-- Drop & re-add recurrence check to support 'monthly'
ALTER TABLE public.class_schedules
  DROP CONSTRAINT IF EXISTS cs_recurrence_chk;

ALTER TABLE public.class_schedules
  ADD CONSTRAINT cs_recurrence_chk CHECK (
    recurrence_type IN ('one_time', 'daily', 'weekly', 'monthly')
  );

ALTER TABLE public.class_schedules
  DROP CONSTRAINT IF EXISTS cs_duration_chk,
  DROP CONSTRAINT IF EXISTS cs_interval_chk,
  DROP CONSTRAINT IF EXISTS cs_end_condition_chk,
  DROP CONSTRAINT IF EXISTS cs_max_occ_chk,
  DROP CONSTRAINT IF EXISTS cs_horizon_chk,
  DROP CONSTRAINT IF EXISTS cs_monthly_pattern_obj_chk,
  DROP CONSTRAINT IF EXISTS cs_booking_offsets_chk;

ALTER TABLE public.class_schedules
  ADD CONSTRAINT cs_duration_chk CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  ADD CONSTRAINT cs_interval_chk CHECK (recurrence_interval >= 1 AND recurrence_interval <= 52),
  ADD CONSTRAINT cs_end_condition_chk CHECK (end_condition IN ('never', 'on_date', 'after_occurrences')),
  ADD CONSTRAINT cs_max_occ_chk CHECK (
    (end_condition <> 'after_occurrences' AND (max_occurrences IS NULL OR max_occurrences > 0))
    OR (end_condition = 'after_occurrences' AND max_occurrences IS NOT NULL AND max_occurrences > 0)
  ),
  ADD CONSTRAINT cs_horizon_chk CHECK (generation_horizon_days IS NULL OR (generation_horizon_days >= 1 AND generation_horizon_days <= 365)),
  ADD CONSTRAINT cs_monthly_pattern_obj_chk CHECK (monthly_pattern IS NULL OR jsonb_typeof(monthly_pattern) = 'object'),
  ADD CONSTRAINT cs_booking_offsets_chk CHECK (
    (booking_open_offset_minutes IS NULL OR booking_open_offset_minutes >= 0)
    AND (booking_close_offset_minutes IS NULL OR booking_close_offset_minutes >= 0)
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_class_schedules_org_series_code
  ON public.class_schedules (organization_id, series_code)
  WHERE series_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_class_schedules_due_gen
  ON public.class_schedules (status, last_generated_until)
  WHERE status = 'active';

-- 3. public.class_schedule_trainers -------------------------------------------
ALTER TABLE public.class_schedule_trainers
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'lead';

UPDATE public.class_schedule_trainers
SET role = CASE WHEN is_primary THEN 'lead' ELSE 'assistant' END
WHERE role NOT IN ('lead', 'assistant');

ALTER TABLE public.class_schedule_trainers
  DROP CONSTRAINT IF EXISTS cst_role_chk;

ALTER TABLE public.class_schedule_trainers
  ADD CONSTRAINT cst_role_chk CHECK (role IN ('lead', 'assistant'));

-- 4. public.class_sessions ----------------------------------------------------
ALTER TABLE public.class_sessions
  ALTER COLUMN facility_id DROP NOT NULL;

ALTER TABLE public.class_sessions
  ADD COLUMN IF NOT EXISTS session_type text NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS duration_minutes integer,
  ADD COLUMN IF NOT EXISTS booking_availability text NOT NULL DEFAULT 'not_open',
  ADD COLUMN IF NOT EXISTS setup_buffer_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cleanup_buffer_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS occupied_range tstzrange,
  ADD COLUMN IF NOT EXISTS original_occurrence_key text,
  ADD COLUMN IF NOT EXISTS replaced_session_id uuid,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL;

-- Backfill computed fields safely
UPDATE public.class_sessions
SET
  duration_minutes = COALESCE(duration_minutes, GREATEST(1, ROUND(EXTRACT(EPOCH FROM (ends_at - starts_at)) / 60)::int)),
  occupied_range = tstzrange(
    starts_at - (setup_buffer_minutes * interval '1 minute'),
    ends_at + (cleanup_buffer_minutes * interval '1 minute'),
    '[)'
  ),
  original_occurrence_key = CASE
    WHEN schedule_id IS NOT NULL AND original_occurrence_key IS NULL
    THEN to_char(occurrence_date, 'YYYY-MM-DD') || 'T' || to_char(starts_at AT TIME ZONE timezone, 'HH24:MI')
    ELSE original_occurrence_key
  END
WHERE occupied_range IS NULL OR duration_minutes IS NULL;

ALTER TABLE public.class_sessions
  ALTER COLUMN occupied_range SET NOT NULL;

ALTER TABLE public.class_sessions
  DROP CONSTRAINT IF EXISTS csess_session_type_chk,
  DROP CONSTRAINT IF EXISTS csess_booking_avail_chk,
  DROP CONSTRAINT IF EXISTS csess_buffers_chk,
  DROP CONSTRAINT IF EXISTS csess_duration_chk,
  DROP CONSTRAINT IF EXISTS csess_replaced_session_fk;

ALTER TABLE public.class_sessions
  ADD CONSTRAINT csess_session_type_chk CHECK (
    session_type IN ('one_time', 'recurring', 'manual', 'replacement')
  ),
  ADD CONSTRAINT csess_booking_avail_chk CHECK (
    booking_availability IN ('not_open', 'open', 'closed')
  ),
  ADD CONSTRAINT csess_buffers_chk CHECK (
    setup_buffer_minutes >= 0 AND setup_buffer_minutes <= 240
    AND cleanup_buffer_minutes >= 0 AND cleanup_buffer_minutes <= 240
  ),
  ADD CONSTRAINT csess_duration_chk CHECK (
    duration_minutes IS NULL OR duration_minutes > 0
  ),
  ADD CONSTRAINT csess_replaced_session_fk
    FOREIGN KEY (organization_id, replaced_session_id)
    REFERENCES public.class_sessions(organization_id, id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_class_sessions_schedule_occurrence_key
  ON public.class_sessions (schedule_id, original_occurrence_key)
  WHERE schedule_id IS NOT NULL AND original_occurrence_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_class_sessions_org_status_starts
  ON public.class_sessions (organization_id, status, starts_at);

CREATE INDEX IF NOT EXISTS idx_class_sessions_occupied_range
  ON public.class_sessions USING gist (occupied_range);

-- 5. public.class_session_trainers --------------------------------------------
ALTER TABLE public.class_session_trainers
  ADD COLUMN IF NOT EXISTS assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS trainer_buffer_minutes integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS occupied_range tstzrange,
  ADD COLUMN IF NOT EXISTS notes text;

UPDATE public.class_session_trainers
SET occupied_range = tstzrange(
  starts_at - (trainer_buffer_minutes * interval '1 minute'),
  ends_at + (trainer_buffer_minutes * interval '1 minute'),
  '[)'
)
WHERE occupied_range IS NULL;

ALTER TABLE public.class_session_trainers
  ALTER COLUMN occupied_range SET NOT NULL;

ALTER TABLE public.class_session_trainers
  DROP CONSTRAINT IF EXISTS csst_buffer_chk;

ALTER TABLE public.class_session_trainers
  ADD CONSTRAINT csst_buffer_chk CHECK (trainer_buffer_minutes >= 0 AND trainer_buffer_minutes <= 240);

-- 6. Trigger functions for computed occupied_range & branch consistency -------
CREATE OR REPLACE FUNCTION app_security.sync_class_session_computed_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.ends_at <= NEW.starts_at THEN
    RAISE EXCEPTION 'Session ends_at must be strictly after starts_at' USING ERRCODE = '22023';
  END IF;

  NEW.duration_minutes := GREATEST(1, ROUND(EXTRACT(EPOCH FROM (NEW.ends_at - NEW.starts_at)) / 60)::int);
  NEW.occupied_range := tstzrange(
    NEW.starts_at - (COALESCE(NEW.setup_buffer_minutes, 0) * interval '1 minute'),
    NEW.ends_at + (COALESCE(NEW.cleanup_buffer_minutes, 0) * interval '1 minute'),
    '[)'
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.sync_class_session_computed_fields() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_class_sessions_computed_fields ON public.class_sessions;
CREATE TRIGGER trg_class_sessions_computed_fields
  BEFORE INSERT OR UPDATE OF starts_at, ends_at, setup_buffer_minutes, cleanup_buffer_minutes
  ON public.class_sessions
  FOR EACH ROW EXECUTE FUNCTION app_security.sync_class_session_computed_fields();

CREATE OR REPLACE FUNCTION app_security.guard_scheduling_branch_consistency()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_fac_branch uuid;
  v_area_fac uuid;
  v_area_branch uuid;
BEGIN
  IF NEW.facility_id IS NOT NULL THEN
    SELECT f.branch_id INTO v_fac_branch
    FROM public.facilities f
    WHERE f.organization_id = NEW.organization_id AND f.id = NEW.facility_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Facility not found in organization' USING ERRCODE = '23503';
    END IF;

    IF v_fac_branch <> NEW.branch_id THEN
      RAISE EXCEPTION 'Facility must belong to the same branch as the schedule/session' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.area_id IS NOT NULL THEN
    IF NEW.facility_id IS NULL THEN
      RAISE EXCEPTION 'Facility area cannot be assigned without a facility' USING ERRCODE = '23514';
    END IF;

    SELECT a.facility_id, a.branch_id INTO v_area_fac, v_area_branch
    FROM public.facility_areas a
    WHERE a.organization_id = NEW.organization_id AND a.id = NEW.area_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Facility area not found in organization' USING ERRCODE = '23503';
    END IF;

    IF v_area_fac <> NEW.facility_id OR v_area_branch <> NEW.branch_id THEN
      RAISE EXCEPTION 'Facility area must belong to the assigned facility and branch' USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_scheduling_branch_consistency() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_class_schedules_branch_consistency ON public.class_schedules;
CREATE TRIGGER trg_class_schedules_branch_consistency
  BEFORE INSERT OR UPDATE OF branch_id, facility_id, area_id
  ON public.class_schedules
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_scheduling_branch_consistency();

DROP TRIGGER IF EXISTS trg_class_sessions_branch_consistency ON public.class_sessions;
CREATE TRIGGER trg_class_sessions_branch_consistency
  BEFORE INSERT OR UPDATE OF branch_id, facility_id, area_id
  ON public.class_sessions
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_scheduling_branch_consistency();

-- Update trainer sync triggers to keep occupied_range synchronized with buffers
CREATE OR REPLACE FUNCTION app_security.sync_session_trainer_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sess record;
BEGIN
  SELECT s.starts_at, s.ends_at, s.status
  INTO v_sess
  FROM public.class_sessions s
  WHERE s.organization_id = NEW.organization_id
    AND s.id = NEW.session_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class session not found for trainer assignment' USING ERRCODE = 'P0002';
  END IF;

  NEW.starts_at := v_sess.starts_at;
  NEW.ends_at := v_sess.ends_at;
  NEW.session_status := v_sess.status;
  NEW.occupied_range := tstzrange(
    v_sess.starts_at - (COALESCE(NEW.trainer_buffer_minutes, 0) * interval '1 minute'),
    v_sess.ends_at + (COALESCE(NEW.trainer_buffer_minutes, 0) * interval '1 minute'),
    '[)'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_csst_sync_before_insert ON public.class_session_trainers;
CREATE TRIGGER trg_csst_sync_before_insert
  BEFORE INSERT OR UPDATE OF session_id, trainer_buffer_minutes
  ON public.class_session_trainers
  FOR EACH ROW EXECUTE FUNCTION app_security.sync_session_trainer_before_insert();

CREATE OR REPLACE FUNCTION app_security.sync_session_trainers_after_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.starts_at IS DISTINCT FROM OLD.starts_at
     OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
     OR NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.class_session_trainers
    SET
      starts_at = NEW.starts_at,
      ends_at = NEW.ends_at,
      session_status = NEW.status,
      occupied_range = tstzrange(
        NEW.starts_at - (COALESCE(trainer_buffer_minutes, 0) * interval '1 minute'),
        NEW.ends_at + (COALESCE(trainer_buffer_minutes, 0) * interval '1 minute'),
        '[)'
      )
    WHERE organization_id = NEW.organization_id
      AND session_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

-- Upgrade GiST exclusion constraints to guard buffer-aware occupied_range
ALTER TABLE public.class_sessions
  DROP CONSTRAINT IF EXISTS ex_class_sessions_facility_no_overlap;

ALTER TABLE public.class_sessions
  ADD CONSTRAINT ex_class_sessions_facility_no_overlap
  EXCLUDE USING gist (
    organization_id WITH =,
    facility_id WITH =,
    occupied_range WITH &&
  )
  WHERE (facility_id IS NOT NULL AND status IN ('scheduled', 'in_progress'));

ALTER TABLE public.class_session_trainers
  DROP CONSTRAINT IF EXISTS ex_class_session_trainers_no_overlap;

ALTER TABLE public.class_session_trainers
  ADD CONSTRAINT ex_class_session_trainers_no_overlap
  EXCLUDE USING gist (
    organization_id WITH =,
    trainer_id WITH =,
    occupied_range WITH &&
  )
  WHERE (session_status IN ('scheduled', 'in_progress'));

-- 7. public.session_status_history --------------------------------------------
ALTER TABLE public.session_status_history
  DROP CONSTRAINT IF EXISTS sess_hist_scope_chk;

ALTER TABLE public.session_status_history
  ADD CONSTRAINT sess_hist_scope_chk CHECK (
    change_scope IS NULL
    OR change_scope IN (
      'this_session_only',
      'this_and_future',
      'all_future_unexecuted',
      'entire_schedule'
    )
  );

COMMIT;
