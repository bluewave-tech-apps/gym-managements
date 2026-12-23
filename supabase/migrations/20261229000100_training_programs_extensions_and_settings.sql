-- =============================================================================
-- Migration 20261229000100: Training Programs Additive Extensions & Settings
-- - Precondition checks against pre-existing live tables (additive-only).
-- - Extends public.training_programs without breaking classes.training_program_id FK.
-- - Creates public.training_program_settings (org default + optional branch override,
--   mirroring public.class_scheduling_settings).
-- - Creates public.training_number_sequences (atomic per-org numbering for
--   assessments and member program assignments; decoupled from finance sequences).
-- =============================================================================

BEGIN;

-- 1. Precondition checks (pre-existing Operations tables) ---------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'organizations',
    'branches',
    'app_users',
    'members',
    'trainers',
    'employees',
    'equipment_categories',
    'training_programs',
    'training_program_categories',
    'training_levels'
  ] LOOP
    IF to_regclass('public.' || v_tbl) IS NULL THEN
      RAISE EXCEPTION 'Precondition failed: required table public.% does not exist.', v_tbl;
    END IF;
  END LOOP;
END $$;

-- 2. Extend public.training_programs additively -------------------------------
ALTER TABLE public.training_programs
  ADD COLUMN IF NOT EXISTS program_kind text NOT NULL DEFAULT 'class_catalog',
  ADD COLUMN IF NOT EXISTS current_published_version_id uuid,
  ADD COLUMN IF NOT EXISTS target_fitness_level text,
  ADD COLUMN IF NOT EXISTS estimated_duration_weeks integer,
  ADD COLUMN IF NOT EXISTS days_per_week integer,
  ADD COLUMN IF NOT EXISTS estimated_session_minutes integer,
  ADD COLUMN IF NOT EXISTS cover_image_path text,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL;

ALTER TABLE public.training_programs
  DROP CONSTRAINT IF EXISTS tp_program_kind_chk,
  DROP CONSTRAINT IF EXISTS tp_target_fitness_level_chk,
  DROP CONSTRAINT IF EXISTS tp_est_duration_weeks_chk,
  DROP CONSTRAINT IF EXISTS tp_days_per_week_chk,
  DROP CONSTRAINT IF EXISTS tp_est_session_minutes_chk;

ALTER TABLE public.training_programs
  ADD CONSTRAINT tp_program_kind_chk
    CHECK (program_kind IN ('class_catalog', 'workout_template', 'hybrid')),
  ADD CONSTRAINT tp_target_fitness_level_chk
    CHECK (target_fitness_level IS NULL OR target_fitness_level IN ('beginner', 'intermediate', 'advanced', 'all_levels')),
  ADD CONSTRAINT tp_est_duration_weeks_chk
    CHECK (estimated_duration_weeks IS NULL OR (estimated_duration_weeks >= 1 AND estimated_duration_weeks <= 104)),
  ADD CONSTRAINT tp_days_per_week_chk
    CHECK (days_per_week IS NULL OR (days_per_week >= 1 AND days_per_week <= 7)),
  ADD CONSTRAINT tp_est_session_minutes_chk
    CHECK (estimated_session_minutes IS NULL OR (estimated_session_minutes >= 5 AND estimated_session_minutes <= 360));

COMMENT ON COLUMN public.training_programs.program_kind IS 'Distinguishes class-catalog parents from versioned personal workout templates or hybrid programs.';
COMMENT ON COLUMN public.training_programs.current_published_version_id IS 'Latest published immutable training_program_versions row for quick lookup; never auto-updates existing member snapshots.';

-- 3. Dedicated Training Program Settings (org default + branch override) ------
CREATE TABLE IF NOT EXISTS public.training_program_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,

  -- Assessment settings (org-locked validity/maker-checker policy)
  assessment_validity_mode text,
  assessment_validity_days integer,
  require_assessment_approval boolean,
  require_assessment_maker_checker boolean,
  allow_reassessment boolean,

  -- Assignment settings
  allow_multiple_active_programs boolean,
  require_primary_trainer boolean,
  allow_supporting_trainers boolean,
  allow_cross_branch_assignments boolean,
  require_active_member_status boolean,
  require_active_subscription boolean,
  allow_assessment_reuse_if_valid boolean,
  block_on_schedule_conflicts boolean,

  -- Customization settings
  enable_snapshot_customization boolean,
  enable_customization_after_first_workout boolean,
  require_change_reason boolean,
  allow_trainer_customization boolean,
  require_head_trainer_approval_for_changes boolean,

  -- Workout settings
  allow_member_workout_logging boolean,
  allow_trainer_workout_logging boolean,
  enable_trainer_review boolean,
  allow_workout_correction_with_audit boolean,
  review_reminder_hours integer,

  -- Pause & extension settings
  enable_manual_pause boolean,
  enable_manual_resume boolean,
  enable_extension boolean,
  max_extension_days integer,
  require_pause_reason boolean,
  require_extension_reason boolean,

  -- Notification toggles (event code -> boolean; NULL inherits org/default true)
  notification_preferences jsonb NOT NULL DEFAULT '{}'::jsonb,

  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tps_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT tps_validity_mode_chk
    CHECK (assessment_validity_mode IS NULL OR assessment_validity_mode IN ('no_expiry', 'days_from_approval')),
  CONSTRAINT tps_validity_days_chk
    CHECK (assessment_validity_days IS NULL OR (assessment_validity_days >= 1 AND assessment_validity_days <= 1825)),
  CONSTRAINT tps_review_reminder_chk
    CHECK (review_reminder_hours IS NULL OR (review_reminder_hours >= 1 AND review_reminder_hours <= 720)),
  CONSTRAINT tps_max_extension_chk
    CHECK (max_extension_days IS NULL OR (max_extension_days >= 1 AND max_extension_days <= 365)),
  -- Org-locked rules cannot be overridden at branch level
  CONSTRAINT tps_org_locked_chk
    CHECK (
      branch_id IS NULL
      OR (
        assessment_validity_mode IS NULL
        AND assessment_validity_days IS NULL
        AND require_assessment_maker_checker IS NULL
        AND allow_cross_branch_assignments IS NULL
      )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tps_org_default
  ON public.training_program_settings (organization_id)
  WHERE branch_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tps_org_branch
  ON public.training_program_settings (organization_id, branch_id)
  WHERE branch_id IS NOT NULL;

COMMENT ON TABLE public.training_program_settings IS 'Training Programs module configuration. branch_id IS NULL is the organization default; non-null rows hold nullable branch overrides.';
COMMENT ON COLUMN public.training_program_settings.assessment_validity_days IS 'NULL means approved assessments do not automatically expire. Applies from approved_at.';

-- 4. Atomic sequence table for assessments & member program assignments -------
CREATE TABLE IF NOT EXISTS public.training_number_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  sequence_type text NOT NULL,
  period_key text NOT NULL,
  last_value bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT tns_type_chk CHECK (sequence_type IN ('assessment', 'assignment')),
  CONSTRAINT tns_period_chk CHECK (char_length(btrim(period_key)) BETWEEN 4 AND 12),
  CONSTRAINT tns_last_value_chk CHECK (last_value >= 0),
  CONSTRAINT tns_unique_scope UNIQUE (organization_id, sequence_type, period_key)
);

COMMENT ON TABLE public.training_number_sequences IS 'Atomic per-organization sequence counters for human-readable assessment and program assignment codes.';

COMMIT;
