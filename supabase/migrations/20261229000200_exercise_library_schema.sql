-- =============================================================================
-- Migration 20261229000200: Exercise Library Schema (Global + Gym Custom)
-- - Global catalog rows have organization_id IS NULL (managed only by platform admins).
-- - Gym custom rows have organization_id NOT NULL (strictly tenant-isolated).
-- - Partial unique indexes enforce PostgreSQL NULL uniqueness cleanly.
-- - Dedicated exercise_equipment catalog (optionally linked to equipment_categories)
--   keeps abstract exercise equipment decoupled from branch facility_equipment assets.
-- =============================================================================

BEGIN;

-- 1. Exercise Categories (global + org) ---------------------------------------
CREATE TABLE IF NOT EXISTS public.exercise_categories (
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

  CONSTRAINT exc_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT exc_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT exc_system_org_chk CHECK (NOT is_system OR organization_id IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_exc_global_code
  ON public.exercise_categories (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_exc_org_code
  ON public.exercise_categories (organization_id, code)
  WHERE organization_id IS NOT NULL;

COMMENT ON TABLE public.exercise_categories IS 'Global (organization_id IS NULL) and organization-specific exercise categories.';

-- 2. Muscle Groups (global + org) ---------------------------------------------
CREATE TABLE IF NOT EXISTS public.muscle_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  name_ar text,
  body_region text NOT NULL DEFAULT 'full_body',
  sort_order integer NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT mg_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT mg_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT mg_region_chk CHECK (body_region IN ('upper_body', 'lower_body', 'core', 'full_body', 'cardio')),
  CONSTRAINT mg_system_org_chk CHECK (NOT is_system OR organization_id IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_mg_global_code
  ON public.muscle_groups (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_mg_org_code
  ON public.muscle_groups (organization_id, code)
  WHERE organization_id IS NOT NULL;

COMMENT ON TABLE public.muscle_groups IS 'Global and organization-specific muscle groups targeted by exercises.';

-- 3. Exercise Equipment (global + org, optional link to equipment_categories) -
CREATE TABLE IF NOT EXISTS public.exercise_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  equipment_category_id uuid REFERENCES public.equipment_categories(id) ON DELETE SET NULL,
  code text NOT NULL,
  name text NOT NULL,
  name_ar text,
  description text,
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT exeq_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  CONSTRAINT exeq_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  CONSTRAINT exeq_system_org_chk CHECK (NOT is_system OR organization_id IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_exeq_global_code
  ON public.exercise_equipment (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_exeq_org_code
  ON public.exercise_equipment (organization_id, code)
  WHERE organization_id IS NOT NULL;

COMMENT ON TABLE public.exercise_equipment IS 'Abstract exercise equipment catalog (e.g. Barbell, Dumbbell). Separate from branch physical facility_equipment assets.';

-- 4. Exercises (global + org custom, clone lineage, archive-only) -------------
CREATE TABLE IF NOT EXISTS public.exercises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  source_global_exercise_id uuid REFERENCES public.exercises(id) ON DELETE SET NULL,
  category_id uuid NOT NULL REFERENCES public.exercise_categories(id) ON DELETE RESTRICT,
  equipment_id uuid REFERENCES public.exercise_equipment(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  name_ar text,
  description text,
  instructions text,
  safety_instructions text,
  exercise_type text NOT NULL DEFAULT 'strength',
  difficulty_level text NOT NULL DEFAULT 'all_levels',
  default_measurement_type text NOT NULL DEFAULT 'reps_weight',
  image_path text,
  video_path text,
  video_url text,
  status text NOT NULL DEFAULT 'active',
  archived_at timestamptz,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT ex_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_-]{1,63}$'),
  CONSTRAINT ex_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 140),
  CONSTRAINT ex_type_chk CHECK (exercise_type IN ('strength', 'cardio', 'flexibility', 'mobility', 'bodyweight', 'plyometric', 'balance', 'other')),
  CONSTRAINT ex_diff_chk CHECK (difficulty_level IN ('beginner', 'intermediate', 'advanced', 'all_levels')),
  CONSTRAINT ex_measure_chk CHECK (default_measurement_type IN ('reps_weight', 'reps_only', 'duration', 'distance_duration', 'rounds_duration', 'rpe_duration', 'custom')),
  CONSTRAINT ex_status_chk CHECK (status IN ('active', 'archived')),
  CONSTRAINT ex_video_url_chk CHECK (video_url IS NULL OR video_url ~* '^https://'),
  CONSTRAINT ex_clone_org_chk CHECK (source_global_exercise_id IS NULL OR organization_id IS NOT NULL),
  CONSTRAINT ex_archived_ts_chk CHECK ((status = 'archived' AND archived_at IS NOT NULL) OR (status = 'active' AND archived_at IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ex_global_code
  ON public.exercises (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ex_org_code
  ON public.exercises (organization_id, code)
  WHERE organization_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ex_global_name_ci
  ON public.exercises (lower(btrim(name)))
  WHERE organization_id IS NULL AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uq_ex_org_name_ci
  ON public.exercises (organization_id, lower(btrim(name)))
  WHERE organization_id IS NOT NULL AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_ex_org_status ON public.exercises (organization_id, status);
CREATE INDEX IF NOT EXISTS idx_ex_category ON public.exercises (category_id);
CREATE INDEX IF NOT EXISTS idx_ex_equipment ON public.exercises (equipment_id) WHERE equipment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ex_type_diff ON public.exercises (exercise_type, difficulty_level);

COMMENT ON TABLE public.exercises IS 'Global (organization_id IS NULL) and gym-custom exercises. Archived exercises remain historically readable in templates and snapshots.';
COMMENT ON COLUMN public.exercises.source_global_exercise_id IS 'Optional reference to the global exercise cloned into a gym custom copy.';

-- 5. Exercise Muscle Groups (primary/secondary) -------------------------------
CREATE TABLE IF NOT EXISTS public.exercise_muscle_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exercise_id uuid NOT NULL REFERENCES public.exercises(id) ON DELETE CASCADE,
  muscle_group_id uuid NOT NULL REFERENCES public.muscle_groups(id) ON DELETE RESTRICT,
  muscle_role text NOT NULL DEFAULT 'primary',
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT emg_role_chk CHECK (muscle_role IN ('primary', 'secondary')),
  CONSTRAINT emg_unique_pair UNIQUE (exercise_id, muscle_group_id)
);

CREATE INDEX IF NOT EXISTS idx_emg_muscle ON public.exercise_muscle_groups (muscle_group_id);

COMMENT ON TABLE public.exercise_muscle_groups IS 'Primary and secondary muscle groups targeted by an exercise.';

COMMIT;
