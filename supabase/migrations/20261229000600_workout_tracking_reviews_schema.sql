-- =============================================================================
-- Migration 20261229000600: Workout Tracking & Trainer Review Schema
-- - Supports on-demand materialization of member_workout_sessions (partial unique
--   prevents duplicate stubs for the same snapshot session + scheduled_date).
-- - Workout logging & completion are completely independent of trainer review.
-- - Flexible exercise/set logging handles strength, cardio, mobility, etc.
-- =============================================================================

BEGIN;

-- 1. Member Workout Sessions --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_workout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  member_program_id uuid NOT NULL,
  member_program_session_id uuid,
  session_name_snapshot text NOT NULL,
  scheduled_date date NOT NULL,
  started_at timestamptz,
  completed_at timestamptz,
  status text NOT NULL DEFAULT 'scheduled',
  logging_source text NOT NULL DEFAULT 'member',
  review_status text NOT NULL DEFAULT 'pending',
  member_notes text,
  trainer_notes text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mws_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mws_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mws_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mws_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mws_prog_session_fk
    FOREIGN KEY (organization_id, member_program_session_id)
    REFERENCES public.member_program_sessions(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT mws_status_chk CHECK (status IN ('scheduled', 'in_progress', 'completed', 'skipped', 'cancelled')),
  CONSTRAINT mws_source_chk CHECK (logging_source IN ('member', 'trainer', 'staff')),
  CONSTRAINT mws_review_chk CHECK (review_status IN ('not_required', 'pending', 'reviewed', 'needs_attention')),
  CONSTRAINT mws_times_chk CHECK (completed_at IS NULL OR started_at IS NULL OR completed_at >= started_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mws_prog_session_date
  ON public.member_workout_sessions (member_program_id, member_program_session_id, scheduled_date)
  WHERE member_program_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mws_org_member_date
  ON public.member_workout_sessions (organization_id, member_id, scheduled_date DESC);
CREATE INDEX IF NOT EXISTS idx_mws_org_program_status
  ON public.member_workout_sessions (organization_id, member_program_id, status);
CREATE INDEX IF NOT EXISTS idx_mws_org_review_pending
  ON public.member_workout_sessions (organization_id, review_status, completed_at DESC)
  WHERE status = 'completed' AND review_status IN ('pending', 'needs_attention');

COMMENT ON TABLE public.member_workout_sessions IS 'Materialized workout session executions. Completing a workout never requires trainer approval.';

-- 2. Member Exercise Logs -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_exercise_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  workout_session_id uuid NOT NULL,
  member_program_exercise_id uuid,
  exercise_id uuid REFERENCES public.exercises(id) ON DELETE SET NULL,
  exercise_name_snapshot text NOT NULL,
  measurement_type text NOT NULL DEFAULT 'reps_weight',
  sequence_order integer NOT NULL,
  planned_snapshot jsonb,
  actual_sets integer,
  actual_reps integer,
  actual_weight numeric(10, 2),
  weight_unit text NOT NULL DEFAULT 'kg',
  actual_duration_seconds integer,
  actual_distance_meters numeric(10, 2),
  actual_rounds integer,
  actual_rpe numeric(3, 1),
  completion_status text NOT NULL DEFAULT 'pending',
  notes text,
  is_corrected boolean NOT NULL DEFAULT false,
  corrected_at timestamptz,
  corrected_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  correction_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mel_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mel_workout_seq_key UNIQUE (workout_session_id, sequence_order),
  CONSTRAINT mel_workout_fk
    FOREIGN KEY (organization_id, workout_session_id)
    REFERENCES public.member_workout_sessions(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mel_prog_ex_fk
    FOREIGN KEY (organization_id, member_program_exercise_id)
    REFERENCES public.member_program_exercises(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT mel_measure_chk CHECK (measurement_type IN ('reps_weight', 'reps_only', 'duration', 'distance_duration', 'rounds_duration', 'rpe_duration', 'custom')),
  CONSTRAINT mel_seq_chk CHECK (sequence_order >= 1),
  CONSTRAINT mel_sets_chk CHECK (actual_sets IS NULL OR actual_sets >= 0),
  CONSTRAINT mel_reps_chk CHECK (actual_reps IS NULL OR actual_reps >= 0),
  CONSTRAINT mel_weight_chk CHECK (actual_weight IS NULL OR actual_weight >= 0),
  CONSTRAINT mel_weight_unit_chk CHECK (weight_unit IN ('kg', 'lb')),
  CONSTRAINT mel_dur_chk CHECK (actual_duration_seconds IS NULL OR actual_duration_seconds >= 0),
  CONSTRAINT mel_dist_chk CHECK (actual_distance_meters IS NULL OR actual_distance_meters >= 0),
  CONSTRAINT mel_rounds_chk CHECK (actual_rounds IS NULL OR actual_rounds >= 0),
  CONSTRAINT mel_rpe_chk CHECK (actual_rpe IS NULL OR (actual_rpe >= 1 AND actual_rpe <= 10)),
  CONSTRAINT mel_comp_chk CHECK (completion_status IN ('pending', 'completed', 'partial', 'skipped'))
);

CREATE INDEX IF NOT EXISTS idx_mel_exercise_id
  ON public.member_exercise_logs (organization_id, exercise_id, created_at DESC)
  WHERE exercise_id IS NOT NULL;

-- 3. Member Exercise Set Logs -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_exercise_set_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  exercise_log_id uuid NOT NULL,
  set_number integer NOT NULL,
  actual_reps integer,
  actual_weight numeric(10, 2),
  weight_unit text NOT NULL DEFAULT 'kg',
  actual_duration_seconds integer,
  actual_distance_meters numeric(10, 2),
  actual_rpe numeric(3, 1),
  rest_seconds integer,
  is_warmup boolean NOT NULL DEFAULT false,
  completion_status text NOT NULL DEFAULT 'completed',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mesl_log_set_key UNIQUE (exercise_log_id, set_number),
  CONSTRAINT mesl_log_fk
    FOREIGN KEY (organization_id, exercise_log_id)
    REFERENCES public.member_exercise_logs(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mesl_set_num_chk CHECK (set_number >= 1),
  CONSTRAINT mesl_reps_chk CHECK (actual_reps IS NULL OR actual_reps >= 0),
  CONSTRAINT mesl_weight_chk CHECK (actual_weight IS NULL OR actual_weight >= 0),
  CONSTRAINT mesl_weight_unit_chk CHECK (weight_unit IN ('kg', 'lb')),
  CONSTRAINT mesl_dur_chk CHECK (actual_duration_seconds IS NULL OR actual_duration_seconds >= 0),
  CONSTRAINT mesl_dist_chk CHECK (actual_distance_meters IS NULL OR actual_distance_meters >= 0),
  CONSTRAINT mesl_rest_chk CHECK (rest_seconds IS NULL OR rest_seconds >= 0),
  CONSTRAINT mesl_rpe_chk CHECK (actual_rpe IS NULL OR (actual_rpe >= 1 AND actual_rpe <= 10)),
  CONSTRAINT mesl_comp_chk CHECK (completion_status IN ('pending', 'completed', 'partial', 'skipped'))
);

-- 4. Trainer Program Reviews (independent from workout completion) ------------
CREATE TABLE IF NOT EXISTS public.trainer_program_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  member_program_id uuid NOT NULL,
  workout_session_id uuid NOT NULL,
  reviewer_trainer_id uuid NOT NULL,
  reviewer_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  review_status text NOT NULL,
  comments text,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tpr_program_fk
    FOREIGN KEY (organization_id, member_program_id)
    REFERENCES public.member_training_programs(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpr_workout_fk
    FOREIGN KEY (organization_id, workout_session_id)
    REFERENCES public.member_workout_sessions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpr_trainer_fk
    FOREIGN KEY (organization_id, reviewer_trainer_id)
    REFERENCES public.trainers(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT tpr_status_chk CHECK (review_status IN ('pending', 'reviewed', 'needs_attention'))
);

CREATE INDEX IF NOT EXISTS idx_tpr_workout ON public.trainer_program_reviews (workout_session_id, reviewed_at DESC);
CREATE INDEX IF NOT EXISTS idx_tpr_trainer ON public.trainer_program_reviews (organization_id, reviewer_trainer_id, reviewed_at DESC);

COMMENT ON TABLE public.trainer_program_reviews IS 'Append-oriented trainer review log for member workouts. Independent from workout completion.';

COMMIT;
