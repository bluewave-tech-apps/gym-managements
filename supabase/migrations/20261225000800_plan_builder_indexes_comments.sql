-- =============================================================================
-- Migration: 20261225000800_plan_builder_indexes_comments.sql
-- Purpose:
--   Production indexes on foreign keys / hot query paths + comprehensive
--   PostgreSQL COMMENT documentation across all new tables, key columns,
--   security-sensitive functions, and triggers.
-- Dependencies: 20261225000100..20261225000700
-- =============================================================================

BEGIN;

-- 1. Indexes
CREATE INDEX IF NOT EXISTS idx_customer_types_org_active
  ON public.customer_types (organization_id, is_active);

CREATE INDEX IF NOT EXISTS idx_mec_org_active
  ON public.membership_entitlement_categories (organization_id, is_active);

CREATE INDEX IF NOT EXISTS idx_mbt_category_id
  ON public.membership_benefit_types (category_id)
  WHERE category_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mp_org_status
  ON public.membership_plans (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_mp_org_type
  ON public.membership_plans (organization_id, plan_type);

CREATE INDEX IF NOT EXISTS idx_mp_current_published_version
  ON public.membership_plans (current_published_version_id)
  WHERE current_published_version_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mpv_org_status
  ON public.membership_plan_versions (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_mpv_plan_version_desc
  ON public.membership_plan_versions (membership_plan_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_mpp_version_currency_active
  ON public.membership_plan_prices (plan_version_id, currency_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_mpp_org_currency
  ON public.membership_plan_prices (organization_id, currency_id);

CREATE INDEX IF NOT EXISTS idx_mpe_version_enabled
  ON public.membership_plan_entitlements (plan_version_id, is_enabled);

CREATE INDEX IF NOT EXISTS idx_mpe_benefit_type
  ON public.membership_plan_entitlements (benefit_type_id);

CREATE INDEX IF NOT EXISTS idx_mpba_version_branch
  ON public.membership_plan_branch_access (plan_version_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_mpba_branch_id
  ON public.membership_plan_branch_access (organization_id, branch_id);

CREATE INDEX IF NOT EXISTS idx_mpct_version_customer
  ON public.membership_plan_customer_types (plan_version_id, customer_type_id);

CREATE INDEX IF NOT EXISTS idx_mpct_customer_type
  ON public.membership_plan_customer_types (customer_type_id);

CREATE INDEX IF NOT EXISTS idx_mpsc_version_enabled
  ON public.membership_plan_sales_channels (plan_version_id, channel_code)
  WHERE is_enabled = true;

CREATE INDEX IF NOT EXISTS idx_mpar_org_pending
  ON public.membership_plan_approval_requests (organization_id, requested_at DESC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_mpar_version_id
  ON public.membership_plan_approval_requests (plan_version_id);

CREATE INDEX IF NOT EXISTS idx_mpal_request_created
  ON public.membership_plan_approval_logs (approval_request_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_mppub_plan_created
  ON public.membership_plan_publications (membership_plan_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mpaud_org_created
  ON public.membership_plan_audit_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mpaud_plan_created
  ON public.membership_plan_audit_logs (membership_plan_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ms_plan_version_id
  ON public.membership_subscriptions (plan_version_id)
  WHERE plan_version_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sps_plan_version_id
  ON public.subscription_plan_snapshots (plan_version_id)
  WHERE plan_version_id IS NOT NULL;

-- 2. Table comments
COMMENT ON TABLE public.currencies IS 'Shared ISO 4217 currency catalog used by versioned membership plan pricing.';
COMMENT ON TABLE public.customer_types IS 'Hybrid customer classification catalog (NULL organization_id for system types, org-scoped for custom types).';
COMMENT ON TABLE public.membership_entitlement_categories IS 'Normalized grouping catalog for dynamic membership entitlement definitions (membership_benefit_types).';
COMMENT ON TABLE public.membership_plans IS 'Stable identity of a membership plan. Commercial terms, pricing, entitlements, and policies live strictly in immutable membership_plan_versions.';
COMMENT ON TABLE public.membership_plan_versions IS 'Immutable, versioned snapshots of membership plan commercial terms, durations, eligibility mode, and class consumption mode.';
COMMENT ON TABLE public.membership_plan_prices IS 'Version-specific pricing records with multi-currency support, tax inclusivity, and non-overlapping active validity windows (btree_gist).';
COMMENT ON TABLE public.membership_plan_entitlements IS 'Version-specific dynamic benefits/entitlements linking a plan version to membership_benefit_types with reset, carry-forward, and freeze behavior.';
COMMENT ON TABLE public.membership_plan_freeze_policies IS 'Version-specific freeze rules (enabled toggle, count limits, min/single/total duration bounds, approval flag, optional fee).';
COMMENT ON TABLE public.membership_plan_guest_pass_policies IS 'Version-specific guest pass entitlement rules and restrictions.';
COMMENT ON TABLE public.membership_plan_class_policies IS 'Version-specific group class consumption mode (booking_based, attendance_based, or both) and booking caps.';
COMMENT ON TABLE public.membership_plan_branch_access IS 'Version-specific branch access and sales rules (allow or exclude) evaluated alongside membership_settings.multi_branch_access_mode.';
COMMENT ON TABLE public.membership_plan_customer_types IS 'Allowed customer types when membership_plan_versions.customer_eligibility_mode = ''selected''.';
COMMENT ON TABLE public.membership_plan_restrictions IS 'Version-specific typed eligibility and sales restrictions (age range, gender, active subscription cap, new members only, purchase window).';
COMMENT ON TABLE public.membership_plan_sales_channels IS 'Version-specific sales channel availability (front_desk, online, mobile_app, corporate_portal, partner_api).';
COMMENT ON TABLE public.membership_plan_approval_requests IS 'Dedicated approval requests for plan versions submitted for maker-checker review; snapshots approval setting at submission time.';
COMMENT ON TABLE public.membership_plan_approval_logs IS 'Append-only immutable history of plan approval submissions, comments, approvals, and rejections.';
COMMENT ON TABLE public.membership_plan_publications IS 'Append-only immutable history of plan version publish, unpublish, and supersede events.';
COMMENT ON TABLE public.membership_plan_audit_logs IS 'Append-only immutable audit log capturing plan builder changes and lifecycle events; major events mirror to public.audit_logs.';

-- 3. Key column comments
COMMENT ON COLUMN public.branches.is_main_branch IS 'Marks the primary/headquarters branch for an organization (at most one active main branch per org).';
COMMENT ON COLUMN public.membership_settings.require_membership_plan_approval IS 'When true, plan versions must be submitted and approved by a different user before publishing. Changing this does not auto-approve existing pending requests.';
COMMENT ON COLUMN public.membership_plans.current_published_version_id IS 'Points to the currently active published version sold for new subscriptions. Historical subscriptions keep their original plan_version_id.';
COMMENT ON COLUMN public.membership_plan_versions.class_consumption_mode IS 'Controls when class entitlements deduct: booking_based, attendance_based, or both (deduplicated via idempotency keys).';
COMMENT ON COLUMN public.membership_plan_versions.customer_eligibility_mode IS 'all = eligible for every customer type; selected = restricted to rows in membership_plan_customer_types.';
COMMENT ON COLUMN public.membership_plan_approval_requests.require_approval_snapshot IS 'Captures membership_settings.require_membership_plan_approval at submission time so later setting changes never rewrite pending requests.';
COMMENT ON COLUMN public.membership_subscriptions.plan_version_id IS 'Exact immutable plan version purchased for this subscription, ensuring historical terms and sequential renewals remain accurate.';

-- 4. Security-sensitive function comments
COMMENT ON FUNCTION app_security.guard_plan_version_immutable() IS 'Blocks in-place modification or deletion of published, superseded, or archived plan versions and blocks commercial edits while pending approval.';
COMMENT ON FUNCTION app_security.guard_plan_version_child_immutable() IS 'Blocks INSERT/UPDATE/DELETE on child pricing, entitlement, and policy rows whenever the parent plan version is locked.';
COMMENT ON FUNCTION app_security.publish_plan_version(uuid, uuid, uuid, text) IS 'Atomically validates readiness, enforces approval policy and pending-request guards, supersedes any previous published version, and records publication + audit entries.';
COMMENT ON FUNCTION app_security.decide_plan_approval_request(uuid, uuid, text, uuid, text) IS 'Enforces maker-checker separation (requester cannot decide own request) and records immutable approval decision logs.';
COMMENT ON FUNCTION app_security.evaluate_plan_branch_access(uuid, uuid, uuid, uuid) IS 'Evaluates branch access combining organization-wide multi_branch_access_mode with plan version branch_availability_mode and explicit allow/exclude rules.';

COMMIT;
