-- =============================================================================
-- Migration 0027: QR Attendance RBAC Catalog Extensions & Updated RLS Policies
-- Additive & idempotent. Preserves all existing permissions & roles.
-- =============================================================================

BEGIN;

-- 1. Add qr_credentials module alongside existing membership_access -----------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('qr_credentials', 'QR Credentials', 'Static and dynamic member QR credential lifecycle', 48)
ON CONFLICT (code) DO NOTHING;

-- 2. Seed additional suggested permissions (zero deprecation of existing) -----
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  ('attendance', 'attendance.view_own_branch', 'view_own_branch', 'View attendance records for assigned branches only', false),
  ('attendance', 'attendance.view_all_branches', 'view_all_branches', 'View attendance records across all branches', false),
  ('attendance', 'attendance.scan_qr', 'scan_qr', 'Scan QR credentials at entrance or exit', false),
  ('attendance', 'attendance.checkin', 'checkin', 'Create attendance check-in records', false),
  ('attendance', 'attendance.checkout', 'checkout', 'Close open attendance sessions via check-out', false),
  ('attendance', 'attendance.manual_checkin', 'manual_checkin', 'Perform manual member check-in without QR scan', true),
  ('attendance', 'attendance.manual_checkout', 'manual_checkout', 'Perform manual check-out on open sessions', true),
  ('attendance', 'attendance.edit', 'edit', 'Correct or edit attendance record timestamps', true),
  ('attendance', 'attendance.cancel', 'cancel', 'Soft-cancel attendance records with mandatory reason', true),
  ('attendance', 'attendance.export', 'export', 'Export attendance logs and reports to CSV/Excel', true),
  ('attendance', 'attendance.view_reports', 'view_reports', 'View attendance analytics and reporting dashboards', false),
  ('attendance', 'attendance.manage_settings', 'manage_settings', 'Configure attendance and QR access policies', true),
  ('attendance', 'attendance.manage_devices', 'manage_devices', 'Register and manage scanner devices and access points', true),
  ('attendance', 'attendance.view_scan_attempts', 'view_scan_attempts', 'View accepted and rejected scan attempt logs', true),

  ('qr_credentials', 'qr_credentials.view', 'view', 'View member QR credential metadata and lifecycle', false),
  ('qr_credentials', 'qr_credentials.generate', 'generate', 'Generate static or dynamic member QR credentials', true),
  ('qr_credentials', 'qr_credentials.revoke', 'revoke', 'Revoke active member QR credentials', true),
  ('qr_credentials', 'qr_credentials.regenerate', 'regenerate', 'Regenerate and rotate member QR credentials', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Grant least-privilege role-permission mappings ---------------------------
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code IN ('platform_super_admin', 'org_owner')
  AND r.is_system = true AND r.organization_id IS NULL
  AND p.is_active = true
  AND (p.code LIKE 'attendance.%' OR p.code LIKE 'qr_credentials.%')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_admin'
  AND r.is_system = true AND r.organization_id IS NULL
  AND p.is_active = true
  AND (p.code LIKE 'attendance.%' OR p.code LIKE 'qr_credentials.%')
ON CONFLICT DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- branch_manager
  ('branch_manager', 'attendance.view_own_branch'),
  ('branch_manager', 'attendance.scan_qr'),
  ('branch_manager', 'attendance.checkin'),
  ('branch_manager', 'attendance.checkout'),
  ('branch_manager', 'attendance.manual_checkin'),
  ('branch_manager', 'attendance.manual_checkout'),
  ('branch_manager', 'attendance.edit'),
  ('branch_manager', 'attendance.cancel'),
  ('branch_manager', 'attendance.export'),
  ('branch_manager', 'attendance.view_reports'),
  ('branch_manager', 'attendance.manage_devices'),
  ('branch_manager', 'attendance.view_scan_attempts'),
  ('branch_manager', 'qr_credentials.view'),
  ('branch_manager', 'qr_credentials.generate'),
  ('branch_manager', 'qr_credentials.revoke'),
  ('branch_manager', 'qr_credentials.regenerate'),

  -- operations_manager
  ('operations_manager', 'attendance.view_all_branches'),
  ('operations_manager', 'attendance.view_reports'),
  ('operations_manager', 'attendance.export'),
  ('operations_manager', 'attendance.view_scan_attempts'),
  ('operations_manager', 'attendance.manage_devices'),
  ('operations_manager', 'attendance.manage_settings'),

  -- receptionist (branch-scoped front-desk; cannot cancel, edit, or manage settings)
  ('receptionist', 'attendance.view_own_branch'),
  ('receptionist', 'attendance.scan_qr'),
  ('receptionist', 'attendance.checkin'),
  ('receptionist', 'attendance.checkout'),
  ('receptionist', 'attendance.manual_checkin'),
  ('receptionist', 'attendance.manual_checkout'),
  ('receptionist', 'qr_credentials.view'),
  ('receptionist', 'qr_credentials.generate'),
  ('receptionist', 'qr_credentials.regenerate'),

  -- attendance_staff (scanner & attendance supervisor-light)
  ('attendance_staff', 'attendance.view_own_branch'),
  ('attendance_staff', 'attendance.scan_qr'),
  ('attendance_staff', 'attendance.checkin'),
  ('attendance_staff', 'attendance.checkout'),
  ('attendance_staff', 'attendance.view_reports'),
  ('attendance_staff', 'attendance.view_scan_attempts'),
  ('attendance_staff', 'qr_credentials.view'),

  -- security_officer
  ('security_officer', 'attendance.view_all_branches'),
  ('security_officer', 'attendance.view_scan_attempts'),
  ('security_officer', 'attendance.manage_devices'),
  ('security_officer', 'qr_credentials.view'),
  ('security_officer', 'qr_credentials.revoke'),

  -- auditor (read-only)
  ('auditor', 'attendance.view_all_branches'),
  ('auditor', 'attendance.view_reports'),
  ('auditor', 'attendance.view_scan_attempts'),
  ('auditor', 'qr_credentials.view'),

  -- trainer (view own branch attendance)
  ('trainer', 'attendance.view_own_branch')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 4. Update RLS policies to honor BOTH legacy and newly added permission codes
DROP POLICY IF EXISTS ar_select ON public.attendance_records;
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
    OR app_security.has_permission(organization_id, 'attendance.view_all_branches', NULL)
    OR app_security.has_permission(organization_id, 'attendance.view_own_branch', branch_id)
  );

DROP POLICY IF EXISTS maa_select ON public.membership_access_attempts;
CREATE POLICY maa_select ON public.membership_access_attempts
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'membership_access.validate', NULL)
    OR app_security.has_permission(organization_id, 'membership_access.validate', branch_id)
    OR app_security.has_permission(organization_id, 'membership_access.view_logs', NULL)
    OR app_security.has_permission(organization_id, 'membership_access.view_logs', branch_id)
    OR app_security.has_permission(organization_id, 'attendance.view_scan_attempts', NULL)
    OR app_security.has_permission(organization_id, 'attendance.view_scan_attempts', branch_id)
    OR app_security.has_permission(organization_id, 'audit.view', NULL)
    OR app_security.has_permission(organization_id, 'audit.view', branch_id)
  );

DROP POLICY IF EXISTS mc_select ON public.member_credentials;
CREATE POLICY mc_select ON public.member_credentials
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'membership_access.credentials.manage')
    OR app_security.has_permission_any_scope(organization_id, 'qr_credentials.view')
    OR app_security.has_permission_any_scope(organization_id, 'qr_credentials.generate')
    OR EXISTS (
      SELECT 1 FROM public.members m
      WHERE m.organization_id = member_credentials.organization_id
        AND m.id = member_credentials.member_id
        AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS access_devices_select ON public.access_devices;
CREATE POLICY access_devices_select ON public.access_devices
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'membership_access.manage_devices', NULL)
    OR app_security.has_permission(organization_id, 'membership_access.manage_devices', branch_id)
    OR app_security.has_permission(organization_id, 'attendance.manage_devices', NULL)
    OR app_security.has_permission(organization_id, 'attendance.manage_devices', branch_id)
    OR app_security.has_permission(organization_id, 'attendance.scan_qr', branch_id)
    OR app_security.has_permission(organization_id, 'membership_access.validate', branch_id)
  );

DROP POLICY IF EXISTS access_points_select ON public.access_points;
CREATE POLICY access_points_select ON public.access_points
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'membership_access.manage_devices', NULL)
    OR app_security.has_permission(organization_id, 'membership_access.manage_devices', branch_id)
    OR app_security.has_permission(organization_id, 'attendance.manage_devices', NULL)
    OR app_security.has_permission(organization_id, 'attendance.manage_devices', branch_id)
    OR app_security.has_permission(organization_id, 'attendance.scan_qr', branch_id)
    OR app_security.has_permission(organization_id, 'membership_access.validate', branch_id)
  );

DROP POLICY IF EXISTS access_policies_select ON public.access_policies;
CREATE POLICY access_policies_select ON public.access_policies
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission_any_scope(organization_id, 'settings.view')
    OR app_security.has_permission_any_scope(organization_id, 'settings.manage')
    OR app_security.has_permission_any_scope(organization_id, 'attendance.manage_settings')
    OR app_security.has_permission_any_scope(organization_id, 'membership_access.view_logs')
    OR app_security.has_permission_any_scope(organization_id, 'attendance.view_scan_attempts')
  );

DROP POLICY IF EXISTS attendance_corrections_select ON public.attendance_corrections;
CREATE POLICY attendance_corrections_select ON public.attendance_corrections
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'attendance.correct', NULL)
    OR app_security.has_permission(organization_id, 'attendance.correct', branch_id)
    OR app_security.has_permission(organization_id, 'attendance.edit', NULL)
    OR app_security.has_permission(organization_id, 'attendance.edit', branch_id)
    OR app_security.has_permission(organization_id, 'audit.view', NULL)
  );

-- 5. Ensure repeated denial notification definition exists (idempotent) -------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('access.repeated_denial', 'Repeated Access Denial Alert', 'in_app', 'Repeated Access Denials Detected', 'Member/scanner generated {{count}} denied attempts at {{branch_name}} within {{window_minutes}} minutes.')
ON CONFLICT (code) DO NOTHING;

-- 6. Ensure seeded screens accept new OR legacy permissions smoothly ----------
UPDATE public.app_screens
SET
  required_permissions = ARRAY['membership_access.validate', 'attendance.scan_qr'],
  permission_mode = 'any'
WHERE code = 'SCR-ACC-01';

UPDATE public.app_screens
SET
  required_permissions = ARRAY['membership_access.manage_devices', 'attendance.manage_devices'],
  permission_mode = 'any'
WHERE code IN ('SCR-ACC-02', 'SCR-ACC-03');

UPDATE public.app_screens
SET
  required_permissions = ARRAY['membership_access.view_logs', 'attendance.view_scan_attempts'],
  permission_mode = 'any'
WHERE code = 'SCR-ACC-04';

UPDATE public.app_screens
SET
  required_permissions = ARRAY['settings.manage', 'attendance.manage_settings'],
  permission_mode = 'any'
WHERE code = 'SCR-ACC-05';

UPDATE public.app_screens
SET
  required_permissions = ARRAY['attendance.view', 'attendance.view_own_branch', 'attendance.view_all_branches'],
  permission_mode = 'any'
WHERE code = 'SCR-ATT-01';

UPDATE public.app_screens
SET
  required_permissions = ARRAY['attendance.correct', 'attendance.edit'],
  permission_mode = 'any'
WHERE code = 'SCR-ATT-02';

COMMIT;
