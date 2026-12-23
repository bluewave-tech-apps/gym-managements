-- =============================================================================
-- Migration: 20261225000600_plan_builder_rbac_catalog.sql
-- Purpose:
--   Idempotently seed granular membership_plans.* permissions (alongside the
--   existing view, create, update, delete permissions) and map them to system
--   roles using least-privilege assignments.
-- Dependencies: app_modules, permissions, roles, role_permissions
-- =============================================================================

BEGIN;

-- 1. Seed 20 granular membership_plans.* permissions
WITH mod AS (
  SELECT id FROM public.app_modules WHERE code = 'membership_plans'
),
perms(code, action, description, is_sensitive) AS (
  VALUES
    ('membership_plans.duplicate',                   'duplicate',                   'Duplicate an existing membership plan into a new draft',                false),
    ('membership_plans.archive',                     'archive',                     'Archive a membership plan while preserving historical versions',        true),
    ('membership_plans.manage_pricing',              'manage_pricing',              'Configure version-specific prices, currencies, taxes, and discounts',   true),
    ('membership_plans.manage_entitlements',         'manage_entitlements',         'Configure dynamic entitlements and allowances on draft versions',       false),
    ('membership_plans.manage_restrictions',         'manage_restrictions',         'Configure plan restrictions, limits, and sales channels',               false),
    ('membership_plans.manage_branches',             'manage_branches',             'Configure branch availability and exclusions on draft versions',        false),
    ('membership_plans.manage_customer_eligibility', 'manage_customer_eligibility', 'Configure eligible customer types (all or selected)',                   false),
    ('membership_plans.manage_freeze_policy',        'manage_freeze_policy',        'Configure freeze limits and approval rules on draft versions',          false),
    ('membership_plans.manage_class_policy',         'manage_class_policy',         'Configure group class consumption modes and booking caps',              false),
    ('membership_plans.create_version',              'create_version',              'Create a new draft version from an existing plan version',              false),
    ('membership_plans.submit_for_approval',         'submit_for_approval',         'Submit a draft plan version for approval',                              false),
    ('membership_plans.approve',                     'approve',                     'Approve a pending membership plan version',                             true),
    ('membership_plans.reject',                      'reject',                      'Reject a pending membership plan version',                              true),
    ('membership_plans.publish',                     'publish',                     'Publish an approved or eligible plan version for sale',                 true),
    ('membership_plans.unpublish',                   'unpublish',                   'Unpublish/deactivate a published membership plan',                      true),
    ('membership_plans.view_versions',               'view_versions',               'View version history and immutable snapshots of membership plans',      false),
    ('membership_plans.view_history',                'view_history',                'View publication and approval history of membership plans',             false),
    ('membership_plans.view_audit',                  'view_audit',                  'View detailed membership plan audit logs',                              true),
    ('membership_plans.compare',                     'compare',                     'Compare commercial terms and policies across two plan versions',        false),
    ('membership_plans.sell',                        'sell',                        'Sell published membership plans to eligible customers',                 false)
)
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive, is_active)
SELECT mod.id, p.code, p.action, p.description, p.is_sensitive, true
FROM mod CROSS JOIN perms p
ON CONFLICT (code) DO NOTHING;

-- 2. Map full catalog to platform_super_admin, org_owner, and org_admin
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code LIKE 'membership_plans.%'
WHERE r.is_system = true
  AND r.code IN ('platform_super_admin', 'org_owner', 'org_admin')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 3. Least-privilege mappings for operational roles
WITH mapping(role_code, perm_code) AS (
  VALUES
    -- branch_manager
    ('branch_manager', 'membership_plans.view'),
    ('branch_manager', 'membership_plans.view_versions'),
    ('branch_manager', 'membership_plans.view_history'),
    ('branch_manager', 'membership_plans.compare'),
    ('branch_manager', 'membership_plans.sell'),
    -- operations_manager
    ('operations_manager', 'membership_plans.view'),
    ('operations_manager', 'membership_plans.view_versions'),
    ('operations_manager', 'membership_plans.view_history'),
    ('operations_manager', 'membership_plans.compare'),
    ('operations_manager', 'membership_plans.sell'),
    ('operations_manager', 'membership_plans.submit_for_approval'),
    -- receptionist
    ('receptionist', 'membership_plans.view'),
    ('receptionist', 'membership_plans.sell'),
    -- accountant
    ('accountant', 'membership_plans.view'),
    ('accountant', 'membership_plans.view_versions'),
    ('accountant', 'membership_plans.compare'),
    ('accountant', 'membership_plans.view_audit'),
    -- auditor
    ('auditor', 'membership_plans.view'),
    ('auditor', 'membership_plans.view_versions'),
    ('auditor', 'membership_plans.view_history'),
    ('auditor', 'membership_plans.view_audit'),
    ('auditor', 'membership_plans.compare'),
    -- trainer
    ('trainer', 'membership_plans.view')
)
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM mapping m
JOIN public.roles r ON r.code = m.role_code AND r.is_system = true
JOIN public.permissions p ON p.code = m.perm_code
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
