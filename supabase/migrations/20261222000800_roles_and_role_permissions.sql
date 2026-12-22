-- =============================================================================
-- Migration 0008: Roles, Role Permissions, and Platform Role Assignments
-- Rollback: DROP TABLE IF EXISTS public.platform_role_assignments,
--             public.role_permissions, public.roles CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  description text,
  role_type text NOT NULL,
  is_system boolean NOT NULL DEFAULT false,
  is_assignable boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT roles_type_chk CHECK (role_type IN ('system', 'custom')),
  CONSTRAINT roles_system_org_consistency_chk CHECK (
    (role_type = 'system' AND is_system = true AND organization_id IS NULL) OR
    (role_type = 'custom' AND is_system = false AND organization_id IS NOT NULL)
  ),
  CONSTRAINT roles_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_]{1,63}$'),
  CONSTRAINT roles_name_len_chk CHECK (char_length(btrim(name)) BETWEEN 2 AND 100)
);

COMMENT ON TABLE public.roles IS 'Hybrid RBAC roles: platform-managed system roles (organization_id IS NULL) and tenant custom roles.';

CREATE UNIQUE INDEX uq_roles_system_code
  ON public.roles (code)
  WHERE organization_id IS NULL;

CREATE UNIQUE INDEX uq_roles_custom_org_code
  ON public.roles (organization_id, code)
  WHERE organization_id IS NOT NULL;

CREATE INDEX idx_roles_org_active ON public.roles (organization_id, is_active) WHERE organization_id IS NOT NULL;

CREATE TRIGGER trg_roles_updated_at
  BEFORE UPDATE ON public.roles
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- Role <-> Permission join ----------------------------------------------------
CREATE TABLE public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (role_id, permission_id)
);

COMMENT ON TABLE public.role_permissions IS 'Maps permissions granted by each role.';

CREATE INDEX idx_role_permissions_permission ON public.role_permissions (permission_id);

-- Platform-level role assignments (separated from tenant user_role_assignments)
CREATE TABLE public.platform_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT platform_role_dates_chk CHECK (valid_until IS NULL OR valid_until > valid_from)
);

COMMENT ON TABLE public.platform_role_assignments IS 'SaaS platform-level admin role grants (isolated from tenant user_role_assignments).';

CREATE UNIQUE INDEX uq_platform_role_active
  ON public.platform_role_assignments (user_id, role_id)
  WHERE is_active = true;

CREATE INDEX idx_platform_role_user_active
  ON public.platform_role_assignments (user_id)
  WHERE is_active = true;

CREATE OR REPLACE FUNCTION app_security.validate_platform_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code text;
  v_is_system boolean;
BEGIN
  SELECT code, is_system INTO v_code, v_is_system
  FROM public.roles
  WHERE id = NEW.role_id;

  IF NOT FOUND OR v_is_system IS NOT TRUE OR v_code NOT IN ('platform_super_admin', 'platform_admin') THEN
    RAISE EXCEPTION 'Only platform system roles (platform_super_admin, platform_admin) may be assigned in platform_role_assignments'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.validate_platform_role() FROM PUBLIC;

CREATE TRIGGER trg_platform_role_validate
  BEFORE INSERT OR UPDATE OF role_id ON public.platform_role_assignments
  FOR EACH ROW EXECUTE FUNCTION app_security.validate_platform_role();

COMMIT;
