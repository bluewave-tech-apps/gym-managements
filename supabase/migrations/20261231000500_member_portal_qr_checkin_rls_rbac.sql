-- =============================================================================
-- Migration 20261231000500: Member Portal & Smart QR Check-in RBAC & RLS
-- - Enables RLS on all 5 new tables with strict least-privilege grants.
-- - `self_checkin_challenges` is strictly server-only (no authenticated SELECT).
-- - All writes happen through validated server-authoritative Prisma transactions.
-- - Registers `member_portal` module, permissions, screens, role grants,
--   notification definitions, and additive member self-read RLS policies.
-- =============================================================================

BEGIN;

-- 1. Enable RLS + revoke untrusted writes -------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'branch_qr_codes',
    'self_checkin_attempts',
    'self_checkin_requests',
    'member_portal_preferences'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', v_tbl);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM authenticated', v_tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role, postgres', v_tbl);
  END LOOP;
END $$;

-- Strictly server-only table (zero client read/write access)
ALTER TABLE public.self_checkin_challenges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.self_checkin_challenges FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.self_checkin_challenges TO service_role, postgres;

-- 2. RBAC Module --------------------------------------------------------------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('member_portal', 'Member Portal', 'Member digital self-service portal and device-free smart QR check-in', 94)
ON CONFLICT (code) DO NOTHING;

-- 3. Granular Permissions -----------------------------------------------------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  -- Member self-service permissions
  ('member_portal', 'member_portal.view', 'view', 'Access the Member Digital Gym Portal home dashboard', false),
  ('member_portal', 'member_portal.subscription.view', 'subscription_view', 'View own membership subscription details and entitlements', false),
  ('member_portal', 'member_portal.payments.view', 'payments_view', 'View own payment history, invoices, and receipts', false),
  ('member_portal', 'member_portal.attendance.view', 'attendance_view', 'View own attendance history and visit statistics', false),
  ('member_portal', 'member_portal.self_check_in', 'self_check_in', 'Perform device-free branch QR self check-in and check-out', false),
  ('member_portal', 'member_portal.classes.view', 'classes_view', 'Discover classes and view class schedules', false),
  ('member_portal', 'member_portal.classes.book', 'classes_book', 'Book available class sessions and join waitlists', false),
  ('member_portal', 'member_portal.classes.cancel_booking', 'classes_cancel_booking', 'Cancel own class bookings within cancellation policy', false),
  ('member_portal', 'member_portal.notifications.manage', 'notifications_manage', 'Read own notifications and manage preferences', false),

  -- Administrative branch QR & self check-in permissions
  ('attendance', 'branch_qr.view', 'branch_qr_view', 'View printable branch entrance QR codes and status', false),
  ('attendance', 'branch_qr.generate', 'branch_qr_generate', 'Generate permanent printable QR codes for branches', true),
  ('attendance', 'branch_qr.regenerate', 'branch_qr_regenerate', 'Regenerate or revoke branch entrance QR codes', true),
  ('attendance', 'branch_checkin_settings.view', 'branch_checkin_settings_view', 'View branch self-check-in verification and geofence settings', false),
  ('attendance', 'branch_checkin_settings.update', 'branch_checkin_settings_update', 'Update branch self-check-in mode, geofence, cooldown, and IP allowlists', true),
  ('attendance', 'attendance.self_check_in.view', 'self_check_in_view', 'View self-check-in activity dashboard and pending review queue', false),
  ('attendance', 'attendance.self_check_in.review', 'self_check_in_review', 'Approve or reject pending GPS-fallback self-check-in requests', true),
  ('attendance', 'attendance.self_check_in.audit', 'self_check_in_audit', 'Audit self-check-in verification logs and attendance history', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 4. Registered Screens -------------------------------------------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('attendance', 'SCR-BQR-01', 'Branch QR Management', '/access/branch-qr', 'branch_qr.view', 56),
  ('attendance', 'SCR-SCI-01', 'Self Check-in Activity', '/access/self-check-in', 'attendance.self_check_in.view', 57),
  ('attendance', 'SCR-SCI-02', 'Self Check-in Logs', '/access/self-check-in/logs', 'attendance.self_check_in.audit', 58),
  ('attendance', 'SCR-ATT-03', 'Attendance Audit', '/attendance/audit', 'attendance.self_check_in.audit', 59),
  ('member_portal', 'SCR-PRT-01', 'Member Portal', '/portal', 'member_portal.view', 94)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 5. System Role Grants -------------------------------------------------------
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- Member self-service role
  ('member', 'member_portal.view'),
  ('member', 'member_portal.subscription.view'),
  ('member', 'member_portal.payments.view'),
  ('member', 'member_portal.attendance.view'),
  ('member', 'member_portal.self_check_in'),
  ('member', 'member_portal.classes.view'),
  ('member', 'member_portal.classes.book'),
  ('member', 'member_portal.classes.cancel_booking'),
  ('member', 'member_portal.notifications.manage'),

  -- Org Owner
  ('org_owner', 'member_portal.view'),
  ('org_owner', 'branch_qr.view'),
  ('org_owner', 'branch_qr.generate'),
  ('org_owner', 'branch_qr.regenerate'),
  ('org_owner', 'branch_checkin_settings.view'),
  ('org_owner', 'branch_checkin_settings.update'),
  ('org_owner', 'attendance.self_check_in.view'),
  ('org_owner', 'attendance.self_check_in.review'),
  ('org_owner', 'attendance.self_check_in.audit'),

  -- Org Admin
  ('org_admin', 'member_portal.view'),
  ('org_admin', 'branch_qr.view'),
  ('org_admin', 'branch_qr.generate'),
  ('org_admin', 'branch_qr.regenerate'),
  ('org_admin', 'branch_checkin_settings.view'),
  ('org_admin', 'branch_checkin_settings.update'),
  ('org_admin', 'attendance.self_check_in.view'),
  ('org_admin', 'attendance.self_check_in.review'),
  ('org_admin', 'attendance.self_check_in.audit'),

  -- Branch Manager
  ('branch_manager', 'branch_qr.view'),
  ('branch_manager', 'branch_qr.generate'),
  ('branch_manager', 'branch_qr.regenerate'),
  ('branch_manager', 'branch_checkin_settings.view'),
  ('branch_manager', 'branch_checkin_settings.update'),
  ('branch_manager', 'attendance.self_check_in.view'),
  ('branch_manager', 'attendance.self_check_in.review'),
  ('branch_manager', 'attendance.self_check_in.audit'),

  -- Operations Manager
  ('operations_manager', 'branch_qr.view'),
  ('operations_manager', 'branch_checkin_settings.view'),
  ('operations_manager', 'attendance.self_check_in.view'),
  ('operations_manager', 'attendance.self_check_in.review'),

  -- Receptionist
  ('receptionist', 'branch_qr.view'),
  ('receptionist', 'attendance.self_check_in.view'),
  ('receptionist', 'attendance.self_check_in.review'),

  -- Attendance Staff
  ('attendance_staff', 'branch_qr.view'),
  ('attendance_staff', 'attendance.self_check_in.view'),
  ('attendance_staff', 'attendance.self_check_in.review'),

  -- Security Officer
  ('security_officer', 'branch_qr.view'),
  ('security_officer', 'branch_checkin_settings.view'),
  ('security_officer', 'branch_checkin_settings.update'),
  ('security_officer', 'attendance.self_check_in.view'),
  ('security_officer', 'attendance.self_check_in.audit'),

  -- Auditor (read-only)
  ('auditor', 'branch_checkin_settings.view'),
  ('auditor', 'attendance.self_check_in.view'),
  ('auditor', 'attendance.self_check_in.audit')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 6. SELECT RLS Policies for New Tables ---------------------------------------
DROP POLICY IF EXISTS bqr_select ON public.branch_qr_codes;
CREATE POLICY bqr_select ON public.branch_qr_codes
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'branch_qr.view'::text, branch_id)
    OR app_security.has_permission(organization_id, 'branch_qr.view'::text, NULL::uuid)
  );

DROP POLICY IF EXISTS sca_select ON public.self_checkin_attempts;
CREATE POLICY sca_select ON public.self_checkin_attempts
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.audit'::text, branch_id)
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.audit'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.view'::text, branch_id)
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.view'::text, NULL::uuid)
  );

DROP POLICY IF EXISTS scr_select ON public.self_checkin_requests;
CREATE POLICY scr_select ON public.self_checkin_requests
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.organization_id = self_checkin_requests.organization_id
        AND m.id = self_checkin_requests.member_id
        AND m.user_id = auth.uid()
        AND m.deleted_at IS NULL
    )
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.view'::text, branch_id)
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.review'::text, branch_id)
    OR app_security.has_permission(organization_id, 'attendance.self_check_in.view'::text, NULL::uuid)
  );

DROP POLICY IF EXISTS mpp_select ON public.member_portal_preferences;
CREATE POLICY mpp_select ON public.member_portal_preferences
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.organization_id = member_portal_preferences.organization_id
        AND m.id = member_portal_preferences.member_id
        AND m.user_id = auth.uid()
        AND m.deleted_at IS NULL
    )
  );

-- 7. Additive Member Self-Read Policies on Existing Tables --------------------
DROP POLICY IF EXISTS ar_member_self_select ON public.attendance_records;
CREATE POLICY ar_member_self_select ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    app_security.has_permission(organization_id, 'member_portal.attendance.view'::text, NULL::uuid)
    AND EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.organization_id = attendance_records.organization_id
        AND m.id = attendance_records.member_id
        AND m.user_id = auth.uid()
        AND m.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS subs_member_self_select ON public.membership_subscriptions;
CREATE POLICY subs_member_self_select ON public.membership_subscriptions
  FOR SELECT TO authenticated
  USING (
    app_security.has_permission(organization_id, 'member_portal.subscription.view'::text, NULL::uuid)
    AND EXISTS (
      SELECT 1
      FROM public.members m
      WHERE m.organization_id = membership_subscriptions.organization_id
        AND m.id = membership_subscriptions.member_id
        AND m.user_id = auth.uid()
        AND m.deleted_at IS NULL
    )
  );

-- 8. Notification Definitions -------------------------------------------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('self_checkin.review_requested', 'Self Check-in Needs Reception Review', 'in_app', 'Check-in Verification Required', '{{member_name}} requested self check-in at {{branch_name}} ({{reason}}).'),
  ('self_checkin.approved', 'Self Check-in Approved', 'in_app', 'Check-in Confirmed', 'Your check-in at {{branch_name}} has been approved by reception.'),
  ('self_checkin.rejected', 'Self Check-in Rejected', 'in_app', 'Check-in Declined', 'Your check-in request at {{branch_name}} could not be approved. Please visit reception.')
ON CONFLICT (code) DO NOTHING;

COMMIT;
