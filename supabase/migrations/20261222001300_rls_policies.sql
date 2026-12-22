-- =============================================================================
-- Migration 0013: Row Level Security (RLS) Policies on All 25 Tables
-- Strategy:
--   - Explicit ENABLE ROW LEVEL SECURITY on every public table.
--   - Anon role has NO access to tenant or catalog data.
--   - Service role bypasses RLS for trusted backend admin operations.
--   - Audit/security/approval_actions tables forbid UPDATE/DELETE everywhere.
--   - Rollback: DROP POLICY ...; ALTER TABLE ... DISABLE ROW LEVEL SECURITY;
-- =============================================================================

BEGIN;

-- Ensure anon has no table privileges on public schema by default
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- Explicit table privileges for authenticated (RLS still enforces row scope)
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT INSERT, UPDATE ON
  public.organizations,
  public.organization_settings,
  public.branches,
  public.employees,
  public.employee_branch_assignments,
  public.members,
  public.trainers,
  public.employee_registration_requests,
  public.roles,
  public.approval_policies,
  public.platform_role_assignments
TO authenticated;
GRANT UPDATE ON public.app_users TO authenticated;
GRANT INSERT ON public.approval_requests TO authenticated;
GRANT INSERT, DELETE ON public.role_permissions TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role, postgres;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role, postgres;

-- Column-level self-update guards (prevent PostgREST self-escalation of status/email)
CREATE OR REPLACE FUNCTION app_security.guard_app_users_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' AND NOT app_security.is_platform_admin(auth.uid()) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.status_reason IS DISTINCT FROM OLD.status_reason THEN
      RAISE EXCEPTION 'Forbidden: cannot modify protected identity fields (email, status, status_reason)'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_app_users_self_update() FROM PUBLIC;

CREATE TRIGGER trg_app_users_guard_self_update
  BEFORE UPDATE ON public.app_users
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_app_users_self_update();

CREATE OR REPLACE FUNCTION app_security.guard_members_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated'
     AND NOT app_security.is_platform_admin(auth.uid())
     AND NOT app_security.has_permission_any_scope(OLD.organization_id, 'members.update') THEN
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
      OR NEW.user_id IS DISTINCT FROM OLD.user_id
      OR NEW.member_number IS DISTINCT FROM OLD.member_number
      OR NEW.status IS DISTINCT FROM OLD.status
      OR NEW.status_reason IS DISTINCT FROM OLD.status_reason
      OR NEW.joined_at IS DISTINCT FROM OLD.joined_at
      OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Forbidden: members cannot modify protected profile fields'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_security.guard_members_self_update() FROM PUBLIC;

CREATE TRIGGER trg_members_guard_self_update
  BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_members_self_update();

-- 1. organizations ------------------------------------------------------------
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

CREATE POLICY organizations_select ON public.organizations
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_active_membership(id, auth.uid())
  );

CREATE POLICY organizations_insert ON public.organizations
  FOR INSERT TO authenticated
  WITH CHECK (app_security.is_platform_admin(auth.uid()));

CREATE POLICY organizations_update ON public.organizations
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(id, 'organization.manage')
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(id, 'organization.manage')
  );

-- 2. organization_settings ----------------------------------------------------
ALTER TABLE public.organization_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_settings_select ON public.organization_settings
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'settings.view')
    OR app_security.has_permission(organization_id, 'organization.view')
  );

CREATE POLICY org_settings_insert ON public.organization_settings
  FOR INSERT TO authenticated
  WITH CHECK (app_security.is_platform_admin(auth.uid()));

CREATE POLICY org_settings_update ON public.organization_settings
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'settings.manage')
    OR app_security.has_permission(organization_id, 'organization.settings.manage')
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'settings.manage')
    OR app_security.has_permission(organization_id, 'organization.settings.manage')
  );

-- 3. branches -----------------------------------------------------------------
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;

CREATE POLICY branches_select ON public.branches
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'branches.view', NULL)
    OR app_security.has_permission(organization_id, 'branches.view', id)
  );

CREATE POLICY branches_insert ON public.branches
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'branches.create')
    OR app_security.has_permission(organization_id, 'branches.manage')
  );

CREATE POLICY branches_update ON public.branches
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'branches.manage')
    OR app_security.has_permission(organization_id, 'branches.update', id)
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'branches.manage')
    OR app_security.has_permission(organization_id, 'branches.update', id)
  );

-- 4. app_users ----------------------------------------------------------------
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY app_users_select ON public.app_users
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.shares_active_org(auth.uid(), id)
  );

-- Self profile updates only (cannot change status or email via client RLS;
-- backend service role handles suspension/status transitions).
CREATE POLICY app_users_update ON public.app_users
  FOR UPDATE TO authenticated
  USING (
    (id = auth.uid() AND status = 'active')
    OR app_security.is_platform_admin(auth.uid())
  )
  WITH CHECK (
    (id = auth.uid() AND status = 'active')
    OR app_security.is_platform_admin(auth.uid())
  );

-- 5. platform_role_assignments ------------------------------------------------
ALTER TABLE public.platform_role_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY platform_role_select ON public.platform_role_assignments
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_super_admin(auth.uid())
  );

CREATE POLICY platform_role_insert ON public.platform_role_assignments
  FOR INSERT TO authenticated
  WITH CHECK (app_security.is_platform_super_admin(auth.uid()));

CREATE POLICY platform_role_update ON public.platform_role_assignments
  FOR UPDATE TO authenticated
  USING (app_security.is_platform_super_admin(auth.uid()))
  WITH CHECK (app_security.is_platform_super_admin(auth.uid()));

-- 6. organization_memberships -------------------------------------------------
ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;

CREATE POLICY org_memberships_select ON public.organization_memberships
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'employees.view')
    OR app_security.has_permission_any_scope(organization_id, 'members.view')
  );

-- 7. employees ----------------------------------------------------------------
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

CREATE POLICY employees_select ON public.employees
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.view', NULL)
    OR (
      primary_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.view', primary_branch_id)
    )
  );

CREATE POLICY employees_insert ON public.employees
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.create', NULL)
    OR (
      primary_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.create', primary_branch_id)
    )
  );

CREATE POLICY employees_update ON public.employees
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.update', NULL)
    OR (
      primary_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.update', primary_branch_id)
    )
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.update', NULL)
    OR (
      primary_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.update', primary_branch_id)
    )
  );

-- 8. employee_branch_assignments ----------------------------------------------
ALTER TABLE public.employee_branch_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY emp_branch_select ON public.employee_branch_assignments
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.organization_id = employee_branch_assignments.organization_id
        AND e.id = employee_branch_assignments.employee_id
        AND e.user_id = auth.uid()
    )
    OR app_security.has_permission(organization_id, 'employees.view', NULL)
    OR app_security.has_permission(organization_id, 'employees.view', branch_id)
  );

CREATE POLICY emp_branch_insert ON public.employee_branch_assignments
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.branches.assign', NULL)
    OR app_security.has_permission(organization_id, 'employees.branches.assign', branch_id)
  );

CREATE POLICY emp_branch_update ON public.employee_branch_assignments
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.branches.assign', NULL)
    OR app_security.has_permission(organization_id, 'employees.branches.assign', branch_id)
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.branches.assign', NULL)
    OR app_security.has_permission(organization_id, 'employees.branches.assign', branch_id)
  );

-- 9. members ------------------------------------------------------------------
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

CREATE POLICY members_select ON public.members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.view')
  );

CREATE POLICY members_insert ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.create')
  );

CREATE POLICY members_update ON public.members
  FOR UPDATE TO authenticated
  USING (
    (user_id = auth.uid() AND app_security.has_permission(organization_id, 'members.self.update'))
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.update')
  )
  WITH CHECK (
    (user_id = auth.uid() AND app_security.has_permission(organization_id, 'members.self.update'))
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'members.update')
  );

-- 10. trainers ----------------------------------------------------------------
ALTER TABLE public.trainers ENABLE ROW LEVEL SECURITY;

CREATE POLICY trainers_select ON public.trainers
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.organization_id = trainers.organization_id
        AND e.id = trainers.employee_id
        AND e.user_id = auth.uid()
    )
    OR app_security.has_permission_any_scope(organization_id, 'trainers.view')
  );

CREATE POLICY trainers_insert ON public.trainers
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'trainers.create')
  );

CREATE POLICY trainers_update ON public.trainers
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'trainers.update')
    OR app_security.has_permission_any_scope(organization_id, 'trainers.manage')
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'trainers.update')
    OR app_security.has_permission_any_scope(organization_id, 'trainers.manage')
  );

-- 11. user_invitations --------------------------------------------------------
ALTER TABLE public.user_invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_invitations_select ON public.user_invitations
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'employees.invite')
    OR app_security.has_permission_any_scope(organization_id, 'members.create')
  );
-- INSERT/UPDATE strictly via backend service_role (token hash protection).

-- 12. employee_registration_requests ------------------------------------------
ALTER TABLE public.employee_registration_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY emp_reg_req_select ON public.employee_registration_requests
  FOR SELECT TO authenticated
  USING (
    applicant_user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.requests.review', NULL)
    OR (
      requested_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.requests.review', requested_branch_id)
    )
  );

CREATE POLICY emp_reg_req_insert ON public.employee_registration_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    applicant_user_id = auth.uid()
    AND app_security.is_user_active(auth.uid())
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND created_employee_id IS NULL
  );

CREATE POLICY emp_reg_req_update ON public.employee_registration_requests
  FOR UPDATE TO authenticated
  USING (
    (applicant_user_id = auth.uid() AND status = 'pending')
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.requests.review', NULL)
    OR (
      requested_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.requests.review', requested_branch_id)
    )
  )
  WITH CHECK (
    (applicant_user_id = auth.uid() AND status = 'cancelled')
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'employees.requests.review', NULL)
    OR (
      requested_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'employees.requests.review', requested_branch_id)
    )
  );

-- 13–15. Global RBAC Catalogs (read-only for authenticated) -------------------
ALTER TABLE public.app_modules ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_modules_select ON public.app_modules
  FOR SELECT TO authenticated
  USING (is_active = true OR app_security.is_platform_admin(auth.uid()));

ALTER TABLE public.app_screens ENABLE ROW LEVEL SECURITY;
CREATE POLICY app_screens_select ON public.app_screens
  FOR SELECT TO authenticated
  USING (is_active = true OR app_security.is_platform_admin(auth.uid()));

ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY permissions_select ON public.permissions
  FOR SELECT TO authenticated
  USING (is_active = true OR app_security.is_platform_admin(auth.uid()));

-- 16. roles -------------------------------------------------------------------
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY roles_select ON public.roles
  FOR SELECT TO authenticated
  USING (
    (is_system = true AND organization_id IS NULL)
    OR app_security.is_platform_admin(auth.uid())
    OR (organization_id IS NOT NULL AND app_security.has_active_membership(organization_id, auth.uid()))
  );

CREATE POLICY roles_insert ON public.roles
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      is_system = false
      AND role_type = 'custom'
      AND organization_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'roles.manage')
    )
    OR app_security.is_platform_super_admin(auth.uid())
  );

CREATE POLICY roles_update ON public.roles
  FOR UPDATE TO authenticated
  USING (
    (
      is_system = false
      AND organization_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'roles.manage')
    )
    OR app_security.is_platform_super_admin(auth.uid())
  )
  WITH CHECK (
    (
      is_system = false
      AND role_type = 'custom'
      AND organization_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'roles.manage')
    )
    OR app_security.is_platform_super_admin(auth.uid())
  );

-- 17. role_permissions --------------------------------------------------------
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY role_permissions_select ON public.role_permissions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND (
          (r.is_system = true AND r.organization_id IS NULL)
          OR app_security.is_platform_admin(auth.uid())
          OR (r.organization_id IS NOT NULL AND app_security.has_active_membership(r.organization_id, auth.uid()))
        )
    )
  );

CREATE POLICY role_permissions_insert ON public.role_permissions
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_super_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND r.is_system = false
        AND r.organization_id IS NOT NULL
        AND app_security.has_permission(r.organization_id, 'permissions.assign')
    )
  );

CREATE POLICY role_permissions_delete ON public.role_permissions
  FOR DELETE TO authenticated
  USING (
    app_security.is_platform_super_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.roles r
      WHERE r.id = role_permissions.role_id
        AND r.is_system = false
        AND r.organization_id IS NOT NULL
        AND app_security.has_permission(r.organization_id, 'permissions.assign')
    )
  );

-- 18. user_role_assignments ---------------------------------------------------
ALTER TABLE public.user_role_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_role_assignments_select ON public.user_role_assignments
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'roles.view')
    OR app_security.has_permission(organization_id, 'permissions.assign')
  );

-- INSERT/UPDATE strictly via backend service_role (anti-privilege-escalation checks).

-- 19. user_permission_overrides -----------------------------------------------
ALTER TABLE public.user_permission_overrides ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_perm_overrides_select ON public.user_permission_overrides
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'permissions.view')
    OR app_security.has_permission(organization_id, 'permissions.override')
  );

-- INSERT/UPDATE strictly via backend service_role (anti-privilege-escalation checks).

-- 20. approval_policies -------------------------------------------------------
ALTER TABLE public.approval_policies ENABLE ROW LEVEL SECURITY;

CREATE POLICY approval_policies_select ON public.approval_policies
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'approvals.view')
  );

CREATE POLICY approval_policies_insert ON public.approval_policies
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'approvals.policies.manage')
  );

CREATE POLICY approval_policies_update ON public.approval_policies
  FOR UPDATE TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'approvals.policies.manage')
  )
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'approvals.policies.manage')
  );

-- 21. approval_requests -------------------------------------------------------
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY approval_requests_select ON public.approval_requests
  FOR SELECT TO authenticated
  USING (
    requested_by = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'approvals.view', NULL)
    OR (
      branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'approvals.view', branch_id)
    )
  );

CREATE POLICY approval_requests_insert ON public.approval_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    requested_by = auth.uid()
    AND status = 'pending'
    AND execution_status = 'not_executed'
    AND (
      app_security.has_permission(organization_id, 'approvals.request', NULL)
      OR (
        branch_id IS NOT NULL
        AND app_security.has_permission(organization_id, 'approvals.request', branch_id)
      )
    )
  );

-- 22. approval_actions --------------------------------------------------------
ALTER TABLE public.approval_actions ENABLE ROW LEVEL SECURITY;

CREATE POLICY approval_actions_select ON public.approval_actions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.approval_requests ar
      WHERE ar.id = approval_actions.approval_request_id
        AND (
          ar.requested_by = auth.uid()
          OR app_security.is_platform_admin(auth.uid())
          OR app_security.has_permission(ar.organization_id, 'approvals.view', NULL)
          OR (
            ar.branch_id IS NOT NULL
            AND app_security.has_permission(ar.organization_id, 'approvals.view', ar.branch_id)
          )
        )
    )
  );
-- INSERT strictly via backend service_role + no-self-approval trigger. UPDATE/DELETE forbidden.

-- 23. audit_logs --------------------------------------------------------------
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      organization_id IS NOT NULL
      AND (
        app_security.has_permission(organization_id, 'audit.view', NULL)
        OR (
          branch_id IS NOT NULL
          AND app_security.has_permission(organization_id, 'audit.view', branch_id)
        )
      )
    )
  );

-- 24. audit_log_changes -------------------------------------------------------
ALTER TABLE public.audit_log_changes ENABLE ROW LEVEL SECURITY;

CREATE POLICY audit_log_changes_select ON public.audit_log_changes
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.audit_logs al
      WHERE al.id = audit_log_changes.audit_log_id
        AND (
          app_security.is_platform_admin(auth.uid())
          OR (
            al.organization_id IS NOT NULL
            AND (
              app_security.has_permission(al.organization_id, 'audit.view', NULL)
              OR (
                al.branch_id IS NOT NULL
                AND app_security.has_permission(al.organization_id, 'audit.view', al.branch_id)
              )
            )
          )
        )
    )
  );

-- 25. security_events ---------------------------------------------------------
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY security_events_select ON public.security_events
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (
      organization_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'security.view')
    )
  );

COMMIT;
