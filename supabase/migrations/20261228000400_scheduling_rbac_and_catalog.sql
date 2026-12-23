-- =============================================================================
-- Migration 20261228000400: Class Scheduling RBAC Permissions, Screens,
--   Role Grants, Notification Definitions & Approval Policies
-- Idempotent (ON CONFLICT DO NOTHING). Preserves ALL 6 existing class_scheduling.*
-- permissions and existing SCR-SCH-01..03 screens.
-- =============================================================================

BEGIN;

-- 1. Fine-grained class_scheduling permissions (additive to existing 6)
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  -- General
  ('class_scheduling', 'class_scheduling.view_details', 'view_details', 'View full class session details and related metadata', false),
  ('class_scheduling', 'class_scheduling.view_all_branches', 'view_all_branches', 'View schedules across all authorized branches', false),
  ('class_scheduling', 'class_scheduling.export', 'export', 'Export class schedule listings to CSV', true),

  -- Schedule Series
  ('class_scheduling', 'class_scheduling.create_series', 'create_series', 'Create recurring schedule series', false),
  ('class_scheduling', 'class_scheduling.view_series', 'view_series', 'View recurring schedule series and generation history', false),
  ('class_scheduling', 'class_scheduling.update_series', 'update_series', 'Update recurring schedule series rules and metadata', false),
  ('class_scheduling', 'class_scheduling.deactivate_series', 'deactivate_series', 'Pause/deactivate a recurring schedule series', true),
  ('class_scheduling', 'class_scheduling.resume_series', 'resume_series', 'Resume a paused recurring schedule series', false),
  ('class_scheduling', 'class_scheduling.cancel_series', 'cancel_series', 'Cancel a recurring schedule series and future sessions', true),

  -- Sessions
  ('class_scheduling', 'class_scheduling.create_session', 'create_session', 'Create one-time, manual, or replacement sessions', false),
  ('class_scheduling', 'class_scheduling.update_session', 'update_session', 'Edit individual scheduled class sessions', false),
  ('class_scheduling', 'class_scheduling.delete_session', 'delete_session', 'Delete unexecuted draft sessions only', true),
  ('class_scheduling', 'class_scheduling.cancel_session', 'cancel_session', 'Cancel individual class sessions', true),
  ('class_scheduling', 'class_scheduling.reschedule_session', 'reschedule_session', 'Reschedule individual or future sessions', true),
  ('class_scheduling', 'class_scheduling.complete_session', 'complete_session', 'Start or mark sessions as completed', false),

  -- Recurrence
  ('class_scheduling', 'class_scheduling.create_recurring', 'create_recurring', 'Configure daily, weekly, or monthly recurrence rules', false),
  ('class_scheduling', 'class_scheduling.update_recurrence', 'update_recurrence', 'Modify recurrence rules for future occurrences', true),
  ('class_scheduling', 'class_scheduling.generate_sessions', 'generate_sessions', 'Generate or retry recurring session generation', false),
  ('class_scheduling', 'class_scheduling.manage_exceptions', 'manage_exceptions', 'Create, edit, or revert schedule exceptions', false),

  -- Resources
  ('class_scheduling', 'class_scheduling.assign_trainer', 'assign_trainer', 'Assign or replace primary and assistant trainers', false),
  ('class_scheduling', 'class_scheduling.assign_facility', 'assign_facility', 'Assign or change session facilities and areas', false),
  ('class_scheduling', 'class_scheduling.manage_capacity', 'manage_capacity', 'Adjust session capacity within authorized limits', true),

  -- Conflicts
  ('class_scheduling', 'class_scheduling.view_conflicts', 'view_conflicts', 'View scheduling conflicts and resolution history', false),
  ('class_scheduling', 'class_scheduling.resolve_conflicts', 'resolve_conflicts', 'Acknowledge, resolve, or dismiss scheduling conflicts', false),
  ('class_scheduling', 'class_scheduling.override_warnings', 'override_warnings', 'Override warning-severity scheduling conflicts', true),

  -- Audit, Settings & Approvals
  ('class_scheduling', 'class_scheduling.view_audit', 'view_audit', 'View class scheduling change logs and audit history', false),
  ('class_scheduling', 'class_scheduling.manage_settings', 'manage_settings', 'Manage org-default and branch scheduling settings', true),
  ('class_scheduling', 'class_scheduling.approve_changes', 'approve_changes', 'Approve gated cancellations, overrides, and critical changes', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 2. Register Scheduling Screens (preserving existing SCR-SCH-01..03)
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order, is_nav_visible)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order, v.is_nav_visible
FROM (VALUES
  ('class_scheduling', 'SCR-SCH-04', 'Schedule Dashboard', '/scheduling/dashboard', 'class_scheduling.view', 1, true),
  ('class_scheduling', 'SCR-SCH-05', 'Schedule List', '/scheduling/list', 'class_scheduling.view', 20, true),
  ('class_scheduling', 'SCR-SCH-06', 'Edit Session', '/scheduling/$sessionId/edit', 'class_scheduling.update_session', 25, false),
  ('class_scheduling', 'SCR-SCH-07', 'Schedule Series', '/scheduling/series', 'class_scheduling.view_series', 30, true),
  ('class_scheduling', 'SCR-SCH-08', 'Manage Series', '/scheduling/series/$seriesId', 'class_scheduling.view_series', 31, false),
  ('class_scheduling', 'SCR-SCH-09', 'Trainer Schedules', '/scheduling/trainers', 'class_scheduling.view', 40, true),
  ('class_scheduling', 'SCR-SCH-10', 'Facility Schedules', '/scheduling/facilities', 'class_scheduling.view', 45, true),
  ('class_scheduling', 'SCR-SCH-11', 'Conflicts', '/scheduling/conflicts', 'class_scheduling.view_conflicts', 50, true),
  ('class_scheduling', 'SCR-SCH-12', 'Exceptions', '/scheduling/exceptions', 'class_scheduling.manage_exceptions', 55, true),
  ('class_scheduling', 'SCR-SCH-13', 'Schedule Audit', '/scheduling/history', 'class_scheduling.view_audit', 60, true),
  ('class_scheduling', 'SCR-SCH-14', 'Scheduling Settings', '/scheduling/settings', 'class_scheduling.manage_settings', 65, true)
) AS v(module_code, code, name, route, perm_code, sort_order, is_nav_visible)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Role Grants (least privilege, preserving all existing grants)
-- org_owner, platform_super_admin, org_admin: all class_scheduling.* permissions
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code LIKE 'class_scheduling.%' AND p.is_active = true
WHERE r.is_system = true AND r.organization_id IS NULL
  AND r.code IN ('org_owner', 'platform_super_admin', 'org_admin')
ON CONFLICT DO NOTHING;

-- Detailed matrix for operational roles
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- operations_manager (all except manage_settings)
  ('operations_manager', 'class_scheduling.view_details'),
  ('operations_manager', 'class_scheduling.view_all_branches'),
  ('operations_manager', 'class_scheduling.export'),
  ('operations_manager', 'class_scheduling.create_series'),
  ('operations_manager', 'class_scheduling.view_series'),
  ('operations_manager', 'class_scheduling.update_series'),
  ('operations_manager', 'class_scheduling.deactivate_series'),
  ('operations_manager', 'class_scheduling.resume_series'),
  ('operations_manager', 'class_scheduling.cancel_series'),
  ('operations_manager', 'class_scheduling.create_session'),
  ('operations_manager', 'class_scheduling.update_session'),
  ('operations_manager', 'class_scheduling.delete_session'),
  ('operations_manager', 'class_scheduling.cancel_session'),
  ('operations_manager', 'class_scheduling.reschedule_session'),
  ('operations_manager', 'class_scheduling.complete_session'),
  ('operations_manager', 'class_scheduling.create_recurring'),
  ('operations_manager', 'class_scheduling.update_recurrence'),
  ('operations_manager', 'class_scheduling.generate_sessions'),
  ('operations_manager', 'class_scheduling.manage_exceptions'),
  ('operations_manager', 'class_scheduling.assign_trainer'),
  ('operations_manager', 'class_scheduling.assign_facility'),
  ('operations_manager', 'class_scheduling.manage_capacity'),
  ('operations_manager', 'class_scheduling.view_conflicts'),
  ('operations_manager', 'class_scheduling.resolve_conflicts'),
  ('operations_manager', 'class_scheduling.override_warnings'),
  ('operations_manager', 'class_scheduling.view_audit'),
  ('operations_manager', 'class_scheduling.approve_changes'),

  -- branch_manager (branch scoped; no view_all_branches, manage_settings, override_warnings)
  ('branch_manager', 'class_scheduling.view_details'),
  ('branch_manager', 'class_scheduling.export'),
  ('branch_manager', 'class_scheduling.create_series'),
  ('branch_manager', 'class_scheduling.view_series'),
  ('branch_manager', 'class_scheduling.update_series'),
  ('branch_manager', 'class_scheduling.deactivate_series'),
  ('branch_manager', 'class_scheduling.resume_series'),
  ('branch_manager', 'class_scheduling.cancel_series'),
  ('branch_manager', 'class_scheduling.create_session'),
  ('branch_manager', 'class_scheduling.update_session'),
  ('branch_manager', 'class_scheduling.cancel_session'),
  ('branch_manager', 'class_scheduling.reschedule_session'),
  ('branch_manager', 'class_scheduling.complete_session'),
  ('branch_manager', 'class_scheduling.create_recurring'),
  ('branch_manager', 'class_scheduling.update_recurrence'),
  ('branch_manager', 'class_scheduling.generate_sessions'),
  ('branch_manager', 'class_scheduling.manage_exceptions'),
  ('branch_manager', 'class_scheduling.assign_trainer'),
  ('branch_manager', 'class_scheduling.assign_facility'),
  ('branch_manager', 'class_scheduling.manage_capacity'),
  ('branch_manager', 'class_scheduling.view_conflicts'),
  ('branch_manager', 'class_scheduling.resolve_conflicts'),
  ('branch_manager', 'class_scheduling.view_audit'),
  ('branch_manager', 'class_scheduling.approve_changes'),

  -- class_coordinator
  ('class_coordinator', 'class_scheduling.view_details'),
  ('class_coordinator', 'class_scheduling.create_series'),
  ('class_coordinator', 'class_scheduling.view_series'),
  ('class_coordinator', 'class_scheduling.update_series'),
  ('class_coordinator', 'class_scheduling.create_session'),
  ('class_coordinator', 'class_scheduling.update_session'),
  ('class_coordinator', 'class_scheduling.cancel_session'),
  ('class_coordinator', 'class_scheduling.reschedule_session'),
  ('class_coordinator', 'class_scheduling.complete_session'),
  ('class_coordinator', 'class_scheduling.create_recurring'),
  ('class_coordinator', 'class_scheduling.generate_sessions'),
  ('class_coordinator', 'class_scheduling.manage_exceptions'),
  ('class_coordinator', 'class_scheduling.assign_trainer'),
  ('class_coordinator', 'class_scheduling.assign_facility'),
  ('class_coordinator', 'class_scheduling.manage_capacity'),
  ('class_coordinator', 'class_scheduling.view_conflicts'),
  ('class_coordinator', 'class_scheduling.resolve_conflicts'),

  -- trainer_manager
  ('trainer_manager', 'class_scheduling.view_details'),
  ('trainer_manager', 'class_scheduling.view_series'),
  ('trainer_manager', 'class_scheduling.assign_trainer'),
  ('trainer_manager', 'class_scheduling.reschedule_session'),
  ('trainer_manager', 'class_scheduling.view_conflicts'),

  -- facility_manager
  ('facility_manager', 'class_scheduling.view_details'),
  ('facility_manager', 'class_scheduling.assign_facility'),
  ('facility_manager', 'class_scheduling.view_conflicts'),

  -- hr_manager
  ('hr_manager', 'class_scheduling.view_details'),

  -- trainer (own sessions enforced in service layer)
  ('trainer', 'class_scheduling.view_details'),
  ('trainer', 'class_scheduling.complete_session'),

  -- receptionist / attendance_staff
  ('receptionist', 'class_scheduling.view_details'),
  ('attendance_staff', 'class_scheduling.view_details'),

  -- auditor
  ('auditor', 'class_scheduling.view_details'),
  ('auditor', 'class_scheduling.view_all_branches'),
  ('auditor', 'class_scheduling.view_series'),
  ('auditor', 'class_scheduling.view_conflicts'),
  ('auditor', 'class_scheduling.view_audit'),
  ('auditor', 'class_scheduling.export'),

  -- security_officer
  ('security_officer', 'class_scheduling.view_details'),
  ('security_officer', 'class_scheduling.view_audit')
) AS v(role_code, perm_code)
JOIN public.roles r ON r.code = v.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = v.perm_code
ON CONFLICT DO NOTHING;

-- 4. Notification Definitions (preserving existing class_session.cancelled)
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('class_session.published', 'Class Session Published', 'in_app', 'New session published: {{class_name}}', 'Session {{class_name}} is scheduled for {{starts_at}} at {{branch_name}}.'),
  ('class_session.rescheduled', 'Class Session Rescheduled', 'in_app', 'Session rescheduled: {{class_name}}', 'Your session {{class_name}} has been moved from {{old_starts_at}} to {{new_starts_at}}.'),
  ('class_session.trainer_changed', 'Session Trainer Changed', 'in_app', 'Trainer updated for {{class_name}}', 'The assigned trainer for {{class_name}} on {{starts_at}} has been updated.'),
  ('class_session.facility_changed', 'Session Facility Changed', 'in_app', 'Room updated for {{class_name}}', 'The facility for {{class_name}} on {{starts_at}} has been changed to {{facility_name}}.'),
  ('class_session.time_changed', 'Session Time Changed', 'in_app', 'Time updated for {{class_name}}', 'The start/end time of {{class_name}} has changed to {{new_starts_at}}.'),
  ('class_session.capacity_changed', 'Session Capacity Changed', 'in_app', 'Capacity updated for {{class_name}}', 'Session {{class_name}} capacity changed from {{old_capacity}} to {{new_capacity}}.'),
  ('class_schedule.series_changed', 'Schedule Series Updated', 'in_app', 'Schedule updated: {{series_title}}', 'Recurring schedule {{series_title}} was updated with scope {{change_scope}}.'),
  ('class_schedule.generation_failed', 'Schedule Generation Failed', 'in_app', 'Generation failed: {{series_title}}', 'Recurring session generation encountered errors for {{series_title}}.')
ON CONFLICT (code) DO NOTHING;

-- 5. Approval Policies for all existing organizations (idempotent)
INSERT INTO public.approval_policies (organization_id, action_code, required_permission_id, approval_levels, is_active)
SELECT o.id, v.action_code, p.id, 1, true
FROM public.organizations o
CROSS JOIN (VALUES
  ('class_scheduling.late_cancel'),
  ('class_scheduling.capacity_override'),
  ('class_scheduling.warning_override'),
  ('class_scheduling.critical_change')
) AS v(action_code)
JOIN public.permissions p ON p.code = 'class_scheduling.approve_changes'
ON CONFLICT (organization_id, action_code) DO NOTHING;

COMMIT;
