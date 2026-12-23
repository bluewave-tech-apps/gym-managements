-- =============================================================================
-- Migration 20261229000400: Member Training Assessments Schema
-- - Mandatory approved & non-expired assessment before program assignment.
-- - ZERO duplication of public.member_medical_profiles (linked read-only in app
--   layer gated by members.view_medical).
-- - Reassessment creates a new record; historical approved records stay intact.
-- =============================================================================

BEGIN;

-- 1. Member Training Assessments ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_training_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  assessment_number text NOT NULL,
  assessment_date date NOT NULL DEFAULT CURRENT_DATE,
  fitness_level text NOT NULL,
  training_experience text,
  preferred_training_days integer[] NOT NULL DEFAULT '{}'::integer[],
  preferred_session_duration_minutes integer,
  trainer_notes text,
  recommendations text,
  status text NOT NULL DEFAULT 'draft',
  submitted_at timestamptz,
  submitted_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  expires_at timestamptz,
  rejected_at timestamptz,
  rejected_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  rejection_reason text,
  superseded_by_assessment_id uuid,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mtasm_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mtasm_org_number_key UNIQUE (organization_id, assessment_number),
  CONSTRAINT mtasm_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtasm_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT mtasm_superseded_fk
    FOREIGN KEY (organization_id, superseded_by_assessment_id)
    REFERENCES public.member_training_assessments(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT mtasm_fitness_chk CHECK (fitness_level IN ('beginner', 'intermediate', 'advanced', 'all_levels')),
  CONSTRAINT mtasm_pref_days_chk CHECK (preferred_training_days <@ ARRAY[1,2,3,4,5,6,7]::integer[]),
  CONSTRAINT mtasm_pref_dur_chk CHECK (preferred_session_duration_minutes IS NULL OR (preferred_session_duration_minutes >= 10 AND preferred_session_duration_minutes <= 300)),
  CONSTRAINT mtasm_status_chk CHECK (status IN ('draft', 'submitted', 'approved', 'rejected')),
  CONSTRAINT mtasm_approved_ts_chk CHECK (status <> 'approved' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL)),
  CONSTRAINT mtasm_rejected_ts_chk CHECK (status <> 'rejected' OR (rejected_at IS NOT NULL AND rejected_by IS NOT NULL)),
  CONSTRAINT mtasm_expiry_chk CHECK (expires_at IS NULL OR approved_at IS NULL OR expires_at >= approved_at)
);

CREATE INDEX IF NOT EXISTS idx_mta_org_member_status
  ON public.member_training_assessments (organization_id, member_id, status, assessment_date DESC);
CREATE INDEX IF NOT EXISTS idx_mta_org_branch_status
  ON public.member_training_assessments (organization_id, branch_id, status);
CREATE INDEX IF NOT EXISTS idx_mta_expires
  ON public.member_training_assessments (organization_id, expires_at)
  WHERE status = 'approved' AND expires_at IS NOT NULL;

COMMENT ON TABLE public.member_training_assessments IS 'Member fitness assessments required before assigning training programs. Medical data stays strictly in public.member_medical_profiles.';
COMMENT ON COLUMN public.member_training_assessments.expires_at IS 'Calculated at approval time from approved_at + training_program_settings.assessment_validity_days. NULL means no automatic expiry.';

-- 2. Assessment Goals (primary + secondary) -----------------------------------
CREATE TABLE IF NOT EXISTS public.member_assessment_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  assessment_id uuid NOT NULL,
  goal_id uuid NOT NULL REFERENCES public.training_goals(id) ON DELETE RESTRICT,
  priority text NOT NULL DEFAULT 'primary',
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mag_assessment_fk
    FOREIGN KEY (organization_id, assessment_id)
    REFERENCES public.member_training_assessments(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mag_priority_chk CHECK (priority IN ('primary', 'secondary')),
  CONSTRAINT mag_unique_pair UNIQUE (assessment_id, goal_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mag_one_primary
  ON public.member_assessment_goals (assessment_id)
  WHERE priority = 'primary';

-- 3. Assessment Measurements & Fitness Metrics --------------------------------
CREATE TABLE IF NOT EXISTS public.member_assessment_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  assessment_id uuid NOT NULL,
  metric_category text NOT NULL,
  metric_code text NOT NULL,
  label text NOT NULL,
  numeric_value numeric(12, 3),
  text_value text,
  unit text,
  notes text,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mam_assessment_fk
    FOREIGN KEY (organization_id, assessment_id)
    REFERENCES public.member_training_assessments(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mam_cat_chk CHECK (metric_category IN ('physical', 'body_composition', 'cardio', 'strength', 'mobility', 'other')),
  CONSTRAINT mam_code_chk CHECK (char_length(btrim(metric_code)) BETWEEN 1 AND 64),
  CONSTRAINT mam_label_chk CHECK (char_length(btrim(label)) BETWEEN 1 AND 120),
  CONSTRAINT mam_val_chk CHECK (numeric_value IS NOT NULL OR text_value IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_mam_assessment
  ON public.member_assessment_metrics (assessment_id, metric_category, sort_order);

COMMIT;
