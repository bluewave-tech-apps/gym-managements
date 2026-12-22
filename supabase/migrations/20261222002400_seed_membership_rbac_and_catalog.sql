-- =============================================================================
-- Migration 0024: Idempotent Seed — Membership RBAC, Roles, Catalog & Defaults
-- Safe to re-run (ON CONFLICT DO NOTHING). Preserves admin customizations.
-- =============================================================================

BEGIN;

-- 1. Six new modules ----------------------------------------------------------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('membership_plans', 'Membership Plans', 'Configurable plans, pricing, and dynamic benefits', 42),
  ('subscriptions', 'Subscriptions', 'Member subscriptions, renewals, freezes, and status history', 44),
  ('payments', 'Payments', 'Full payments, verification, receipts, and refunds', 46),
  ('membership_access', 'Membership Access', 'QR credentials and centralized access validation', 48),
  ('attendance', 'Attendance', 'Check-in/check-out records and daily attendance reports', 49),
  ('membership_reports', 'Membership Reports', 'Operational, financial, and expiring subscription reports', 55)
ON CONFLICT (code) DO NOTHING;

-- 2. Twenty-six new permissions -----------------------------------------------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  ('members', 'members.block', 'block', 'Block or unblock members', true),
  ('members', 'members.archive', 'archive', 'Archive member records', true),

  ('membership_plans', 'membership_plans.view', 'view', 'View membership plans and benefit types', false),
  ('membership_plans', 'membership_plans.create', 'create', 'Create membership plans and benefit types', false),
  ('membership_plans', 'membership_plans.update', 'update', 'Update membership plans and benefit configs', false),
  ('membership_plans', 'membership_plans.delete', 'delete', 'Deactivate or archive membership plans', true),

  ('subscriptions', 'subscriptions.view', 'view', 'View subscriptions and history', false),
  ('subscriptions', 'subscriptions.create', 'create', 'Create new member subscriptions', false),
  ('subscriptions', 'subscriptions.activate', 'activate', 'Trigger or manage subscription activation', true),
  ('subscriptions', 'subscriptions.renew', 'renew', 'Renew existing subscriptions', false),
  ('subscriptions', 'subscriptions.freeze', 'freeze', 'Freeze or early-resume subscriptions', true),
  ('subscriptions', 'subscriptions.cancel', 'cancel', 'Cancel subscriptions', true),
  ('subscriptions', 'subscriptions.suspend', 'suspend', 'Suspend or reinstate subscriptions', true),
  ('subscriptions', 'subscriptions.discount', 'discount', 'Apply manual discounts to subscriptions', true),

  ('payments', 'payments.view', 'view', 'View payment records and receipts', false),
  ('payments', 'payments.create', 'create', 'Record full subscription payments', false),
  ('payments', 'payments.verify', 'verify', 'Verify pending payments (bank transfer, InstaPay)', true),
  ('payments', 'payments.refund', 'refund', 'Request or process payment refunds', true),

  ('membership_access', 'membership_access.validate', 'validate', 'Scan QR or search member and validate access', false),
  ('membership_access', 'membership_access.override', 'override', 'Perform emergency access override with reason', true),
  ('membership_access', 'membership_access.credentials.manage', 'manage', 'Issue, regenerate, or revoke member QR credentials', true),

  ('attendance', 'attendance.view', 'view', 'View attendance records and history', false),
  ('attendance', 'attendance.check_in', 'check_in', 'Record member check-in after access allowed', false),
  ('attendance', 'attendance.check_out', 'check_out', 'Record member check-out', false),
  ('attendance', 'attendance.reports', 'reports', 'View daily and summary attendance reports', false),

  ('membership_reports', 'membership_reports.view', 'view', 'View membership lifecycle and operational reports', false)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Twelve new screens -------------------------------------------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('members', 'SCR-MEM-03', 'Member Profile', '/members/$memberId', 'members.view', 42),

  ('membership_plans', 'SCR-PLN-01', 'Membership Plans', '/membership-plans', 'membership_plans.view', 43),
  ('membership_plans', 'SCR-PLN-02', 'Create Plan', '/membership-plans/new', 'membership_plans.create', 44),
  ('membership_plans', 'SCR-PLN-03', 'Plan Details', '/membership-plans/$planId', 'membership_plans.view', 45),

  ('subscriptions', 'SCR-SUB-01', 'Subscriptions', '/subscriptions', 'subscriptions.view', 46),
  ('subscriptions', 'SCR-SUB-02', 'Create Subscription', '/subscriptions/new', 'subscriptions.create', 47),
  ('subscriptions', 'SCR-SUB-03', 'Subscription Details', '/subscriptions/$subscriptionId', 'subscriptions.view', 48),

  ('payments', 'SCR-PAY-01', 'Payments', '/payments', 'payments.view', 49),
  ('payments', 'SCR-PAY-02', 'Payment Details', '/payments/$paymentId', 'payments.view', 50),

  ('membership_access', 'SCR-ACC-01', 'Access Scanner', '/access', 'membership_access.validate', 51),
  ('attendance', 'SCR-ATT-01', 'Attendance', '/attendance', 'attendance.view', 52),
  ('membership_reports', 'SCR-RPT-01', 'Membership Reports', '/reports/memberships', 'membership_reports.view', 55)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 4. Two new system roles (Q3: A) ---------------------------------------------
INSERT INTO public.roles (organization_id, code, name, description, role_type, is_system, is_assignable) VALUES
  (NULL, 'accountant', 'Accountant', 'Financial records, payment verification, refunds, and financial reports', 'system', true, true),
  (NULL, 'attendance_staff', 'Attendance Staff', 'Front-desk QR validation, check-in, check-out, and attendance reports', 'system', true, true)
ON CONFLICT (code) WHERE organization_id IS NULL DO NOTHING;

-- 5. Least-privilege role-permission grants -----------------------------------
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_owner' AND r.is_system = true AND r.organization_id IS NULL AND p.is_active = true
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_admin' AND r.is_system = true AND r.organization_id IS NULL AND p.is_active = true
  AND p.code <> 'security.manage'
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- branch_manager
  ('branch_manager', 'members.block'),
  ('branch_manager', 'members.archive'),
  ('branch_manager', 'membership_plans.view'),
  ('branch_manager', 'subscriptions.view'),
  ('branch_manager', 'subscriptions.create'),
  ('branch_manager', 'subscriptions.activate'),
  ('branch_manager', 'subscriptions.renew'),
  ('branch_manager', 'subscriptions.freeze'),
  ('branch_manager', 'subscriptions.cancel'),
  ('branch_manager', 'subscriptions.suspend'),
  ('branch_manager', 'subscriptions.discount'),
  ('branch_manager', 'payments.view'),
  ('branch_manager', 'payments.create'),
  ('branch_manager', 'payments.verify'),
  ('branch_manager', 'membership_access.validate'),
  ('branch_manager', 'membership_access.override'),
  ('branch_manager', 'membership_access.credentials.manage'),
  ('branch_manager', 'attendance.view'),
  ('branch_manager', 'attendance.check_in'),
  ('branch_manager', 'attendance.check_out'),
  ('branch_manager', 'attendance.reports'),
  ('branch_manager', 'membership_reports.view'),

  -- receptionist
  ('receptionist', 'membership_plans.view'),
  ('receptionist', 'subscriptions.view'),
  ('receptionist', 'subscriptions.create'),
  ('receptionist', 'subscriptions.renew'),
  ('receptionist', 'payments.view'),
  ('receptionist', 'payments.create'),
  ('receptionist', 'membership_access.validate'),
  ('receptionist', 'membership_access.credentials.manage'),
  ('receptionist', 'attendance.view'),
  ('receptionist', 'attendance.check_in'),
  ('receptionist', 'attendance.check_out'),

  -- accountant
  ('accountant', 'organization.view'),
  ('accountant', 'branches.view'),
  ('accountant', 'members.view'),
  ('accountant', 'membership_plans.view'),
  ('accountant', 'subscriptions.view'),
  ('accountant', 'payments.view'),
  ('accountant', 'payments.verify'),
  ('accountant', 'payments.refund'),
  ('accountant', 'approvals.view'),
  ('accountant', 'approvals.request'),
  ('accountant', 'membership_reports.view'),

  -- attendance_staff
  ('attendance_staff', 'organization.view'),
  ('attendance_staff', 'branches.view'),
  ('attendance_staff', 'members.view'),
  ('attendance_staff', 'subscriptions.view'),
  ('attendance_staff', 'membership_access.validate'),
  ('attendance_staff', 'attendance.view'),
  ('attendance_staff', 'attendance.check_in'),
  ('attendance_staff', 'attendance.check_out'),
  ('attendance_staff', 'attendance.reports'),

  -- trainer (no payments, no plans admin, no overrides)
  ('trainer', 'membership_plans.view'),
  ('trainer', 'subscriptions.view'),
  ('trainer', 'attendance.view'),

  -- auditor (read-only)
  ('auditor', 'membership_plans.view'),
  ('auditor', 'subscriptions.view'),
  ('auditor', 'payments.view'),
  ('auditor', 'attendance.view'),
  ('auditor', 'attendance.reports'),
  ('auditor', 'membership_reports.view')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 6. Nine system benefit types ------------------------------------------------
INSERT INTO public.membership_benefit_types (organization_id, code, name, description, value_type, unit_label, is_system, sort_order) VALUES
  (NULL, 'guest_passes', 'Guest Passes', 'Number of complimentary guest passes per subscription', 'integer', 'passes', true, 10),
  (NULL, 'freeze_days', 'Freeze Days Allowance', 'Maximum cumulative freeze days allowed', 'integer', 'days', true, 20),
  (NULL, 'freeze_count', 'Freeze Count Allowance', 'Maximum number of freeze periods allowed', 'integer', 'freezes', true, 30),
  (NULL, 'daily_visit_limit', 'Daily Visit Limit', 'Maximum check-ins permitted per branch-local day (0 = unlimited)', 'integer', 'visits', true, 40),
  (NULL, 'branch_access', 'Branch Access Scope', 'Allowed branch access list for multi-branch plans', 'branch_list', 'branches', true, 50),
  (NULL, 'group_class_access', 'Group Classes', 'Access to group fitness classes', 'boolean', NULL, true, 60),
  (NULL, 'training_access', 'Gym Floor Training', 'Standard gym floor and equipment access', 'boolean', NULL, true, 70),
  (NULL, 'personal_training_access', 'Personal Training Access', 'Eligibility for personal training sessions', 'boolean', NULL, true, 80),
  (NULL, 'personal_training_sessions', 'Personal Training Sessions', 'Number of included PT sessions', 'integer', 'sessions', true, 90)
ON CONFLICT (code) WHERE organization_id IS NULL DO NOTHING;

-- 7. Ten lifecycle notification definitions -----------------------------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('subscription.activated', 'Subscription Activated', 'in_app', 'Membership Active', 'Subscription {{subscription_number}} is now active until {{end_date}}.'),
  ('subscription.scheduled', 'Subscription Scheduled', 'in_app', 'Membership Scheduled', 'Subscription {{subscription_number}} is scheduled to start on {{start_date}}.'),
  ('subscription.expiring_soon', 'Subscription Expiring Soon', 'in_app', 'Membership Expiring Soon', 'Subscription {{subscription_number}} expires on {{end_date}} ({{days_remaining}} days left).'),
  ('subscription.expired', 'Subscription Expired', 'in_app', 'Membership Expired', 'Subscription {{subscription_number}} expired on {{end_date}}.'),
  ('subscription.frozen', 'Subscription Frozen', 'in_app', 'Membership Frozen', 'Subscription {{subscription_number}} is frozen until {{freeze_end_date}}.'),
  ('subscription.freeze_ended', 'Subscription Freeze Ended', 'in_app', 'Membership Resumed', 'Subscription {{subscription_number}} has resumed active status.'),
  ('subscription.renewed', 'Subscription Renewed', 'in_app', 'Membership Renewed', 'Renewal subscription {{subscription_number}} has been created.'),
  ('payment.completed', 'Payment Completed', 'in_app', 'Payment Received', 'Payment {{payment_number}} of {{amount}} {{currency_code}} has been completed.'),
  ('payment.failed', 'Payment Failed', 'in_app', 'Payment Rejected', 'Payment {{payment_number}} could not be verified: {{reason}}.'),
  ('payment.refunded', 'Payment Refunded', 'in_app', 'Payment Refunded', 'Refund {{refund_number}} of {{amount}} {{currency_code}} has been processed.')
ON CONFLICT (code) DO NOTHING;

-- 8. Org defaults bootstrap helper (safe to call on any new or existing org) --
CREATE OR REPLACE FUNCTION app_security.bootstrap_org_membership_defaults(p_org_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_approve_perm_id uuid;
BEGIN
  INSERT INTO public.membership_settings (organization_id)
  VALUES (p_org_id)
  ON CONFLICT (organization_id) DO NOTHING;

  INSERT INTO public.payment_methods (organization_id, code, name, requires_verification, requires_reference, sort_order) VALUES
    (p_org_id, 'cash', 'Cash', false, false, 10),
    (p_org_id, 'card', 'Card (POS)', false, true, 20),
    (p_org_id, 'bank_transfer', 'Bank Transfer', true, true, 30),
    (p_org_id, 'instapay', 'InstaPay', true, true, 40)
  ON CONFLICT (organization_id, code) DO NOTHING;

  SELECT id INTO v_approve_perm_id FROM public.permissions WHERE code = 'approvals.approve';

  IF v_approve_perm_id IS NOT NULL THEN
    INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active) VALUES
      (p_org_id, 'payments.refund', v_approve_perm_id, 1, true),
      (p_org_id, 'subscriptions.discount', v_approve_perm_id, 1, true),
      (p_org_id, 'membership_access.override', v_approve_perm_id, 1, false)
    ON CONFLICT (organization_id, action_code) DO NOTHING;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_security.bootstrap_org_membership_defaults(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.bootstrap_org_membership_defaults(uuid) TO service_role, postgres;

-- Bootstrap defaults for all existing organizations idempotently
SELECT app_security.bootstrap_org_membership_defaults(id) FROM public.organizations;

COMMIT;
