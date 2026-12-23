-- =============================================================================
-- Migration 20261229000300: Training Program Templates & Versioning Schema
-- - Extends public.training_programs with immutable versioned templates:
--   training_goals -> training_program_versions -> goals / phases / weeks ->
--   sessions -> session_exercises.
-- - Published versions are protected by immutability triggers (migration 000800).
-- =============================================================================

BEGIN;

-- 1. Training Goals (global + org) --------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  name_ar text,
  description text,
  sort_order integer NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tg_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT tg_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT tg_system_org_chk CHECK (NOT is_system OR organization_id IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_global_code
  ON public.training_goals (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tg_org_code
  ON public.training_goals (organization_id, code)
  WHERE organization_id IS NOT NULL;

COMMENT ON TABLE public.training_goals IS 'Global and organization-specific training goals used in program templates and member assessments.';

-- 2. Training Program Versions (immutable once published) ---------------------
CREATE TABLE IF NOT EXISTS public.training_program_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  program_id uuid NOT NULL,
  version_number integer NOT NULL,
  title text NOT NULL,
  description text,
  target_fitness_level text,
  duration_weeks integer NOT NULL,
  days_per_week integer,
  estimated_session_minutes integer,
  source_version_id uuid,
  status text NOT NULL DEFAULT 'draft',
  change_notes text,
  published_at timestamptz,
  published_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  archived_at timestamptz,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpv_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT tpv_program_version_key UNIQUE (program_id, version_number),
  CONSTRAINT tpv_program_fk
    FOREIGN KEY (organization_id, program_id)
    REFERENCES public.training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpv_source_version_fk
    FOREIGN KEY (organization_id, source_version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT tpv_version_num_chk CHECK (version_number >= 1),
  CONSTRAINT tpv_title_chk CHECK (char_length(btrim(title)) BETWEEN 2 AND 140),
  CONSTRAINT tpv_fitness_chk CHECK (target_fitness_level IS NULL OR target_fitness_level IN ('beginner', 'intermediate', 'advanced', 'all_levels')),
  CONSTRAINT tpv_duration_chk CHECK (duration_weeks >= 1 AND duration_weeks <= 104),
  CONSTRAINT tpv_days_chk CHECK (days_per_week IS NULL OR (days_per_week >= 1 AND days_per_week <= 7)),
  CONSTRAINT tpv_est_min_chk CHECK (estimated_session_minutes IS NULL OR (estimated_session_minutes >= 5 AND estimated_session_minutes <= 360)),
  CONSTRAINT tpv_status_chk CHECK (status IN ('draft', 'published', 'archived')),
  CONSTRAINT tpv_published_ts_chk CHECK ((status = 'draft' AND published_at IS NULL) OR (status IN ('published', 'archived') AND published_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_tpv_org_program_status
  ON public.training_program_versions (organization_id, program_id, status);

-- Attach FK from training_programs.current_published_version_id now that table exists
ALTER TABLE public.training_programs
  DROP CONSTRAINT IF EXISTS tp_current_published_version_fk;
ALTER TABLE public.training_programs
  ADD CONSTRAINT tp_current_published_version_fk
  FOREIGN KEY (organization_id, current_published_version_id)
  REFERENCES public.training_program_versions(organization_id, id)
  ON DELETE SET NULL;

COMMENT ON TABLE public.training_program_versions IS 'Immutable versioned snapshots of training program templates. Editing a published program requires creating a new draft version.';

-- 3. Program Version Goals ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_program_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  version_id uuid NOT NULL,
  goal_id uuid NOT NULL REFERENCES public.training_goals(id) ON DELETE RESTRICT,
  is_primary boolean NOT NULL DEFAULT false,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpg_version_fk
    FOREIGN KEY (organization_id, version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tpg_unique_pair UNIQUE (version_id, goal_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tpg_one_primary
  ON public.training_program_goals (version_id)
  WHERE is_primary = true;

-- 4. Program Phases -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_program_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  version_id uuid NOT NULL,
  phase_number integer NOT NULL,
  name text NOT NULL,
  description text,
  focus text,
  duration_weeks integer,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT tpp_version_num_key UNIQUE (version_id, phase_number),
  CONSTRAINT tpp_version_fk
    FOREIGN KEY (organization_id, version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tpp_num_chk CHECK (phase_number >= 1),
  CONSTRAINT tpp_name_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  CONSTRAINT tpp_duration_chk CHECK (duration_weeks IS NULL OR duration_weeks >= 1)
);

-- 5. Program Weeks ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_program_weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  version_id uuid NOT NULL,
  phase_id uuid,
  week_number integer NOT NULL,
  title text,
  notes text,
  is_deload boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpw_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT tpw_version_week_key UNIQUE (version_id, week_number),
  CONSTRAINT tpw_version_fk
    FOREIGN KEY (organization_id, version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tpw_phase_fk
    FOREIGN KEY (organization_id, phase_id)
    REFERENCES public.training_program_phases(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT tpw_num_chk CHECK (week_number >= 1 AND week_number <= 104)
);

CREATE INDEX IF NOT EXISTS idx_tpw_phase ON public.training_program_weeks (phase_id) WHERE phase_id IS NOT NULL;

-- 6. Program Sessions ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.training_program_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  version_id uuid NOT NULL,
  week_id uuid NOT NULL,
  day_number integer NOT NULL,
  position_in_week integer NOT NULL,
  name text NOT NULL,
  session_type text NOT NULL DEFAULT 'workout',
  focus text,
  estimated_duration_minutes integer,
  is_rest_day boolean NOT NULL DEFAULT false,
  instructions text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpsess_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT tpsess_week_pos_key UNIQUE (week_id, position_in_week),
  CONSTRAINT tpsess_version_fk
    FOREIGN KEY (organization_id, version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tpsess_week_fk
    FOREIGN KEY (organization_id, week_id)
    REFERENCES public.training_program_weeks(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tpsess_day_chk CHECK (day_number BETWEEN 1 AND 7),
  CONSTRAINT tpsess_pos_chk CHECK (position_in_week >= 1),
  CONSTRAINT tpsess_name_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 140),
  CONSTRAINT tpsess_type_chk CHECK (session_type IN ('workout', 'strength', 'cardio', 'mobility', 'flexibility', 'recovery', 'assessment', 'rest', 'other')),
  CONSTRAINT tpsess_dur_chk CHECK (estimated_duration_minutes IS NULL OR (estimated_duration_minutes >= 1 AND estimated_duration_minutes <= 360))
);

CREATE INDEX IF NOT EXISTS idx_tpsess_version ON public.training_program_sessions (version_id);

-- 7. Program Session Exercises (flexible prescriptions) -----------------------
CREATE TABLE IF NOT EXISTS public.training_session_exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  version_id uuid NOT NULL,
  session_id uuid NOT NULL,
  exercise_id uuid NOT NULL REFERENCES public.exercises(id) ON DELETE RESTRICT,
  sequence_order integer NOT NULL,
  exercise_name_snapshot text NOT NULL,
  measurement_type text NOT NULL DEFAULT 'reps_weight',
  sets integer,
  min_reps integer,
  max_reps integer,
  target_weight numeric(10, 2),
  weight_unit text NOT NULL DEFAULT 'kg',
  target_duration_seconds integer,
  target_distance_meters numeric(10, 2),
  target_rounds integer,
  rest_seconds integer,
  tempo text,
  target_rpe numeric(3, 1),
  instructions text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tse_session_seq_key UNIQUE (session_id, sequence_order),
  CONSTRAINT tse_version_fk
    FOREIGN KEY (organization_id, version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tse_session_fk
    FOREIGN KEY (organization_id, session_id)
    REFERENCES public.training_program_sessions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tse_seq_chk CHECK (sequence_order >= 1),
  CONSTRAINT tse_measure_chk CHECK (measurement_type IN ('reps_weight', 'reps_only', 'duration', 'distance_duration', 'rounds_duration', 'rpe_duration', 'custom')),
  CONSTRAINT tse_sets_chk CHECK (sets IS NULL OR sets >= 1),
  CONSTRAINT tse_min_reps_chk CHECK (min_reps IS NULL OR min_reps >= 1),
  CONSTRAINT tse_max_reps_chk CHECK (max_reps IS NULL OR max_reps >= 1),
  CONSTRAINT tse_reps_range_chk CHECK (min_reps IS NULL OR max_reps IS NULL OR min_reps <= max_reps),
  CONSTRAINT tse_weight_chk CHECK (target_weight IS NULL OR target_weight >= 0),
  CONSTRAINT tse_weight_unit_chk CHECK (weight_unit IN ('kg', 'lb')),
  CONSTRAINT tse_dur_chk CHECK (target_duration_seconds IS NULL OR target_duration_seconds >= 1),
  CONSTRAINT tse_dist_chk CHECK (target_distance_meters IS NULL OR target_distance_meters > 0),
  CONSTRAINT tse_rounds_chk CHECK (target_rounds IS NULL OR target_rounds >= 1),
  CONSTRAINT tse_rest_chk CHECK (rest_seconds IS NULL OR rest_seconds >= 0),
  CONSTRAINT tse_rpe_chk CHECK (target_rpe IS NULL OR (target_rpe >= 1 AND target_rpe <= 10))
);

CREATE INDEX IF NOT EXISTS idx_tse_version ON public.training_session_exercises (version_id);
CREATE INDEX IF NOT EXISTS idx_tse_exercise ON public.training_session_exercises (exercise_id);

COMMIT;
