-- =============================================================================
-- Migration 0005: Members and Trainers
-- Rollback: DROP TABLE IF EXISTS public.trainers, public.members CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id uuid REFERENCES public.app_users(id) ON DELETE RESTRICT,
  member_number text NOT NULL,
  date_of_birth date,
  gender text,
  emergency_contact_name text,
  emergency_contact_phone text,
  joined_at timestamptz,
  status text NOT NULL DEFAULT 'pending',
  status_reason text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT members_org_number_key UNIQUE (organization_id, member_number),
  CONSTRAINT members_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT members_number_len_chk CHECK (char_length(btrim(member_number)) BETWEEN 1 AND 32),
  CONSTRAINT members_dob_chk CHECK (date_of_birth IS NULL OR date_of_birth <= CURRENT_DATE),
  CONSTRAINT members_gender_chk CHECK (gender IS NULL OR gender IN ('male', 'female', 'other', 'prefer_not_to_say')),
  CONSTRAINT members_status_chk CHECK (status IN ('pending', 'active', 'frozen', 'suspended', 'inactive')),
  CONSTRAINT members_active_requires_user_chk CHECK (status <> 'active' OR user_id IS NOT NULL)
);

COMMENT ON TABLE public.members IS 'Gym member profiles. Auth account is mandatory before status becomes active; status is independent of auth.users.';

CREATE UNIQUE INDEX uq_members_org_user_not_null
  ON public.members (organization_id, user_id)
  WHERE user_id IS NOT NULL;

CREATE INDEX idx_members_org_status ON public.members (organization_id, status);
CREATE INDEX idx_members_org_created ON public.members (organization_id, created_at DESC);
CREATE INDEX idx_members_user ON public.members (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX idx_members_number_trgm ON public.members USING gin (member_number extensions.gin_trgm_ops);

CREATE TRIGGER trg_members_updated_at
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Trainers (professional extension of employees; zero identity duplication) --
CREATE TABLE public.trainers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  employee_id uuid NOT NULL,
  specialization text,
  certification_details jsonb NOT NULL DEFAULT '[]'::jsonb,
  experience_years integer,
  bio text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT trainers_org_employee_key UNIQUE (organization_id, employee_id),
  CONSTRAINT trainers_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT trainers_employee_fk
    FOREIGN KEY (organization_id, employee_id)
    REFERENCES public.employees(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT trainers_certs_array_chk CHECK (jsonb_typeof(certification_details) = 'array'),
  CONSTRAINT trainers_experience_chk CHECK (experience_years IS NULL OR experience_years BETWEEN 0 AND 80),
  CONSTRAINT trainers_status_chk CHECK (status IN ('active', 'inactive'))
);

COMMENT ON TABLE public.trainers IS 'Professional trainer profile extending an existing employee record without duplicating identity fields.';

CREATE INDEX idx_trainers_org_status ON public.trainers (organization_id, status);

CREATE TRIGGER trg_trainers_updated_at
  BEFORE UPDATE ON public.trainers
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
