-- =============================================================================
-- Migration 20261229000500: Member Training Program Snapshots & Trainers
-- - Independent deep-copied snapshots from published training_program_versions.
-- - Future template/exercise edits or archival never alter existing snapshots.
-- - Partial unique indexes guarantee:
--   * Exactly at most ONE active primary trainer per member program.
--   * No duplicate active trainer rows (primary trainer cannot also be supporting).
-- =============================================================================

BEGIN;

-- 1. Member Training Program (snapshot header) --------------------------------
CREATE TABLE IF NOT EXISTS public.member_training_programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  assessment_id uuid NOT NULL,
  source_program_id uuid NOT NULL,
  source_version_id uuid NOT NULL,
  source_version_number integer NOT NULL,
  assignment_number text NOT NULL,
  program_code text NOT NULL,
  program_name text NOT NULL,
  description text,
  goals_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
  duration_weeks integer NOT NULL,
  days_per_week integer,
  estimated_session_minutes integer,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  start_date date NOT NULL,
  planned_end_date date NOT NULL,
  actual_end_date date,
  status text NOT NULL DEFAULT 'scheduled',
  is_customized boolean NOT NULL DEFAULT false,
  idempotency_key text,
  notes text,
  cancelled_reason text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mtp_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mtp_org_number_key UNIQUE (organization_id, assignment_number),
  CONSTRAINT mtp_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtp_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtp_assessment_fk
    FOREIGN KEY (organization_id, assessment_id)
    REFERENCES public.member_training_assessments(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtp_source_program_fk
    FOREIGN KEY (organization_id, source_program_id)
    REFERENCES public.training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtp_source_version_fk
    FOREIGN KEY (organization_id, source_version_id)
    REFERENCES public.training_program_versions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtp_status_chk CHECK (status IN ('scheduled', 'active', 'paused', 'completed', 'cancelled')),
  CONSTRAINT mtp_duration_chk CHECK (duration_weeks >= 1 AND duration_weeks <= 104),
  CONSTRAINT mtp_days_chk CHECK (days_per_week IS NULL OR (days_per_week >= 1 AND days_per_week <= 7)),
  CONSTRAINT mtp_dates_chk CHECK (planned_end_date >= start_date),
  CONSTRAINT mtp_actual_end_chk CHECK (actual_end_date IS NULL OR actual_end_date >= start_date)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mtp_idempotency
  ON public.member_training_programs (organization_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mtp_org_member_status
  ON public.member_training_programs (organization_id, member_id, status);
CREATE INDEX IF NOT EXISTS idx_mtp_org_branch_status
  ON public.member_training_programs (organization_id, branch_id, status);
CREATE INDEX IF NOT EXISTS idx_mtp_org_dates
  ON public.member_training_programs (organization_id, start_date, planned_end_date);
CREATE INDEX IF NOT EXISTS idx_mtp_source_version
  ON public.member_training_programs (source_version_id);

COMMENT ON TABLE public.member_training_programs IS 'Independent assigned member program snapshot cloned from a published training_program_versions record.';
COMMENT ON COLUMN public.member_training_programs.planned_end_date IS 'Inclusive end date calculated as start_date + (duration_weeks * 7) - 1 days. Pause never auto-extends this column.';

-- 2. Member Program Trainers (1 active primary + 0..N supporting, auditable) --
CREATE TABLE IF NOT EXISTS public.member_program_trainers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  trainer_id uuid NOT NULL,
  trainer_role text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  removed_at timestamptz,
  removed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  removal_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpt_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpt_trainer_fk
    FOREIGN KEY (organization_id, trainer_id)
    REFERENCES public.trainers(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpt_role_chk CHECK (trainer_role IN ('primary', 'supporting')),
  CONSTRAINT mpt_active_removed_chk CHECK ((is_active = true AND removed_at IS NULL) OR (is_active = false AND removed_at IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mpt_one_active_primary
  ON public.member_program_trainers (member_program_id)
  WHERE trainer_role = 'primary' AND is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mpt_one_active_trainer_per_program
  ON public.member_program_trainers (member_program_id, trainer_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_mpt_trainer_active
  ON public.member_program_trainers (organization_id, trainer_id, is_active);

COMMENT ON TABLE public.member_program_trainers IS 'Normalized trainer assignments with historical preservation. Partial unique indexes enforce one active primary trainer and prohibit duplicate active assignments.';

-- 3. Snapshot Phases ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_program_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  source_phase_id uuid,
  phase_number integer NOT NULL,
  name text NOT NULL,
  description text,
  focus text,
  duration_weeks integer,
  sort_order integer NOT NULL DEFAULT 0,
  is_customized boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpph_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpph_prog_num_key UNIQUE (member_program_id, phase_number),
  CONSTRAINT mpph_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpph_num_chk CHECK (phase_number >= 1)
);

-- 4. Snapshot Weeks -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_program_weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  member_program_phase_id uuid,
  source_week_id uuid,
  week_number integer NOT NULL,
  title text,
  notes text,
  is_deload boolean NOT NULL DEFAULT false,
  is_customized boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpw_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpw_prog_week_key UNIQUE (member_program_id, week_number),
  CONSTRAINT mpw_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpw_phase_fk
    FOREIGN KEY (organization_id, member_program_phase_id)
    REFERENCES public.member_program_phases(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT mpw_num_chk CHECK (week_number >= 1 AND week_number <= 156)
);

-- 5. Snapshot Sessions --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_program_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  member_program_week_id uuid NOT NULL,
  source_session_id uuid,
  day_number integer NOT NULL,
  position_in_week integer NOT NULL,
  name text NOT NULL,
  session_type text NOT NULL DEFAULT 'workout',
  focus text,
  estimated_duration_minutes integer,
  is_rest_day boolean NOT NULL DEFAULT false,
  instructions text,
  is_customized boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mps_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mps_week_pos_key UNIQUE (member_program_week_id, position_in_week),
  CONSTRAINT mps_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mps_week_fk
    FOREIGN KEY (organization_id, member_program_week_id)
    REFERENCES public.member_program_weeks(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mps_day_chk CHECK (day_number BETWEEN 1 AND 7),
  CONSTRAINT mps_pos_chk CHECK (position_in_week >= 1),
  CONSTRAINT mps_type_chk CHECK (session_type IN ('workout', 'strength', 'cardio', 'mobility', 'flexibility', 'recovery', 'assessment', 'rest', 'other'))
);

CREATE INDEX IF NOT EXISTS idx_mps_program ON public.member_program_sessions (member_program_id);

-- 6. Snapshot Exercises (independent copy + original_prescription JSONB) ------
CREATE TABLE IF NOT EXISTS public.member_program_exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  member_program_session_id uuid NOT NULL,
  source_session_exercise_id uuid,
  exercise_id uuid REFERENCES public.exercises(id) ON DELETE SET NULL,
  sequence_order integer NOT NULL,
  exercise_name_snapshot text NOT NULL,
  exercise_description_snapshot text,
  exercise_instructions_snapshot text,
  safety_instructions_snapshot text,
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
  original_prescription jsonb,
  is_customized boolean NOT NULL DEFAULT false,
  customization_source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mpex_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpex_session_seq_key UNIQUE (member_program_session_id, sequence_order),
  CONSTRAINT mpe_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mpe_session_fk
    FOREIGN KEY (organization_id, member_program_session_id)
    REFERENCES public.member_program_sessions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpe_seq_chk CHECK (sequence_order >= 1),
  CONSTRAINT mpe_measure_chk CHECK (measurement_type IN ('reps_weight', 'reps_only', 'duration', 'distance_duration', 'rounds_duration', 'rpe_duration', 'custom')),
  CONSTRAINT mpe_sets_chk CHECK (sets IS NULL OR sets >= 1),
  CONSTRAINT mpe_min_reps_chk CHECK (min_reps IS NULL OR min_reps >= 1),
  CONSTRAINT mpe_max_reps_chk CHECK (max_reps IS NULL OR max_reps >= 1),
  CONSTRAINT mpe_reps_range_chk CHECK (min_reps IS NULL OR max_reps IS NULL OR min_reps <= max_reps),
  CONSTRAINT mpe_weight_chk CHECK (target_weight IS NULL OR target_weight >= 0),
  CONSTRAINT mpe_weight_unit_chk CHECK (weight_unit IN ('kg', 'lb')),
  CONSTRAINT mpe_dur_chk CHECK (target_duration_seconds IS NULL OR target_duration_seconds >= 1),
  CONSTRAINT mpe_dist_chk CHECK (target_distance_meters IS NULL OR target_distance_meters > 0),
  CONSTRAINT mpe_rounds_chk CHECK (target_rounds IS NULL OR target_rounds >= 1),
  CONSTRAINT mpe_rest_chk CHECK (rest_seconds IS NULL OR rest_seconds >= 0),
  CONSTRAINT mpe_rpe_chk CHECK (target_rpe IS NULL OR (target_rpe >= 1 AND target_rpe <= 10))
);

CREATE INDEX IF NOT EXISTS idx_mpe_program ON public.member_program_exercises (member_program_id);
CREATE INDEX IF NOT EXISTS idx_mpe_exercise ON public.member_program_exercises (exercise_id) WHERE exercise_id IS NOT NULL;

COMMIT;
