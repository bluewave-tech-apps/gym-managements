-- =============================================================================
-- Migration 20261230000200: Offline Sync & PWA RBAC, Screens & RLS Policies
-- - Enables RLS on all 5 new sync tables.
-- - Follows repo convention: GRANT SELECT to authenticated ONLY; zero direct
--   INSERT/UPDATE/DELETE grants to authenticated; all mutations run through
--   validated server-authoritative sync endpoints (service_role / Prisma).
-- - Registers `sync` module, permissions, `SCR-SYNC-01` (/sync) screen, and
--   role grants with ON CONFLICT DO NOTHING.
-- =============================================================================

BEGIN;

-- 1. Enable RLS + revoke untrusted writes -------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'sync_devices',
    'sync_operations',
    'sync_conflicts',
    'sync_cursors',
    'offline_payment_intents'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', v_tbl);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE public.%I FROM authenticated', v_tbl);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_tbl);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role, postgres', v_tbl);
  END LOOP;
END $$;

-- 2. RBAC Module --------------------------------------------------------------
INSERT INTO public.app_modules (code, name, description, sort_order) VALUES
  ('sync', 'Offline Sync', 'Offline-first operation queue, conflict resolution, and device sync', 92)
ON CONFLICT (code) DO NOTHING;

-- 3. Granular Permissions -----------------------------------------------------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  ('sync', 'sync.view_own', 'view_own', 'View and retry own queued offline operations', false),
  ('sync', 'sync.view_branch', 'view_branch', 'View offline sync operations and conflicts for assigned branch', false),
  ('sync', 'sync.view_all', 'view_all', 'View offline sync operations and conflicts across organization', true),
  ('sync', 'sync.resolve_conflict', 'resolve_conflict', 'Resolve member and data synchronization conflicts', true),
  ('sync', 'sync.review_attendance', 'review_attendance', 'Approve or reject provisional offline attendance events', true),
  ('sync', 'sync.review_payment_intents', 'review_payment_intents', 'Review, promote, or reject provisional offline payment intents', true),
  ('sync', 'sync.manage_devices', 'manage_devices', 'Inspect and revoke registered offline sync devices', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 4. Registered Screen --------------------------------------------------------
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order
FROM (VALUES
  ('sync', 'SCR-SYNC-01', 'Sync Center', '/sync', 'sync.view_own', 92)
) AS v(module_code, code, name, route, perm_code, sort_order)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 5. System Role Grants -------------------------------------------------------
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- Org Admin / Owner
  ('org_admin', 'sync.view_own'),
  ('org_admin', 'sync.view_branch'),
  ('org_admin', 'sync.view_all'),
  ('org_admin', 'sync.resolve_conflict'),
  ('org_admin', 'sync.review_attendance'),
  ('org_admin', 'sync.review_payment_intents'),
  ('org_admin', 'sync.manage_devices'),

  -- Branch Manager
  ('branch_manager', 'sync.view_own'),
  ('branch_manager', 'sync.view_branch'),
  ('branch_manager', 'sync.resolve_conflict'),
  ('branch_manager', 'sync.review_attendance'),
  ('branch_manager', 'sync.review_payment_intents'),

  -- Accountant
  ('accountant', 'sync.view_own'),
  ('accountant', 'sync.view_branch'),
  ('accountant', 'sync.review_payment_intents'),

  -- Receptionist
  ('receptionist', 'sync.view_own'),

  -- Trainer
  ('trainer', 'sync.view_own'),

  -- Auditor (read-only)
  ('auditor', 'sync.view_own'),
  ('auditor', 'sync.view_all')
) AS grant_map(role_code, perm_code)
JOIN public.roles r ON r.code = grant_map.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = grant_map.perm_code
ON CONFLICT DO NOTHING;

-- 6. SELECT RLS Policies ------------------------------------------------------
DROP POLICY IF EXISTS sync_devices_select ON public.sync_devices;
CREATE POLICY sync_devices_select ON public.sync_devices
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR user_id = auth.uid()
    OR app_security.has_permission(organization_id, 'sync.manage_devices'::text, NULL::uuid)
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'sync.view_branch'::text, branch_id))
    OR app_security.has_permission(organization_id, 'sync.view_all'::text, NULL::uuid)
  );

DROP POLICY IF EXISTS sync_operations_select ON public.sync_operations;
CREATE POLICY sync_operations_select ON public.sync_operations
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR (user_id = auth.uid() AND app_security.has_permission(organization_id, 'sync.view_own'::text, branch_id))
    OR app_security.has_permission(organization_id, 'sync.view_all'::text, NULL::uuid)
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'sync.view_branch'::text, branch_id))
  );

DROP POLICY IF EXISTS sync_conflicts_select ON public.sync_conflicts;
CREATE POLICY sync_conflicts_select ON public.sync_conflicts
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR app_security.has_permission(organization_id, 'sync.view_all'::text, NULL::uuid)
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'sync.view_branch'::text, branch_id))
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'sync.resolve_conflict'::text, branch_id))
    OR (branch_id IS NOT NULL AND app_security.has_permission(organization_id, 'sync.review_attendance'::text, branch_id))
    OR EXISTS (
      SELECT 1
      FROM public.sync_operations so
      WHERE so.organization_id = sync_conflicts.organization_id
        AND so.id = sync_conflicts.sync_operation_id
        AND so.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS sync_cursors_select ON public.sync_cursors;
CREATE POLICY sync_cursors_select ON public.sync_cursors
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR user_id = auth.uid()
  );

DROP POLICY IF EXISTS offline_payment_intents_select ON public.offline_payment_intents;
CREATE POLICY offline_payment_intents_select ON public.offline_payment_intents
  FOR SELECT TO authenticated
  USING (
    app_security.is_platform_admin(auth.uid())
    OR submitted_by = auth.uid()
    OR app_security.has_permission(organization_id, 'sync.view_all'::text, NULL::uuid)
    OR app_security.has_permission(organization_id, 'sync.review_payment_intents'::text, branch_id)
    OR app_security.has_permission(organization_id, 'payments.verify_bank_transfer'::text, branch_id)
  );

-- 7. Notification Definitions -------------------------------------------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('sync.conflict_detected', 'Sync Conflict Detected', 'in_app', 'Offline Sync Conflict', 'An offline {{entity_type}} operation requires conflict resolution ({{reason}}).'),
  ('sync.attendance_review_required', 'Offline Attendance Needs Review', 'in_app', 'Attendance Verification Required', 'An offline attendance event ({{reason}}) requires staff review.'),
  ('sync.payment_intent_submitted', 'Offline Payment Intent Awaiting Verification', 'in_app', 'Offline Payment Intent', 'A provisional {{payment_method}} payment intent of {{amount}} {{currency_code}} awaits server verification.')
ON CONFLICT (code) DO NOTHING;

COMMIT;
