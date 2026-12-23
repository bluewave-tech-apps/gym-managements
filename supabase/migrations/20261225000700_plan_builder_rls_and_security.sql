-- =============================================================================
-- Migration: 20261225000700_plan_builder_rls_and_security.sql
-- Purpose:
--   Enable RLS, revoke anonymous access, grant least-privilege SELECT to
--   `authenticated` (all mutations flow through validated server functions /
--   app_security workflow functions), and install non-recursive tenant + RBAC
--   policies on all 16 new Plan Builder tables.
-- Dependencies: 20261225000100..20261225000600
-- =============================================================================

BEGIN;

-- 1. Revoke all direct privileges from PUBLIC and anon on every new table
REVOKE ALL ON TABLE
  public.currencies,
  public.customer_types,
  public.membership_entitlement_categories,
  public.membership_plan_versions,
  public.membership_plan_prices,
  public.membership_plan_entitlements,
  public.membership_plan_freeze_policies,
  public.membership_plan_guest_pass_policies,
  public.membership_plan_class_policies,
  public.membership_plan_branch_access,
  public.membership_plan_customer_types,
  public.membership_plan_restrictions,
  public.membership_plan_sales_channels,
  public.membership_plan_approval_requests,
  public.membership_plan_approval_logs,
  public.membership_plan_publications,
  public.membership_plan_audit_logs
FROM PUBLIC, anon;

-- Grant SELECT-only to authenticated (mutations strictly via server/service-role or app_security RPCs)
GRANT SELECT ON TABLE
  public.currencies,
  public.customer_types,
  public.membership_entitlement_categories,
  public.membership_plan_versions,
  public.membership_plan_prices,
  public.membership_plan_entitlements,
  public.membership_plan_freeze_policies,
  public.membership_plan_guest_pass_policies,
  public.membership_plan_class_policies,
  public.membership_plan_branch_access,
  public.membership_plan_customer_types,
  public.membership_plan_restrictions,
  public.membership_plan_sales_channels,
  public.membership_plan_approval_requests,
  public.membership_plan_approval_logs,
  public.membership_plan_publications,
  public.membership_plan_audit_logs
TO authenticated;

-- 2. Enable RLS on all new tables
ALTER TABLE public.currencies                          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_types                      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_entitlement_categories   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_versions            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_prices              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_entitlements        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_freeze_policies     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_guest_pass_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_class_policies      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_branch_access       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_customer_types      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_restrictions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_sales_channels      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_approval_requests   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_approval_logs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_publications        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plan_audit_logs          ENABLE ROW LEVEL SECURITY;

-- 3. Reference / hybrid catalog SELECT policies
CREATE POLICY currencies_select ON public.currencies
  FOR SELECT TO authenticated
  USING (is_active = true OR app_security.is_platform_admin(auth.uid()));

CREATE POLICY customer_types_select ON public.customer_types
  FOR SELECT TO authenticated
  USING (
    organization_id IS NULL
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_active_membership(organization_id, auth.uid())
  );

CREATE POLICY mec_select ON public.membership_entitlement_categories
  FOR SELECT TO authenticated
  USING (
    organization_id IS NULL
    OR app_security.is_platform_admin(auth.uid())
    OR app_security.has_active_membership(organization_id, auth.uid())
  );

-- 4. Plan versions & version-scoped child tables (tenant isolation + membership_plans.view)
CREATE POLICY mpv_select ON public.membership_plan_versions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_versions')
  );

CREATE POLICY mpp_select ON public.membership_plan_prices
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpe_select ON public.membership_plan_entitlements
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpfp_select ON public.membership_plan_freeze_policies
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpgpp_select ON public.membership_plan_guest_pass_policies
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpcp_select ON public.membership_plan_class_policies
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpba_select ON public.membership_plan_branch_access
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpct_select ON public.membership_plan_customer_types
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpr_select ON public.membership_plan_restrictions
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

CREATE POLICY mpsc_select ON public.membership_plan_sales_channels
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view')
  );

-- 5. Approval, publication & audit tables (stricter permission scopes)
CREATE POLICY mpar_select ON public.membership_plan_approval_requests
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_history')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.approve')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.reject')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.submit_for_approval')
  );

CREATE POLICY mpal_select ON public.membership_plan_approval_logs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_history')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.approve')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_audit')
  );

CREATE POLICY mppub_select ON public.membership_plan_publications
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_history')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_versions')
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_audit')
  );

CREATE POLICY mpaud_select ON public.membership_plan_audit_logs
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_plans.view_audit')
  );

COMMIT;
