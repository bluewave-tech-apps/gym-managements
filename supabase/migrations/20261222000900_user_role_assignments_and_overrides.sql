-- =============================================================================
-- Migration 0009: User Role Assignments and Permission Overrides
-- Rollback: DROP TABLE IF EXISTS public.user_permission_overrides,
--             public.user_role_assignments CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  scope_type text NOT NULL,
  branch_id uuid,
  assigned_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT user_role_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT user_role_scope_type_chk CHECK (scope_type IN ('organization', 'branch')),
  CONSTRAINT user_role_scope_branch_chk CHECK (
    (scope_type = 'organization' AND branch_id IS NULL) OR
    (scope_type = 'branch' AND branch_id IS NOT NULL)
  ),
  CONSTRAINT user_role_dates_chk CHECK (valid_until IS NULL OR valid_until > valid_from)
);

COMMENT ON TABLE public.user_role_assignments IS 'Tenant-scoped (organization or branch) role assignments for users.';

CREATE UNIQUE INDEX uq_user_role_active_assignment
  ON public.user_role_assignments (
    organization_id,
    user_id,
    role_id,
    scope_type,
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE is_active = true;

CREATE INDEX idx_user_role_active_lookup
  ON public.user_role_assignments (organization_id, user_id, scope_type, branch_id)
  WHERE is_active = true;
CREATE INDEX idx_user_role_role_id ON public.user_role_assignments (role_id);

-- Enforce cross-org custom role isolation & block platform roles in tenant table
CREATE OR REPLACE FUNCTION app_security.validate_role_assignment_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role_org uuid;
  v_role_code text;
  v_is_system boolean;
  v_is_assignable boolean;
BEGIN
  SELECT organization_id, code, is_system, is_assignable
    INTO v_role_org, v_role_code, v_is_system, v_is_assignable
  FROM public.roles
  WHERE id = NEW.role_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role % does not exist', NEW.role_id
      USING ERRCODE = '23503';
  END IF;

  IF v_is_system AND v_role_code IN ('platform_super_admin', 'platform_admin') THEN
    RAISE EXCEPTION 'Platform role % cannot be assigned in tenant user_role_assignments', v_role_code
      USING ERRCODE = '23514';
  END IF;

  IF NOT v_is_assignable THEN
    RAISE EXCEPTION 'Role % is not assignable', v_role_code
      USING ERRCODE = '23514';
  END IF;

  IF v_role_org IS NOT NULL AND v_role_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Cross-organization role assignment is forbidden (role org %, assignment org %)',
      v_role_org, NEW.organization_id
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.validate_role_assignment_org() FROM PUBLIC;

CREATE TRIGGER trg_user_role_validate_org
  BEFORE INSERT OR UPDATE OF organization_id, role_id ON public.user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION app_security.validate_role_assignment_org();

-- Explicit Grant / Deny Permission Overrides ----------------------------------
CREATE TABLE public.user_permission_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
  effect text NOT NULL,
  scope_type text NOT NULL,
  branch_id uuid,
  reason text NOT NULL,
  granted_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT user_perm_override_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT user_perm_override_effect_chk CHECK (effect IN ('grant', 'deny')),
  CONSTRAINT user_perm_override_scope_type_chk CHECK (scope_type IN ('organization', 'branch')),
  CONSTRAINT user_perm_override_scope_branch_chk CHECK (
    (scope_type = 'organization' AND branch_id IS NULL) OR
    (scope_type = 'branch' AND branch_id IS NOT NULL)
  ),
  CONSTRAINT user_perm_override_reason_chk CHECK (char_length(btrim(reason)) >= 5)
);

COMMENT ON TABLE public.user_permission_overrides IS 'Explicit grant/deny permission overrides. Deny always wins across scopes; grant never bypasses suspension, tenant isolation, or approvals.';

CREATE UNIQUE INDEX uq_user_perm_override_active
  ON public.user_permission_overrides (
    organization_id,
    user_id,
    permission_id,
    scope_type,
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE revoked_at IS NULL;

CREATE INDEX idx_user_perm_override_active_lookup
  ON public.user_permission_overrides (organization_id, user_id, permission_id, effect, branch_id)
  WHERE revoked_at IS NULL;

COMMIT;
