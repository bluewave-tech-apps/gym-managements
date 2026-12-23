-- =============================================================================
-- Migration 20261223000400: Expanded Members RBAC Permissions, Medical Staff Role, Screens & Defaults
-- Safe to re-run (ON CONFLICT DO NOTHING).
-- =============================================================================

BEGIN;

-- 1. Seed missing members.* permissions (preserving all 9 existing ones) ------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  ('members', 'members.view_all', 'view_all', 'View all members across all branches in the organization', false),
  ('members', 'members.activate', 'activate', 'Activate pending member profiles', false),
  ('members', 'members.deactivate', 'deactivate', 'Deactivate active member profiles', false),
  ('members', 'members.reactivate', 'reactivate', 'Reactivate suspended, inactive, or blocked member profiles', true),
  ('members', 'members.delete', 'delete', 'Soft-delete member records when permitted', true),
  ('members', 'members.view_medical', 'view_medical', 'View restricted member medical profiles', true),
  ('members', 'members.update_medical', 'update_medical', 'Create or update restricted member medical profiles', true),
  ('members', 'members.manage_contacts', 'manage_contacts', 'Manage member contacts, addresses, and emergency contacts', false),
  ('members', 'members.manage_guardians', 'manage_guardians', 'Manage guardian records and minor relationships', false),
  ('members', 'members.view_documents', 'view_documents', 'View and download private member documents', false),
  ('members', 'members.upload_documents', 'upload_documents', 'Upload member profile photos and documents', false),
  ('members', 'members.update_documents', 'update_documents', 'Update member document metadata and expiry dates', false),
  ('members', 'members.delete_documents', 'delete_documents', 'Archive or delete member documents', true),
  ('members', 'members.view_notes', 'view_notes', 'View internal member notes', false),
  ('members', 'members.manage_notes', 'manage_notes', 'Create, edit, delete notes and view restricted notes', true),
  ('members', 'members.manage_tags', 'manage_tags', 'Configure member tags and assign/remove tags on profiles', false),
  ('members', 'members.view_history', 'view_history', 'View member status history and activity timeline', false),
  ('members', 'members.import', 'import', 'Import members from CSV or Excel files', true),
  ('members', 'members.export', 'export', 'Export member lists to CSV or Excel files', true),
  ('members', 'members.merge', 'merge', 'Resolve duplicates and merge member records transactionally', true),
  ('members', 'members.override_duplicate', 'override_duplicate', 'Override duplicate detection warnings with mandatory reason', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 2. Seed new Members screens -------------------------------------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('members', 'SCR-MEM-04', 'Edit Member', '/members/$memberId/edit', 'members.update', 43),
  ('members', 'SCR-MEM-05', 'Members Dashboard', '/members/dashboard', 'members.view', 39),
  ('members', 'SCR-MEM-06', 'Duplicate Resolution', '/members/duplicates', 'members.merge', 44),
  ('members', 'SCR-MEM-07', 'Import Members', '/members/import', 'members.import', 45),
  ('members', 'SCR-MEM-08', 'Member Tags', '/members/tags', 'members.manage_tags', 46),
  ('members', 'SCR-MEM-09', 'Members Settings', '/members/settings', 'settings.view', 47)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Seed medical_staff system role -------------------------------------------
INSERT INTO public.roles (organization_id, code, name, description, role_type, is_system, is_assignable) VALUES
  (NULL, 'medical_staff', 'Medical Staff', 'Authorized access to member medical profiles and medical clearances', 'system', true, true)
ON CONFLICT (code) WHERE organization_id IS NULL DO NOTHING;

-- 4. Least-privilege role-permission grants -----------------------------------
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
  ('branch_manager', 'members.activate'),
  ('branch_manager', 'members.deactivate'),
  ('branch_manager', 'members.reactivate'),
  ('branch_manager', 'members.manage_contacts'),
  ('branch_manager', 'members.manage_guardians'),
  ('branch_manager', 'members.view_documents'),
  ('branch_manager', 'members.upload_documents'),
  ('branch_manager', 'members.update_documents'),
  ('branch_manager', 'members.delete_documents'),
  ('branch_manager', 'members.view_notes'),
  ('branch_manager', 'members.manage_notes'),
  ('branch_manager', 'members.manage_tags'),
  ('branch_manager', 'members.view_history'),
  ('branch_manager', 'members.import'),
  ('branch_manager', 'members.export'),
  ('branch_manager', 'members.override_duplicate'),

  -- receptionist (NO medical, NO export, NO merge)
  ('receptionist', 'members.activate'),
  ('receptionist', 'members.manage_contacts'),
  ('receptionist', 'members.manage_guardians'),
  ('receptionist', 'members.view_documents'),
  ('receptionist', 'members.upload_documents'),
  ('receptionist', 'members.view_notes'),
  ('receptionist', 'members.manage_tags'),
  ('receptionist', 'members.view_history'),

  -- medical_staff (medical only, NO financials, NO export/merge)
  ('medical_staff', 'organization.view'),
  ('medical_staff', 'branches.view'),
  ('medical_staff', 'members.view'),
  ('medical_staff', 'members.view_medical'),
  ('medical_staff', 'members.update_medical'),
  ('medical_staff', 'members.view_documents'),
  ('medical_staff', 'members.upload_documents'),
  ('medical_staff', 'members.view_notes'),

  -- auditor (read-only history & docs)
  ('auditor', 'members.view_all'),
  ('auditor', 'members.view_documents'),
  ('auditor', 'members.view_notes'),
  ('auditor', 'members.view_history')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 5. Notification definitions for member lifecycle ----------------------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('member.document_expiring', 'Member Document Expiring', 'in_app', 'Document Expiring Soon', 'Document {{file_name}} for member {{member_number}} expires on {{expiry_date}}.'),
  ('member.suspended', 'Member Suspended', 'in_app', 'Member Profile Suspended', 'Member {{member_number}} has been suspended. Reason: {{reason}}.'),
  ('member.reactivated', 'Member Reactivated', 'in_app', 'Member Profile Reactivated', 'Member {{member_number}} has been reactivated.')
ON CONFLICT (code) DO NOTHING;

-- 6. Extend bootstrap_org_membership_defaults() with default member tags ------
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

  INSERT INTO public.member_tags (organization_id, code, name_en, name_ar, color) VALUES
    (p_org_id, 'vip', 'VIP', 'عضو مميز', '#d97706'),
    (p_org_id, 'corporate', 'Corporate', 'شركات', '#2563eb'),
    (p_org_id, 'new_member', 'New Member', 'عضو جديد', '#059669'),
    (p_org_id, 'follow_up', 'Follow Up Required', 'يحتاج متابعة', '#dc2626'),
    (p_org_id, 'special_assistance', 'Special Assistance', 'مساعدة خاصة', '#7c3aed')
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

-- Bootstrap defaults (including default tags) for all existing organizations
SELECT app_security.bootstrap_org_membership_defaults(id) FROM public.organizations;

COMMIT;
