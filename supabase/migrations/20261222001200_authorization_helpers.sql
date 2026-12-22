-- =============================================================================
-- Migration 0012: Authorization Helper Functions (Private Schema + Self RPC)
-- Rollback: DROP FUNCTION IF EXISTS public.get_my_effective_permissions(uuid, uuid);
--           DROP FUNCTION IF EXISTS app_security.has_permission(uuid, text, uuid),
--             app_security.has_permission_for_user(uuid, uuid, text, uuid),
--             app_security.has_active_membership(uuid, uuid),
--             app_security.is_platform_admin(uuid),
--             app_security.is_platform_super_admin(uuid),
--             app_security.is_user_active(uuid),
--             app_security.has_active_branch_assignment(uuid, uuid, uuid),
--             app_security.shares_active_org(uuid, uuid);
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION app_security.is_user_active(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.app_users u
    WHERE u.id = p_user_id
      AND u.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_platform_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_role_assignments pra
    JOIN public.roles r ON r.id = pra.role_id
    JOIN public.app_users u ON u.id = pra.user_id
    WHERE pra.user_id = p_user_id
      AND u.status = 'active'
      AND pra.is_active = true
      AND pra.valid_from <= now()
      AND (pra.valid_until IS NULL OR pra.valid_until > now())
      AND r.is_system = true
      AND r.is_active = true
      AND r.code IN ('platform_super_admin', 'platform_admin')
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_platform_super_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_role_assignments pra
    JOIN public.roles r ON r.id = pra.role_id
    JOIN public.app_users u ON u.id = pra.user_id
    WHERE pra.user_id = p_user_id
      AND u.status = 'active'
      AND pra.is_active = true
      AND pra.valid_from <= now()
      AND (pra.valid_until IS NULL OR pra.valid_until > now())
      AND r.is_system = true
      AND r.is_active = true
      AND r.code = 'platform_super_admin'
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_active_membership(p_org_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships om
    JOIN public.organizations o ON o.id = om.organization_id
    JOIN public.app_users u ON u.id = om.user_id
    WHERE om.organization_id = p_org_id
      AND om.user_id = p_user_id
      AND u.status = 'active'
      AND o.status = 'active'
      AND om.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION app_security.shares_active_org(p_user_a uuid, p_user_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships oma
    JOIN public.organization_memberships omb
      ON omb.organization_id = oma.organization_id
    JOIN public.organizations o ON o.id = oma.organization_id
    WHERE oma.user_id = p_user_a
      AND omb.user_id = p_user_b
      AND oma.status = 'active'
      AND omb.status = 'active'
      AND o.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_active_branch_assignment(
  p_org_id uuid,
  p_branch_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.employee_branch_assignments eba
    JOIN public.employees e
      ON e.organization_id = eba.organization_id
     AND e.id = eba.employee_id
    JOIN public.branches b
      ON b.organization_id = eba.organization_id
     AND b.id = eba.branch_id
    WHERE eba.organization_id = p_org_id
      AND eba.branch_id = p_branch_id
      AND e.user_id = p_user_id
      AND e.status = 'active'
      AND b.status = 'active'
      AND eba.status = 'active'
      AND eba.assigned_from <= now()
      AND (eba.assigned_until IS NULL OR eba.assigned_until > now())
  );
$$;

-- Core deterministic permission evaluator implementing 9-step precedence:
--   1. Valid authenticated user
--   2. Active app_users account
--   3. Active organization
--   4. Active organization membership
--   5. Valid branch scope (+ active branch assignment for branch-scoped roles)
--   6. Explicit DENY override (org OR matching branch wins over everything)
--   7. Explicit GRANT override
--   8. Active role permissions
--   9. Default DENY
CREATE OR REPLACE FUNCTION app_security.has_permission_for_user(
  p_user_id uuid,
  p_org_id uuid,
  p_permission_code text,
  p_branch_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_perm_id uuid;
  v_has_org_role boolean;
BEGIN
  -- 1. Valid user & org
  IF p_user_id IS NULL OR p_org_id IS NULL OR p_permission_code IS NULL THEN
    RETURN false;
  END IF;

  -- 2, 3, 4. Active user, active organization, active membership
  IF NOT app_security.has_active_membership(p_org_id, p_user_id) THEN
    RETURN false;
  END IF;

  -- Resolve active permission id
  SELECT id INTO v_perm_id
  FROM public.permissions
  WHERE code = p_permission_code
    AND is_active = true;

  IF v_perm_id IS NULL THEN
    RETURN false;
  END IF;

  -- 5. Validate branch belongs to organization and is active if branch specified
  IF p_branch_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.organization_id = p_org_id
        AND b.id = p_branch_id
        AND b.status = 'active'
    ) THEN
      RETURN false;
    END IF;
  END IF;

  -- 6. Explicit DENY override wins across org and matching branch scopes
  IF EXISTS (
    SELECT 1
    FROM public.user_permission_overrides upo
    WHERE upo.organization_id = p_org_id
      AND upo.user_id = p_user_id
      AND upo.permission_id = v_perm_id
      AND upo.effect = 'deny'
      AND upo.revoked_at IS NULL
      AND (upo.expires_at IS NULL OR upo.expires_at > now())
      AND (
        upo.scope_type = 'organization'
        OR (p_branch_id IS NOT NULL AND upo.scope_type = 'branch' AND upo.branch_id = p_branch_id)
      )
  ) THEN
    RETURN false;
  END IF;

  -- 7. Explicit GRANT override (cannot bypass steps 1-6)
  IF EXISTS (
    SELECT 1
    FROM public.user_permission_overrides upo
    WHERE upo.organization_id = p_org_id
      AND upo.user_id = p_user_id
      AND upo.permission_id = v_perm_id
      AND upo.effect = 'grant'
      AND upo.revoked_at IS NULL
      AND (upo.expires_at IS NULL OR upo.expires_at > now())
      AND (
        upo.scope_type = 'organization'
        OR (
          p_branch_id IS NOT NULL
          AND upo.scope_type = 'branch'
          AND upo.branch_id = p_branch_id
          AND (
            app_security.has_active_branch_assignment(p_org_id, p_branch_id, p_user_id)
            OR p_permission_code LIKE '%.self.%'
          )
        )
      )
  ) THEN
    RETURN true;
  END IF;

  -- 8a. Organization-scoped role permissions
  SELECT EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id
    JOIN public.role_permissions rp ON rp.role_id = r.id
    WHERE ura.organization_id = p_org_id
      AND ura.user_id = p_user_id
      AND ura.scope_type = 'organization'
      AND ura.is_active = true
      AND ura.valid_from <= now()
      AND (ura.valid_until IS NULL OR ura.valid_until > now())
      AND r.is_active = true
      AND (r.organization_id IS NULL OR r.organization_id = p_org_id)
      AND rp.permission_id = v_perm_id
  ) INTO v_has_org_role;

  IF v_has_org_role THEN
    RETURN true;
  END IF;

  -- 8b. Branch-scoped role permissions (requires active, non-expired branch assignment)
  IF p_branch_id IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id
      JOIN public.role_permissions rp ON rp.role_id = r.id
      WHERE ura.organization_id = p_org_id
        AND ura.user_id = p_user_id
        AND ura.scope_type = 'branch'
        AND ura.branch_id = p_branch_id
        AND ura.is_active = true
        AND ura.valid_from <= now()
        AND (ura.valid_until IS NULL OR ura.valid_until > now())
        AND r.is_active = true
        AND (r.organization_id IS NULL OR r.organization_id = p_org_id)
        AND rp.permission_id = v_perm_id
        AND app_security.has_active_branch_assignment(p_org_id, p_branch_id, p_user_id)
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- 9. Default DENY
  RETURN false;
END;
$$;

-- RLS convenience wrapper using auth.uid() (never accepts client user_id)
CREATE OR REPLACE FUNCTION app_security.has_permission(
  p_org_id uuid,
  p_permission_code text,
  p_branch_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_security.has_permission_for_user(
    auth.uid(),
    p_org_id,
    p_permission_code,
    p_branch_id
  );
$$;

-- Check if current user holds a permission at org level OR on ANY active branch they are assigned to
CREATE OR REPLACE FUNCTION app_security.has_permission_any_scope(
  p_org_id uuid,
  p_permission_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT app_security.has_permission(p_org_id, p_permission_code, NULL)
    OR EXISTS (
      SELECT 1
      FROM public.employee_branch_assignments eba
      JOIN public.employees e
        ON e.organization_id = eba.organization_id
       AND e.id = eba.employee_id
      WHERE eba.organization_id = p_org_id
        AND e.user_id = auth.uid()
        AND e.status = 'active'
        AND eba.status = 'active'
        AND eba.assigned_from <= now()
        AND (eba.assigned_until IS NULL OR eba.assigned_until > now())
        AND app_security.has_permission(p_org_id, p_permission_code, eba.branch_id)
    );
$$;

-- Public self-context RPC (read-only, strictly scoped to auth.uid())
CREATE OR REPLACE FUNCTION public.get_my_effective_permissions(
  p_organization_id uuid,
  p_branch_id uuid DEFAULT NULL
)
RETURNS TABLE (permission_code text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.code AS permission_code
  FROM public.permissions p
  WHERE p.is_active = true
    AND app_security.has_permission_for_user(
      auth.uid(),
      p_organization_id,
      p.code,
      p_branch_id
    )
  ORDER BY p.code;
$$;

-- Strict privilege management: revoke PUBLIC, grant minimal required access
REVOKE ALL ON FUNCTION app_security.is_user_active(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.is_platform_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.is_platform_super_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.has_active_membership(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.shares_active_org(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.has_active_branch_assignment(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.has_permission_for_user(uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.has_permission(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_security.has_permission_any_scope(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_effective_permissions(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION app_security.is_user_active(uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.is_platform_admin(uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.is_platform_super_admin(uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.has_active_membership(uuid, uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.shares_active_org(uuid, uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.has_active_branch_assignment(uuid, uuid, uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.has_permission_for_user(uuid, uuid, text, uuid) TO service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.has_permission(uuid, text, uuid) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION app_security.has_permission_any_scope(uuid, text) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION public.get_my_effective_permissions(uuid, uuid) TO authenticated, postgres;

COMMIT;
