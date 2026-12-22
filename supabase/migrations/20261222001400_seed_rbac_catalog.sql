-- =============================================================================
-- Migration 0014: Idempotent Seed — Modules, Screens, Permissions, System Roles
-- Safe to re-run (ON CONFLICT DO NOTHING). Never assigns roles to users.
-- =============================================================================

BEGIN;

-- 1. Modules (11 Phase 1 modules) ---------------------------------------------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('organization', 'Organization', 'Tenant company profile and users', 10),
  ('branches', 'Branches', 'Physical gym locations', 20),
  ('employees', 'Employees', 'Staff lifecycle, onboarding, and branch assignments', 30),
  ('members', 'Members', 'Gym member profiles and account linking', 40),
  ('trainers', 'Trainers', 'Professional trainer extensions linked to employees', 50),
  ('roles', 'Roles', 'System and custom role definitions', 60),
  ('permissions', 'Permissions', 'Permission catalog, assignments, and overrides', 70),
  ('approvals', 'Approvals', 'Maker-checker approval workflows and policies', 80),
  ('audit', 'Audit Logs', 'Immutable business data change trail', 90),
  ('security', 'Security', 'Security events and suspicious activity monitoring', 100),
  ('settings', 'Settings', 'Authentication, MFA, password, invite, and retention settings', 110)
ON CONFLICT (code) DO NOTHING;

-- 2. Permissions (canonical <module>.<action> + disambiguated sub-resources) --
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  ('organization', 'organization.view', 'view', 'View organization profile', false),
  ('organization', 'organization.manage', 'manage', 'Update organization details and status', true),
  ('organization', 'organization.settings.manage', 'manage', 'Manage organization-level settings', true),

  ('branches', 'branches.view', 'view', 'View branches', false),
  ('branches', 'branches.create', 'create', 'Create new branches', false),
  ('branches', 'branches.update', 'update', 'Update branch details', false),
  ('branches', 'branches.manage', 'manage', 'Activate, deactivate, or archive branches', true),

  ('employees', 'employees.view', 'view', 'View employees', false),
  ('employees', 'employees.view_sensitive', 'view_sensitive', 'View sensitive employee details', true),
  ('employees', 'employees.create', 'create', 'Create employee records', false),
  ('employees', 'employees.update', 'update', 'Update employee profiles', false),
  ('employees', 'employees.invite', 'invite', 'Send, resend, and revoke employee invitations', false),
  ('employees', 'employees.suspend', 'suspend', 'Suspend or reinstate employees', true),
  ('employees', 'employees.terminate', 'terminate', 'Terminate employees', true),
  ('employees', 'employees.branches.assign', 'assign', 'Manage employee branch assignments', true),
  ('employees', 'employees.roles.assign', 'assign', 'Assign roles to employees', true),
  ('employees', 'employees.requests.review', 'review', 'Approve or reject employee self-registration requests', true),

  ('members', 'members.view', 'view', 'View members', false),
  ('members', 'members.view_sensitive', 'view_sensitive', 'View sensitive member data (e.g. emergency contacts)', true),
  ('members', 'members.create', 'create', 'Register new members', false),
  ('members', 'members.update', 'update', 'Update member profiles', false),
  ('members', 'members.suspend', 'suspend', 'Suspend or reinstate members', true),
  ('members', 'members.self.view', 'self_view', 'View own member profile', false),
  ('members', 'members.self.update', 'self_update', 'Update own member profile', false),

  ('trainers', 'trainers.view', 'view', 'View trainer profiles', false),
  ('trainers', 'trainers.create', 'create', 'Create trainer profiles', false),
  ('trainers', 'trainers.update', 'update', 'Update trainer profiles', false),
  ('trainers', 'trainers.manage', 'manage', 'Activate or deactivate trainer profiles', true),

  ('roles', 'roles.view', 'view', 'View roles and registries', false),
  ('roles', 'roles.manage', 'manage', 'Create and update organization custom roles', true),

  ('permissions', 'permissions.view', 'view', 'View permission catalog and effective permissions', false),
  ('permissions', 'permissions.assign', 'assign', 'Assign permissions to roles and roles to users', true),
  ('permissions', 'permissions.override', 'override', 'Create or revoke grant/deny permission overrides', true),

  ('approvals', 'approvals.view', 'view', 'View approval requests and history', false),
  ('approvals', 'approvals.request', 'request', 'Submit approval requests', false),
  ('approvals', 'approvals.approve', 'approve', 'Approve or reject approval requests', true),
  ('approvals', 'approvals.policies.manage', 'manage', 'Configure approval policies', true),

  ('audit', 'audit.view', 'view', 'View immutable audit logs and diffs', true),

  ('security', 'security.view', 'view', 'View security events and suspicious activity', true),
  ('security', 'security.manage', 'manage', 'Manage security actions', true),

  ('settings', 'settings.view', 'view', 'View organization settings', false),
  ('settings', 'settings.manage', 'manage', 'Update auth, MFA, password, invite, and retention settings', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Screens (registry for permission-aware navigation) ----------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('organization', 'SCR-ORG-01', 'Organization Details', '/organization', 'organization.view', 10),
  ('organization', 'SCR-ORG-02', 'Organization Settings', '/organization/settings', 'organization.settings.manage', 11),
  ('organization', 'SCR-ORG-03', 'Organization Users', '/organization/users', 'employees.view', 12),

  ('branches', 'SCR-BR-01', 'Branches', '/branches', 'branches.view', 20),
  ('branches', 'SCR-BR-02', 'Create Branch', '/branches/new', 'branches.create', 21),

  ('employees', 'SCR-EMP-01', 'Employees', '/employees', 'employees.view', 30),
  ('employees', 'SCR-EMP-02', 'Create Employee', '/employees/new', 'employees.create', 31),
  ('employees', 'SCR-EMP-05', 'Employee Invitations', '/employees/invitations', 'employees.invite', 32),
  ('employees', 'SCR-EMP-06', 'Registration Requests', '/employees/requests', 'employees.requests.review', 33),

  ('members', 'SCR-MEM-01', 'Members', '/members', 'members.view', 40),
  ('members', 'SCR-MEM-02', 'Register Member', '/members/new', 'members.create', 41),

  ('trainers', 'SCR-TRN-01', 'Trainers', '/trainers', 'trainers.view', 50),
  ('trainers', 'SCR-TRN-02', 'Create Trainer Profile', '/trainers/new', 'trainers.create', 51),

  ('roles', 'SCR-RBAC-01', 'Roles', '/rbac/roles', 'roles.view', 60),
  ('roles', 'SCR-RBAC-02', 'Create Role', '/rbac/roles/new', 'roles.manage', 61),
  ('roles', 'SCR-RBAC-06', 'Module Registry', '/rbac/modules', 'roles.view', 62),
  ('roles', 'SCR-RBAC-07', 'Screen Registry', '/rbac/screens', 'roles.view', 63),

  ('permissions', 'SCR-RBAC-05', 'Permission Catalog', '/rbac/permissions', 'permissions.view', 70),
  ('permissions', 'SCR-RBAC-08', 'Role Permission Matrix', '/rbac/matrix', 'permissions.assign', 71),
  ('permissions', 'SCR-RBAC-09', 'Role Assignments', '/rbac/assignments', 'permissions.assign', 72),
  ('permissions', 'SCR-RBAC-10', 'Permission Overrides', '/rbac/overrides', 'permissions.override', 73),
  ('permissions', 'SCR-RBAC-11', 'Effective Permissions', '/rbac/effective', 'permissions.view', 74),

  ('approvals', 'SCR-APR-01', 'Approval Inbox', '/approvals', 'approvals.view', 80),
  ('approvals', 'SCR-APR-06', 'Approval Policies', '/approvals/policies', 'approvals.policies.manage', 81),

  ('audit', 'SCR-AUD-01', 'Audit Log Explorer', '/audit', 'audit.view', 90),
  ('audit', 'SCR-AUD-04', 'Permission History', '/audit/permissions', 'audit.view', 91),

  ('security', 'SCR-SEC-01', 'Security Events', '/security/events', 'security.view', 100),
  ('security', 'SCR-SEC-02', 'Suspicious Activity', '/security/suspicious', 'security.view', 101),

  ('settings', 'SCR-SET-01', 'Organization Settings', '/settings/organization', 'settings.manage', 110),
  ('settings', 'SCR-SET-02', 'Authentication Settings', '/settings/auth', 'settings.manage', 111),
  ('settings', 'SCR-SET-03', 'Password Policy', '/settings/password-policy', 'settings.manage', 112),
  ('settings', 'SCR-SET-04', 'MFA Policy', '/settings/mfa', 'settings.manage', 113),
  ('settings', 'SCR-SET-05', 'Invitation Settings', '/settings/invitations', 'settings.manage', 114),
  ('settings', 'SCR-SET-06', 'Session Settings', '/settings/sessions', 'settings.manage', 115),
  ('settings', 'SCR-SET-07', 'Audit Retention', '/settings/audit-retention', 'settings.manage', 116)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 4. System Roles (10 platform-controlled roles) -------------------------------
INSERT INTO public.roles (organization_id, code, name, description, role_type, is_system, is_assignable) VALUES
  (NULL, 'platform_super_admin', 'Platform Super Admin', 'Full SaaS platform administration', 'system', true, false),
  (NULL, 'platform_admin', 'Platform Admin', 'Platform support and tenant provisioning', 'system', true, false),
  (NULL, 'org_owner', 'Organization Owner', 'Ultimate authority within a single organization', 'system', true, true),
  (NULL, 'org_admin', 'Organization Admin', 'Operational and RBAC administrator within one organization', 'system', true, true),
  (NULL, 'branch_manager', 'Branch Manager', 'Manages operations within assigned branch(es)', 'system', true, true),
  (NULL, 'hr_manager', 'HR Manager', 'Manages employees, invitations, assignments, and trainers', 'system', true, true),
  (NULL, 'receptionist', 'Receptionist', 'Front-desk member registration and approval requests', 'system', true, true),
  (NULL, 'trainer', 'Trainer', 'Professional trainer with minimal operational read access', 'system', true, true),
  (NULL, 'auditor', 'Auditor', 'Read-only manager across org data, approvals, audit, and security', 'system', true, true),
  (NULL, 'member', 'Member', 'Gym member self-service role (never an employee role)', 'system', true, true)
ON CONFLICT (code) WHERE organization_id IS NULL DO NOTHING;

-- 5. Default Role -> Permission Grants (least privilege) ----------------------
-- org_owner: all active tenant permissions
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_owner' AND r.is_system = true AND p.is_active = true
ON CONFLICT DO NOTHING;

-- org_admin: all except security.manage
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.code = 'org_admin' AND r.is_system = true AND p.is_active = true
  AND p.code <> 'security.manage'
ON CONFLICT DO NOTHING;

-- Helper mappings for operational system roles
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- branch_manager
  ('branch_manager', 'organization.view'),
  ('branch_manager', 'branches.view'),
  ('branch_manager', 'branches.update'),
  ('branch_manager', 'employees.view'),
  ('branch_manager', 'employees.view_sensitive'),
  ('branch_manager', 'employees.create'),
  ('branch_manager', 'employees.update'),
  ('branch_manager', 'employees.invite'),
  ('branch_manager', 'employees.branches.assign'),
  ('branch_manager', 'employees.requests.review'),
  ('branch_manager', 'members.view'),
  ('branch_manager', 'members.view_sensitive'),
  ('branch_manager', 'members.create'),
  ('branch_manager', 'members.update'),
  ('branch_manager', 'members.suspend'),
  ('branch_manager', 'trainers.view'),
  ('branch_manager', 'trainers.create'),
  ('branch_manager', 'trainers.update'),
  ('branch_manager', 'roles.view'),
  ('branch_manager', 'approvals.view'),
  ('branch_manager', 'approvals.request'),
  ('branch_manager', 'approvals.approve'),
  ('branch_manager', 'audit.view'),

  -- hr_manager
  ('hr_manager', 'organization.view'),
  ('hr_manager', 'branches.view'),
  ('hr_manager', 'employees.view'),
  ('hr_manager', 'employees.view_sensitive'),
  ('hr_manager', 'employees.create'),
  ('hr_manager', 'employees.update'),
  ('hr_manager', 'employees.invite'),
  ('hr_manager', 'employees.suspend'),
  ('hr_manager', 'employees.terminate'),
  ('hr_manager', 'employees.branches.assign'),
  ('hr_manager', 'employees.requests.review'),
  ('hr_manager', 'members.view'),
  ('hr_manager', 'trainers.view'),
  ('hr_manager', 'trainers.create'),
  ('hr_manager', 'trainers.update'),
  ('hr_manager', 'trainers.manage'),
  ('hr_manager', 'roles.view'),
  ('hr_manager', 'approvals.view'),
  ('hr_manager', 'approvals.request'),
  ('hr_manager', 'approvals.approve'),

  -- receptionist
  ('receptionist', 'organization.view'),
  ('receptionist', 'branches.view'),
  ('receptionist', 'employees.view'),
  ('receptionist', 'members.view'),
  ('receptionist', 'members.create'),
  ('receptionist', 'members.update'),
  ('receptionist', 'trainers.view'),
  ('receptionist', 'approvals.view'),
  ('receptionist', 'approvals.request'),

  -- trainer (minimal read; no admin permissions)
  ('trainer', 'organization.view'),
  ('trainer', 'branches.view'),
  ('trainer', 'members.view'),
  ('trainer', 'approvals.view'),
  ('trainer', 'approvals.request'),

  -- auditor (read-only across tenant)
  ('auditor', 'organization.view'),
  ('auditor', 'branches.view'),
  ('auditor', 'employees.view'),
  ('auditor', 'employees.view_sensitive'),
  ('auditor', 'members.view'),
  ('auditor', 'members.view_sensitive'),
  ('auditor', 'trainers.view'),
  ('auditor', 'roles.view'),
  ('auditor', 'permissions.view'),
  ('auditor', 'approvals.view'),
  ('auditor', 'audit.view'),
  ('auditor', 'security.view'),
  ('auditor', 'settings.view'),

  -- member (self-service only)
  ('member', 'members.self.view'),
  ('member', 'members.self.update')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

COMMIT;
