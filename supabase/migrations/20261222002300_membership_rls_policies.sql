-- =============================================================================
-- Migration 0023: RLS Policies for All 17 New Tables + Branch-Aware Members RLS
-- =============================================================================

BEGIN;

-- Revoke anon on all public tables (defense-in-depth)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- Explicit minimal grants for authenticated (RLS enforces row visibility)
GRANT SELECT ON
  public.membership_settings,
  public.member_credentials,
  public.membership_benefit_types,
  public.membership_plans,
  public.membership_plan_benefits,
  public.membership_plan_branches,
  public.membership_subscriptions,
  public.subscription_benefit_snapshots,
  public.membership_freezes,
  public.subscription_status_history,
  public.payment_methods,
  public.payments,
  public.payment_refunds,
  public.membership_access_attempts,
  public.attendance_records,
  public.notification_definitions,
  public.notifications
TO authenticated;

GRANT ALL ON
  public.membership_settings,
  public.member_credentials,
  public.membership_benefit_types,
  public.membership_plans,
  public.membership_plan_benefits,
  public.membership_plan_branches,
  public.membership_subscriptions,
  public.subscription_benefit_snapshots,
  public.membership_freezes,
  public.subscription_status_history,
  public.payment_methods,
  public.payments,
  public.payment_refunds,
  public.membership_access_attempts,
  public.attendance_records,
  public.notification_definitions,
  public.notifications
TO service_role, postgres;

-- Tighten existing members RLS to be branch-aware -----------------------------
DROP POLICY IF EXISTS members_select ON public.members;
CREATE POLICY members_select ON public.members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'members.view', NULL)
    OR (
      registration_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.view', registration_branch_id)
    )
    OR (
      registration_branch_id IS NULL
      AND app_security.has_permission_any_scope(organization_id, 'members.view')
    )
  );

DROP POLICY IF EXISTS members_insert ON public.members;
CREATE POLICY members_insert ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'members.create', NULL)
    OR (
      registration_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.create', registration_branch_id)
    )
  );

DROP POLICY IF EXISTS members_update ON public.members;
CREATE POLICY members_update ON public.members
  FOR UPDATE TO authenticated
  USING (
    (user_id = auth.uid() AND app_security.has_permission(organization_id, 'members.self.update'))
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'members.update', NULL)
    OR (
      registration_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.update', registration_branch_id)
    )
  )
  WITH CHECK (
    (user_id = auth.uid() AND app_security.has_permission(organization_id, 'members.self.update'))
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'members.update', NULL)
    OR (
      registration_branch_id IS NOT NULL
      AND app_security.has_permission(organization_id, 'members.update', registration_branch_id)
    )
  );

-- 1. membership_settings ------------------------------------------------------
ALTER TABLE public.membership_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY ms_select ON public.membership_settings
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'settings.view')
    OR app_security.has_permission(organization_id, 'organization.view')
  );

-- 2. member_credentials (never expose hashes to unauthorized users) -----------
ALTER TABLE public.member_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY mc_select ON public.member_credentials
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_access.credentials.manage')
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = member_credentials.organization_id
        AND m.id = member_credentials.member_id
        AND m.user_id = auth.uid()
    )
  );

-- 3. membership_benefit_types -------------------------------------------------
ALTER TABLE public.membership_benefit_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY mbt_select ON public.membership_benefit_types
  FOR SELECT TO authenticated
  USING (
    organization_id IS NULL
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_active_membership(organization_id, auth.uid())
  );

-- 4. membership_plans ---------------------------------------------------------
ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY mp_select ON public.membership_plans
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

-- 5. membership_plan_benefits -------------------------------------------------
ALTER TABLE public.membership_plan_benefits ENABLE ROW LEVEL SECURITY;
CREATE POLICY mpb_select ON public.membership_plan_benefits
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

-- 6. membership_plan_branches -------------------------------------------------
ALTER TABLE public.membership_plan_branches ENABLE ROW LEVEL SECURITY;
CREATE POLICY mpbr_select ON public.membership_plan_branches
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

-- 7. membership_subscriptions (branch-scoped) ---------------------------------
ALTER TABLE public.membership_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY subs_select ON public.membership_subscriptions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = membership_subscriptions.organization_id
        AND m.id = membership_subscriptions.member_id
        AND m.user_id = auth.uid()
    )
    OR app_security.has_permission(organization_id, 'subscriptions.view', NULL)
    OR app_security.has_permission(organization_id, 'subscriptions.view', branch_id)
  );

-- 8. subscription_benefit_snapshots -------------------------------------------
ALTER TABLE public.subscription_benefit_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY sbs_select ON public.subscription_benefit_snapshots
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      LEFT JOIN public.members m
        ON m.organization_id = s.organization_id AND m.id = s.member_id
      WHERE s.organization_id = subscription_benefit_snapshots.organization_id
        AND s.id = subscription_benefit_snapshots.subscription_id
        AND (
          m.user_id = auth.uid()
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', NULL)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', s.branch_id)
        )
    )
  );

-- 9. membership_freezes -------------------------------------------------------
ALTER TABLE public.membership_freezes ENABLE ROW LEVEL SECURITY;
CREATE POLICY mf_select ON public.membership_freezes
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'subscriptions.view', NULL)
    OR app_security.has_permission(organization_id, 'subscriptions.view', branch_id)
  );

-- 10. subscription_status_history ---------------------------------------------
ALTER TABLE public.subscription_status_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY ssh_select ON public.subscription_status_history
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.membership_subscriptions s
      WHERE s.organization_id = subscription_status_history.organization_id
        AND s.id = subscription_status_history.subscription_id
        AND (
          app_security.has_permission(s.organization_id, 'subscriptions.view', NULL)
          OR app_security.has_permission(s.organization_id, 'subscriptions.view', s.branch_id)
        )
    )
  );

-- 11. payment_methods ---------------------------------------------------------
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
CREATE POLICY pm_select ON public.payment_methods
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'payments.view')
    OR app_security.has_permission_any_scope(organization_id, 'payments.create')
  );

-- 12. payments (strict branch-scoped financial visibility) --------------------
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY pay_select ON public.payments
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'payments.view', NULL)
    OR app_security.has_permission(organization_id, 'payments.view', branch_id)
  );

-- 13. payment_refunds ---------------------------------------------------------
ALTER TABLE public.payment_refunds ENABLE ROW LEVEL SECURITY;
CREATE POLICY pr_select ON public.payment_refunds
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'payments.view', NULL)
    OR app_security.has_permission(organization_id, 'payments.view', branch_id)
  );

-- 14. membership_access_attempts ----------------------------------------------
ALTER TABLE public.membership_access_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY maa_select ON public.membership_access_attempts
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'membership_access.validate', NULL)
    OR app_security.has_permission(organization_id, 'membership_access.validate', branch_id)
    OR app_security.has_permission(organization_id, 'audit.view', NULL)
    OR app_security.has_permission(organization_id, 'audit.view', branch_id)
  );

-- 15. attendance_records ------------------------------------------------------
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY ar_select ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = attendance_records.organization_id
        AND m.id = attendance_records.member_id
        AND m.user_id = auth.uid()
    )
    OR app_security.has_permission(organization_id, 'attendance.view', NULL)
    OR app_security.has_permission(organization_id, 'attendance.view', branch_id)
  );

-- 16. notification_definitions ------------------------------------------------
ALTER TABLE public.notification_definitions ENABLE ROW LEVEL SECURITY;
CREATE POLICY nd_select ON public.notification_definitions
  FOR SELECT TO authenticated
  USING (true);

-- 17. notifications -----------------------------------------------------------
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notif_select ON public.notifications
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR recipient_user_id = auth.uid()
    OR app_security.has_permission(organization_id, 'membership_reports.view', NULL)
    OR app_security.has_permission(organization_id, 'settings.view', NULL)
  );

COMMIT;
