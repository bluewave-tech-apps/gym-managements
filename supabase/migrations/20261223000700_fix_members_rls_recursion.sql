-- =============================================================================
-- Migration 20261223000700: Eliminate RLS Mutual Recursion on public.members
-- Cause: members_select queried membership_subscriptions / attendance_records
--        whose own SELECT policies queried public.members.
-- Fix:   Wrap the cross-branch subscription/attendance check in a SECURITY DEFINER
--        helper in app_security (fixed search_path, minimal GRANT).
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION app_security.member_has_branch_activity(
  p_org_id uuid,
  p_member_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      WHERE s.organization_id = p_org_id
        AND s.member_id = p_member_id
        AND app_security.has_permission(p_org_id, 'members.view', s.branch_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.attendance_records a
      WHERE a.organization_id = p_org_id
        AND a.member_id = p_member_id
        AND app_security.has_permission(p_org_id, 'members.view', a.branch_id)
    );
$$;

REVOKE ALL ON FUNCTION app_security.member_has_branch_activity(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.member_has_branch_activity(uuid, uuid) TO authenticated, service_role, postgres;

CREATE OR REPLACE FUNCTION app_security.can_view_member(p_org_id uuid, p_member_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(p_org_id, 'members.view_all', NULL)
    OR app_security.has_permission(p_org_id, 'members.view', NULL)
    OR EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.organization_id = p_org_id
        AND m.id = p_member_id
        AND (
          m.user_id = auth.uid()
          OR (m.registration_branch_id IS NOT NULL AND app_security.has_permission(p_org_id, 'members.view', m.registration_branch_id))
          OR (m.preferred_branch_id IS NOT NULL AND app_security.has_permission(p_org_id, 'members.view', m.preferred_branch_id))
          OR (m.registration_branch_id IS NULL AND m.preferred_branch_id IS NULL AND app_security.has_permission_any_scope(p_org_id, 'members.view'))
          OR app_security.member_has_branch_activity(p_org_id, m.id)
        )
    );
$$;

DROP POLICY IF EXISTS members_select ON public.members;
CREATE POLICY members_select ON public.members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'members.view_all', NULL)
    OR app_security.has_permission(organization_id, 'members.view', NULL)
    OR (
      registration_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.view', registration_branch_id)
    )
    OR (
      preferred_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.view', preferred_branch_id)
    )
    OR (
      registration_branch_id IS NULL
      AND preferred_branch_id IS NULL
      AND app_security.has_permission_any_scope(organization_id, 'members.view')
    )
    OR app_security.member_has_branch_activity(organization_id, id)
  );

COMMIT;
