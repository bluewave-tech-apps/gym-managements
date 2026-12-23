-- =============================================================================
-- Migration 20261224000500: Non-Overlapping RBAC Permissions, Role Mappings,
--   Screens, Notification Definitions & Security Event Types
-- Safe to re-run (ON CONFLICT DO NOTHING). Preserves all existing codes.
-- =============================================================================

BEGIN;

-- 1. New RBAC Modules ---------------------------------------------------------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('entitlements', 'Entitlements', 'Subscription entitlements, period balances, usage ledger, and adjustments', 45),
  ('freezes', 'Subscription Freezes', 'Freeze requests, approvals, activation, and resumption workflows', 45),
  ('subscription_branch_access', 'Subscription Branch Access', 'Materialized branch access rules, overrides, and recalculation', 45),
  ('guest_passes', 'Guest Passes', 'Guest pass issuance, verification, consumption, and revocation', 47),
  ('subscription_cancellations', 'Subscription Cancellations', 'Cancellation requests, approvals, and refund coordination', 47)
ON CONFLICT (code) DO NOTHING;

-- 2. New Non-Overlapping Permissions ------------------------------------------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  -- Missing subscriptions.* capabilities
  ('subscriptions', 'subscriptions.update', 'update', 'Update draft subscriptions before confirmation', false),
  ('subscriptions', 'subscriptions.approve', 'approve', 'Approve subscriptions awaiting approval', true),
  ('subscriptions', 'subscriptions.manage_dates', 'manage_dates', 'Adjust scheduled subscription start/end dates', true),
  ('subscriptions', 'subscriptions.view_history', 'view_history', 'View full subscription timeline and status history', false),
  ('subscriptions', 'subscriptions.export', 'export', 'Export subscription reports and listings', false),

  -- Entitlements engine
  ('entitlements', 'entitlements.view', 'view', 'View subscription entitlements and balances', false),
  ('entitlements', 'entitlements.view_usage', 'view_usage', 'View entitlement usage ledger history', false),
  ('entitlements', 'entitlements.consume', 'consume', 'Consume entitlement credits', false),
  ('entitlements', 'entitlements.reserve', 'reserve', 'Reserve entitlement credits for pending operations', false),
  ('entitlements', 'entitlements.release', 'release', 'Release reserved entitlement credits', false),
  ('entitlements', 'entitlements.adjust', 'adjust', 'Request or perform manual entitlement adjustments', true),
  ('entitlements', 'entitlements.approve_adjustment', 'approve_adjustment', 'Approve manual entitlement balance adjustments', true),
  ('entitlements', 'entitlements.reverse_usage', 'reverse_usage', 'Reverse erroneous entitlement usage ledger entries', true),
  ('entitlements', 'entitlements.manage', 'manage', 'Trigger entitlement period resets and maintenance', true),

  -- Freezes workflow
  ('freezes', 'freezes.view', 'view', 'View freeze requests and freeze history', false),
  ('freezes', 'freezes.request', 'request', 'Submit subscription freeze requests', false),
  ('freezes', 'freezes.approve', 'approve', 'Approve subscription freeze requests', true),
  ('freezes', 'freezes.reject', 'reject', 'Reject subscription freeze requests', true),
  ('freezes', 'freezes.activate', 'activate', 'Activate approved freezes', true),
  ('freezes', 'freezes.cancel', 'cancel', 'Cancel pending or approved freezes', true),
  ('freezes', 'freezes.manage', 'manage', 'Manage and early-resume subscription freezes', true),

  -- Materialized branch access
  ('subscription_branch_access', 'subscription_branch_access.view', 'view', 'View subscription materialized branch access', false),
  ('subscription_branch_access', 'subscription_branch_access.manage', 'manage', 'Manage subscription branch access settings', true),
  ('subscription_branch_access', 'subscription_branch_access.override', 'override', 'Create explicit allow/deny branch access overrides', true),
  ('subscription_branch_access', 'subscription_branch_access.recalculate', 'recalculate', 'Recalculate effective branch access from policy', true),

  -- Guest passes
  ('guest_passes', 'guest_passes.view', 'view', 'View issued guest passes and usage history', false),
  ('guest_passes', 'guest_passes.create', 'create', 'Issue guest passes backed by entitlements', false),
  ('guest_passes', 'guest_passes.consume', 'consume', 'Verify and consume guest passes at entry', false),
  ('guest_passes', 'guest_passes.revoke', 'revoke', 'Revoke unused guest passes', true),
  ('guest_passes', 'guest_passes.manage', 'manage', 'Manage guest pass policies and records', true),

  -- Subscription cancellations (reuses existing payments.refund & approvals.approve)
  ('subscription_cancellations', 'subscription_cancellations.view', 'view', 'View subscription cancellation requests', false),
  ('subscription_cancellations', 'subscription_cancellations.request', 'request', 'Submit subscription cancellation requests', false),
  ('subscription_cancellations', 'subscription_cancellations.approve', 'approve', 'Approve subscription cancellation requests', true),
  ('subscription_cancellations', 'subscription_cancellations.reject', 'reject', 'Reject subscription cancellation requests', true),
  ('subscription_cancellations', 'subscription_cancellations.complete', 'complete', 'Complete approved subscription cancellations', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. New Screens --------------------------------------------------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('subscriptions', 'SCR-SUB-00', 'Subscriptions Dashboard', '/subscriptions/dashboard', 'subscriptions.view', 45),
  ('freezes', 'SCR-FRZ-01', 'Freeze Requests', '/subscriptions/freezes', 'freezes.view', 48),
  ('freezes', 'SCR-FRZ-02', 'Freeze Details', '/subscriptions/freezes/$freezeId', 'freezes.view', 48),
  ('guest_passes', 'SCR-GPS-01', 'Guest Passes', '/subscriptions/guest-passes', 'guest_passes.view', 48),
  ('subscription_cancellations', 'SCR-CAN-01', 'Cancellation Requests', '/subscriptions/cancellations', 'subscription_cancellations.view', 48),
  ('subscription_cancellations', 'SCR-CAN-02', 'Cancellation Details', '/subscriptions/cancellations/$requestId', 'subscription_cancellations.view', 48)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 4. Map permissions to existing system roles (maker-checker separated) -------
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
  ('branch_manager', 'subscriptions.update'),
  ('branch_manager', 'subscriptions.approve'),
  ('branch_manager', 'subscriptions.manage_dates'),
  ('branch_manager', 'subscriptions.view_history'),
  ('branch_manager', 'subscriptions.export'),
  ('branch_manager', 'entitlements.view'),
  ('branch_manager', 'entitlements.view_usage'),
  ('branch_manager', 'entitlements.consume'),
  ('branch_manager', 'entitlements.reserve'),
  ('branch_manager', 'entitlements.release'),
  ('branch_manager', 'entitlements.adjust'),
  ('branch_manager', 'entitlements.approve_adjustment'),
  ('branch_manager', 'entitlements.reverse_usage'),
  ('branch_manager', 'freezes.view'),
  ('branch_manager', 'freezes.request'),
  ('branch_manager', 'freezes.approve'),
  ('branch_manager', 'freezes.reject'),
  ('branch_manager', 'freezes.activate'),
  ('branch_manager', 'freezes.cancel'),
  ('branch_manager', 'freezes.manage'),
  ('branch_manager', 'subscription_branch_access.view'),
  ('branch_manager', 'subscription_branch_access.override'),
  ('branch_manager', 'subscription_branch_access.recalculate'),
  ('branch_manager', 'guest_passes.view'),
  ('branch_manager', 'guest_passes.create'),
  ('branch_manager', 'guest_passes.consume'),
  ('branch_manager', 'guest_passes.revoke'),
  ('branch_manager', 'subscription_cancellations.view'),
  ('branch_manager', 'subscription_cancellations.request'),
  ('branch_manager', 'subscription_cancellations.approve'),
  ('branch_manager', 'subscription_cancellations.reject'),
  ('branch_manager', 'subscription_cancellations.complete'),

  -- receptionist (request permissions ONLY — no sensitive approvals)
  ('receptionist', 'subscriptions.update'),
  ('receptionist', 'subscriptions.view_history'),
  ('receptionist', 'entitlements.view'),
  ('receptionist', 'entitlements.view_usage'),
  ('receptionist', 'entitlements.consume'),
  ('receptionist', 'freezes.view'),
  ('receptionist', 'freezes.request'),
  ('receptionist', 'subscription_branch_access.view'),
  ('receptionist', 'guest_passes.view'),
  ('receptionist', 'guest_passes.create'),
  ('receptionist', 'guest_passes.consume'),
  ('receptionist', 'subscription_cancellations.view'),
  ('receptionist', 'subscription_cancellations.request'),

  -- attendance_staff
  ('attendance_staff', 'entitlements.view'),
  ('attendance_staff', 'subscription_branch_access.view'),
  ('attendance_staff', 'guest_passes.view'),
  ('attendance_staff', 'guest_passes.consume'),

  -- trainer (read-only entitlement visibility)
  ('trainer', 'entitlements.view'),
  ('trainer', 'subscription_branch_access.view'),

  -- accountant (financial visibility & cancellation view)
  ('accountant', 'subscriptions.view_history'),
  ('accountant', 'subscription_cancellations.view'),
  ('accountant', 'subscriptions.export'),

  -- auditor (read-only)
  ('auditor', 'subscriptions.view_history'),
  ('auditor', 'entitlements.view'),
  ('auditor', 'entitlements.view_usage'),
  ('auditor', 'freezes.view'),
  ('auditor', 'subscription_branch_access.view'),
  ('auditor', 'guest_passes.view'),
  ('auditor', 'subscription_cancellations.view')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 5. Seed missing notification definitions ------------------------------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('subscription.pending_approval', 'Subscription Pending Approval', 'in_app', 'Subscription Needs Approval', 'Subscription {{subscription_number}} is awaiting approval.'),
  ('freeze.requested', 'Freeze Requested', 'in_app', 'Freeze Request Submitted', 'Freeze request submitted for subscription {{subscription_number}} ({{start_date}} to {{end_date}}).'),
  ('freeze.approved', 'Freeze Approved', 'in_app', 'Freeze Request Approved', 'Freeze request for subscription {{subscription_number}} has been approved.'),
  ('freeze.rejected', 'Freeze Rejected', 'in_app', 'Freeze Request Rejected', 'Freeze request for subscription {{subscription_number}} was rejected: {{reason}}.'),
  ('cancellation.requested', 'Cancellation Requested', 'in_app', 'Cancellation Request Submitted', 'Cancellation request submitted for subscription {{subscription_number}}.'),
  ('cancellation.approved', 'Cancellation Approved', 'in_app', 'Cancellation Approved', 'Cancellation request for subscription {{subscription_number}} has been approved.'),
  ('cancellation.rejected', 'Cancellation Rejected', 'in_app', 'Cancellation Rejected', 'Cancellation request for subscription {{subscription_number}} was rejected: {{reason}}.'),
  ('cancellation.completed', 'Cancellation Completed', 'in_app', 'Subscription Cancelled', 'Subscription {{subscription_number}} cancellation has been completed.'),
  ('payment.refund_failed', 'Refund Failed', 'in_app', 'Refund Processing Failed', 'Refund processing failed for payment {{payment_number}}: {{reason}}.'),
  ('entitlement.low_balance', 'Entitlement Balance Low', 'in_app', 'Low Entitlement Balance', 'Remaining balance for {{entitlement_name}} on subscription {{subscription_number}} is {{remaining}}.'),
  ('guest_pass.issued', 'Guest Pass Issued', 'in_app', 'Guest Pass Issued', 'Guest pass issued for {{guest_name}} on subscription {{subscription_number}}.'),
  ('guest_pass.consumed', 'Guest Pass Consumed', 'in_app', 'Guest Pass Used', 'Guest pass for {{guest_name}} was redeemed at {{branch_name}}.')
ON CONFLICT (code) DO NOTHING;

-- 6. Seed default approval policies for existing orgs -------------------------
DO $$
DECLARE
  v_org record;
  v_approve_perm_id uuid;
  v_ent_approve_id uuid;
  v_frz_approve_id uuid;
  v_can_approve_id uuid;
BEGIN
  SELECT id INTO v_approve_perm_id FROM public.permissions WHERE code = 'approvals.approve';
  SELECT id INTO v_ent_approve_id FROM public.permissions WHERE code = 'entitlements.approve_adjustment';
  SELECT id INTO v_frz_approve_id FROM public.permissions WHERE code = 'freezes.approve';
  SELECT id INTO v_can_approve_id FROM public.permissions WHERE code = 'subscription_cancellations.approve';

  FOR v_org IN SELECT id FROM public.organizations LOOP
    IF COALESCE(v_ent_approve_id, v_approve_perm_id) IS NOT NULL THEN
      INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active)
      VALUES (v_org.id, 'entitlements.adjust', COALESCE(v_ent_approve_id, v_approve_perm_id), 1, true)
      ON CONFLICT (organization_id, action_code) DO NOTHING;
    END IF;
    IF COALESCE(v_frz_approve_id, v_approve_perm_id) IS NOT NULL THEN
      INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active)
      VALUES (v_org.id, 'freezes.approve', COALESCE(v_frz_approve_id, v_approve_perm_id), 1, true)
      ON CONFLICT (organization_id, action_code) DO NOTHING;
    END IF;
    IF COALESCE(v_can_approve_id, v_approve_perm_id) IS NOT NULL THEN
      INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active)
      VALUES (v_org.id, 'subscription_cancellations.approve', COALESCE(v_can_approve_id, v_approve_perm_id), 1, true)
      ON CONFLICT (organization_id, action_code) DO NOTHING;
    END IF;
  END LOOP;
END;
$$;

-- 7. Widen security_events.event_type CHECK -----------------------------------
ALTER TABLE public.security_events
  DROP CONSTRAINT IF EXISTS security_events_type_chk;

ALTER TABLE public.security_events
  ADD CONSTRAINT security_events_type_chk CHECK (event_type IN (
    'login_failed',
    'login_succeeded',
    'suspicious_auth',
    'unauthorized_access',
    'permission_denied',
    'account_suspended',
    'account_reactivated',
    'org_suspended',
    'invitation_created',
    'invitation_revoked',
    'invitation_abuse',
    'role_assigned',
    'role_revoked',
    'role_modified',
    'override_changed',
    'privilege_escalation_attempt',
    'self_approval_attempt',
    'mfa_enrolled',
    'mfa_disabled',
    'mfa_challenge_failed',
    'password_changed',
    'password_reset',
    'admin_security_op',
    'qr_credential_revoked',
    'qr_credential_issued',
    'forged_qr_attempt',
    'access_override_used',
    'payment_tamper_attempt',
    'discount_threshold_exceeded',
    'medical_profile_viewed',
    'medical_profile_updated',
    'member_duplicate_overridden',
    'member_merged',
    'member_exported',
    'member_imported',
    'member_document_downloaded',
    'entitlement_adjusted',
    'entitlement_reversed',
    'guest_pass_invalid_attempt',
    'guest_pass_replay_attempt',
    'branch_access_overridden',
    'branch_access_recalculated',
    'cancellation_approved',
    'freeze_approved'
  ));

COMMIT;
