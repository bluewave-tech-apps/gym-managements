-- =============================================================================
-- Migration 20261224000600: RLS Policies & Grants for Subscriptions/Entitlements
-- Zero direct INSERT/UPDATE/DELETE grants for authenticated users.
-- All mutations execute via authorized server functions & app_security routines.
-- =============================================================================

BEGIN;

REVOKE ALL ON
  public.subscription_plan_snapshots,
  public.subscription_entitlements,
  public.subscription_entitlement_balances,
  public.entitlement_usage_ledger,
  public.subscription_branch_access,
  public.subscription_guest_passes,
  public.subscription_cancellation_requests
FROM anon, authenticated;

GRANT SELECT ON
  public.subscription_plan_snapshots,
  public.subscription_entitlements,
  public.subscription_entitlement_balances,
  public.entitlement_usage_ledger,
  public.subscription_branch_access,
  public.subscription_guest_passes,
  public.subscription_cancellation_requests
TO authenticated;

GRANT ALL ON
  public.subscription_plan_snapshots,
  public.subscription_entitlements,
  public.subscription_entitlement_balances,
  public.entitlement_usage_ledger,
  public.subscription_branch_access,
  public.subscription_guest_passes,
  public.subscription_cancellation_requests
TO service_role, postgres;

-- 1. subscription_plan_snapshots ----------------------------------------------
ALTER TABLE public.subscription_plan_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sps_select ON public.subscription_plan_snapshots;
CREATE POLICY sps_select ON public.subscription_plan_snapshots
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      LEFT JOIN public.members m
        ON m.organization_id = s.organization_id AND m.id = s.member_id
      WHERE s.organization_id = subscription_plan_snapshots.organization_id
        AND s.id = subscription_plan_snapshots.subscription_id
        AND (
          m.user_id = auth.uid()
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', NULL)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', s.branch_id)
        )
    )
  );

-- 2. subscription_entitlements ------------------------------------------------
ALTER TABLE public.subscription_entitlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS se_select ON public.subscription_entitlements;
CREATE POLICY se_select ON public.subscription_entitlements
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      LEFT JOIN public.members m
        ON m.organization_id = s.organization_id AND m.id = s.member_id
      WHERE s.organization_id = subscription_entitlements.organization_id
        AND s.id = subscription_entitlements.subscription_id
        AND (
          m.user_id = auth.uid()
          OR app_security.has_permission(s.organization_id, 'entitlements.view', NULL)
          OR app_security.has_permission(s.organization_id, 'entitlements.view', s.branch_id)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', NULL)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', s.branch_id)
        )
    )
  );

-- 3. subscription_entitlement_balances ----------------------------------------
ALTER TABLE public.subscription_entitlement_balances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS seb_select ON public.subscription_entitlement_balances;
CREATE POLICY seb_select ON public.subscription_entitlement_balances
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.subscription_entitlements e
      JOIN public.membership_subscriptions s
        ON s.organization_id = e.organization_id AND s.id = e.subscription_id
      LEFT JOIN public.members m
        ON m.organization_id = s.organization_id AND m.id = s.member_id
      WHERE e.organization_id = subscription_entitlement_balances.organization_id
        AND e.id = subscription_entitlement_balances.entitlement_id
        AND (
          m.user_id = auth.uid()
          OR app_security.has_permission(s.organization_id, 'entitlements.view', NULL)
          OR app_security.has_permission(s.organization_id, 'entitlements.view', s.branch_id)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', NULL)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', s.branch_id)
        )
    )
  );

-- 4. entitlement_usage_ledger -------------------------------------------------
ALTER TABLE public.entitlement_usage_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS eul_select ON public.entitlement_usage_ledger;
CREATE POLICY eul_select ON public.entitlement_usage_ledger
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = entitlement_usage_ledger.organization_id
        AND m.id = entitlement_usage_ledger.member_id
        AND m.user_id = auth.uid()
    )
    OR app_security.has_permission(organization_id, 'entitlements.view_usage', NULL)
    OR app_security.has_permission(organization_id, 'entitlements.view_usage', branch_id)
  );

-- 5. subscription_branch_access -----------------------------------------------
ALTER TABLE public.subscription_branch_access ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sba_select ON public.subscription_branch_access;
CREATE POLICY sba_select ON public.subscription_branch_access
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      LEFT JOIN public.members m
        ON m.organization_id = s.organization_id AND m.id = s.member_id
      WHERE s.organization_id = subscription_branch_access.organization_id
        AND s.id = subscription_branch_access.subscription_id
        AND (
          m.user_id = auth.uid()
          OR app_security.has_permission(s.organization_id, 'subscription_branch_access.view', NULL)
          OR app_security.has_permission(s.organization_id, 'subscription_branch_access.view', s.branch_id)
          OR app_security.has_permission(s.organization_id, 'subscription_branch_access.view', subscription_branch_access.branch_id)
        )
    )
  );

-- 6. subscription_guest_passes ------------------------------------------------
ALTER TABLE public.subscription_guest_passes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sgp_select ON public.subscription_guest_passes;
CREATE POLICY sgp_select ON public.subscription_guest_passes
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      LEFT JOIN public.members m
        ON m.organization_id = s.organization_id AND m.id = s.member_id
      WHERE s.organization_id = subscription_guest_passes.organization_id
        AND s.id = subscription_guest_passes.subscription_id
        AND (
          m.user_id = auth.uid()
          OR app_security.has_permission(s.organization_id, 'guest_passes.view', NULL)
          OR app_security.has_permission(s.organization_id, 'guest_passes.view', s.branch_id)
        )
    )
  );

-- 7. subscription_cancellation_requests ---------------------------------------
ALTER TABLE public.subscription_cancellation_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scr_select ON public.subscription_cancellation_requests;
CREATE POLICY scr_select ON public.subscription_cancellation_requests
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'subscription_cancellations.view', NULL)
    OR app_security.has_permission(organization_id, 'subscription_cancellations.view', branch_id)
  );

-- 8. Also widen membership_freezes SELECT to respect freezes.view -------------
DROP POLICY IF EXISTS mf_select ON public.membership_freezes;
CREATE POLICY mf_select ON public.membership_freezes
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'freezes.view', NULL)
    OR app_security.has_permission(organization_id, 'freezes.view', branch_id)
    OR app_security.has_permission(organization_id, 'subscriptions.view', NULL)
    OR app_security.has_permission(organization_id, 'subscriptions.view', branch_id)
  );

COMMIT;
