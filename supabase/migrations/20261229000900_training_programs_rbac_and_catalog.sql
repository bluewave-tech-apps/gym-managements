-- =============================================================================
-- Migration 20261229000900: Training Programs RBAC Permissions, Screens & Grants
-- - Adds all 41 3-segment permissions from the approved catalog while keeping
--   the 6 existing 2-segment training_programs.* permissions intact as aliases.
-- - Registers non-colliding app_screens (SCR-PRG-04..10, SCR-EX-01..04,
--   SCR-ASM-01..03, SCR-ASN-01..04, SCR-WRK-01..03, SCR-MYT-01..04).
-- - Enforces least-privilege role grants (trainer NEVER gets assignments.create,
--   gym roles NEVER get exercises.manage_global).
-- =============================================================================

BEGIN;

-- 1. Seed 41 fine-grained 3-segment permissions ------------------------------
INSERT INTO public.permissions (module_id, code, action, description, is_sensitive)
SELECT m.id, v.code, v.action, v.description, v.is_sensitive
FROM (VALUES
  -- Exercise Library (8)
  ('training_programs', 'training_programs.exercises.view', 'exercises_view', 'View global and gym custom exercises', false),
  ('training_programs', 'training_programs.exercises.create', 'exercises_create', 'Create gym custom exercises or clone global exercises', false),
  ('training_programs', 'training_programs.exercises.update', 'exercises_update', 'Update gym custom exercises', false),
  ('training_programs', 'training_programs.exercises.archive', 'exercises_archive', 'Archive or restore gym custom exercises', true),
  ('training_programs', 'training_programs.exercises.manage_global', 'exercises_manage_global', 'Create, update, and archive global system exercises', true),
  ('training_programs', 'training_programs.exercises.manage_categories', 'exercises_manage_categories', 'Manage exercise categories', false),
  ('training_programs', 'training_programs.exercises.manage_equipment', 'exercises_manage_equipment', 'Manage exercise equipment catalog', false),
  ('training_programs', 'training_programs.exercises.manage_muscles', 'exercises_manage_muscles', 'Manage muscle group catalog', false),

  -- Program Management (7)
  ('training_programs', 'training_programs.programs.view', 'programs_view', 'View training programs and version history', false),
  ('training_programs', 'training_programs.programs.create', 'programs_create', 'Create new training program templates', false),
  ('training_programs', 'training_programs.programs.update', 'programs_update', 'Update draft training programs', false),
  ('training_programs', 'training_programs.programs.publish', 'programs_publish', 'Publish immutable training program versions', true),
  ('training_programs', 'training_programs.programs.archive', 'programs_archive', 'Archive training program templates', true),
  ('training_programs', 'training_programs.versions.manage', 'versions_manage', 'Create and edit draft program versions, phases, weeks, and sessions', false),
  ('training_programs', 'training_programs.goals.manage', 'goals_manage', 'Manage training goals catalog', false),

  -- Assessments (6)
  ('training_programs', 'training_programs.assessments.view', 'assessments_view', 'View member training assessments within permitted scope', false),
  ('training_programs', 'training_programs.assessments.create', 'assessments_create', 'Create draft member training assessments', false),
  ('training_programs', 'training_programs.assessments.update', 'assessments_update', 'Update draft member training assessments', false),
  ('training_programs', 'training_programs.assessments.submit', 'assessments_submit', 'Submit assessments for approval', false),
  ('training_programs', 'training_programs.assessments.approve', 'assessments_approve', 'Approve submitted member training assessments', true),
  ('training_programs', 'training_programs.assessments.reject', 'assessments_reject', 'Reject submitted member training assessments', true),

  -- Assignments & Lifecycle (10)
  ('training_programs', 'training_programs.assignments.view', 'assignments_view', 'View assigned member training programs within permitted scope', false),
  ('training_programs', 'training_programs.assignments.create', 'assignments_create', 'Assign published training programs to members (Gym Manager & Head Trainer only)', true),
  ('training_programs', 'training_programs.assignments.customize', 'assignments_customize', 'Customize assigned member program snapshots with full audit', false),
  ('training_programs', 'training_programs.assignments.cancel', 'assignments_cancel', 'Cancel assigned member training programs', true),
  ('training_programs', 'training_programs.assignments.change_primary_trainer', 'assignments_change_primary_trainer', 'Change the primary trainer of an assigned program', true),
  ('training_programs', 'training_programs.assignments.manage_supporting_trainers', 'assignments_manage_supporting_trainers', 'Add or remove supporting trainers on an assigned program', false),
  ('training_programs', 'training_programs.assignments.pause', 'assignments_pause', 'Manually pause an active member training program', false),
  ('training_programs', 'training_programs.assignments.resume', 'assignments_resume', 'Manually resume a paused member training program', false),
  ('training_programs', 'training_programs.assignments.extend', 'assignments_extend', 'Extend the planned end date of a member training program', true),
  ('training_programs', 'training_programs.assignments.complete', 'assignments_complete', 'Mark a member training program as completed', false),

  -- Workouts (5)
  ('training_programs', 'training_programs.workouts.view', 'workouts_view', 'View workout sessions and history within permitted scope', false),
  ('training_programs', 'training_programs.workouts.log_own', 'workouts_log_own', 'Log own workouts as a member', false),
  ('training_programs', 'training_programs.workouts.log_assigned_members', 'workouts_log_assigned_members', 'Log workouts on behalf of assigned members', false),
  ('training_programs', 'training_programs.workouts.review', 'workouts_review', 'Review completed workouts and add trainer feedback', false),
  ('training_programs', 'training_programs.workouts.correct', 'workouts_correct', 'Correct historical logged workout records with audit trail', true),

  -- Progress & Reports (3)
  ('training_programs', 'training_programs.progress.view_own', 'progress_view_own', 'View own training progress metrics', false),
  ('training_programs', 'training_programs.progress.view_assigned', 'progress_view_assigned', 'View progress metrics for assigned members', false),
  ('training_programs', 'training_programs.reports.view', 'reports_view', 'View training program analytics and gym reports', false),

  -- Administration (2)
  ('training_programs', 'training_programs.settings.manage', 'settings_manage', 'Manage training programs module settings', true),
  ('training_programs', 'training_programs.audit.view', 'audit_view', 'View training programs audit logs and diff history', true)
) AS v(module_code, code, action, description, is_sensitive)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 2. Register new screens (preserving SCR-PRG-01..03 and avoiding SCR-TRN-*) --
INSERT INTO public.app_screens (module_id, code, name, route, required_permission_code, sort_order, is_nav_visible)
SELECT m.id, v.code, v.name, v.route, v.perm_code, v.sort_order, v.is_nav_visible
FROM (VALUES
  ('training_programs', 'SCR-PRG-04', 'Training Dashboard', '/training-programs/dashboard', 'training_programs.programs.view', 50, true),
  ('training_programs', 'SCR-PRG-05', 'Program Builder', '/training-programs/$programId/builder', 'training_programs.versions.manage', 55, false),
  ('training_programs', 'SCR-PRG-06', 'Version Comparison', '/training-programs/$programId/compare', 'training_programs.programs.view', 56, false),
  ('training_programs', 'SCR-PRG-07', 'Training Goals', '/training-programs/goals', 'training_programs.goals.manage', 57, true),
  ('training_programs', 'SCR-PRG-08', 'Training Reports', '/training-programs/reports', 'training_programs.reports.view', 58, true),
  ('training_programs', 'SCR-PRG-09', 'Training Settings', '/settings/training-programs', 'training_programs.settings.manage', 59, true),
  ('training_programs', 'SCR-PRG-10', 'Training Audit Logs', '/training-programs/audit', 'training_programs.audit.view', 60, true),

  ('training_programs', 'SCR-EX-01', 'Exercise Library', '/exercises', 'training_programs.exercises.view', 61, true),
  ('training_programs', 'SCR-EX-02', 'New Exercise', '/exercises/new', 'training_programs.exercises.create', 62, false),
  ('training_programs', 'SCR-EX-03', 'Exercise Details', '/exercises/$exerciseId', 'training_programs.exercises.view', 63, false),
  ('training_programs', 'SCR-EX-04', 'Exercise Catalogs', '/exercises/catalogs', 'training_programs.exercises.manage_categories', 64, false),

  ('training_programs', 'SCR-ASM-01', 'Member Assessments', '/assessments', 'training_programs.assessments.view', 65, true),
  ('training_programs', 'SCR-ASM-02', 'New Assessment', '/assessments/new', 'training_programs.assessments.create', 66, false),
  ('training_programs', 'SCR-ASM-03', 'Assessment Details', '/assessments/$assessmentId', 'training_programs.assessments.view', 67, false),

  ('training_programs', 'SCR-ASN-01', 'Program Assignments', '/program-assignments', 'training_programs.assignments.view', 68, true),
  ('training_programs', 'SCR-ASN-02', 'Assign Program', '/program-assignments/new', 'training_programs.assignments.create', 69, false),
  ('training_programs', 'SCR-ASN-03', 'Member Program Details', '/program-assignments/$assignmentId', 'training_programs.assignments.view', 70, false),
  ('training_programs', 'SCR-ASN-04', 'Customize Snapshot', '/program-assignments/$assignmentId/customize', 'training_programs.assignments.customize', 71, false),

  ('training_programs', 'SCR-WRK-01', 'Workouts', '/workouts', 'training_programs.workouts.view', 72, true),
  ('training_programs', 'SCR-WRK-02', 'Workout Session', '/workouts/$workoutId', 'training_programs.workouts.view', 73, false),
  ('training_programs', 'SCR-WRK-03', 'Trainer Reviews', '/workouts/reviews', 'training_programs.workouts.review', 74, true),

  ('training_programs', 'SCR-MYT-01', 'My Training', '/my-training', 'training_programs.workouts.log_own', 75, true),
  ('training_programs', 'SCR-MYT-02', 'My Program Details', '/my-training/programs/$assignmentId', 'training_programs.workouts.log_own', 76, false),
  ('training_programs', 'SCR-MYT-03', 'Log My Workout', '/my-training/workouts/$workoutId', 'training_programs.workouts.log_own', 77, false),
  ('training_programs', 'SCR-MYT-04', 'My Progress', '/my-training/progress', 'training_programs.progress.view_own', 78, true)
) AS v(module_code, code, name, route, perm_code, sort_order, is_nav_visible)
JOIN public.app_modules m ON m.code = v.module_code
ON CONFLICT (code) DO NOTHING;

-- 3. Least-privilege role grants ----------------------------------------------
-- Platform Admins: ALL training_programs.* including manage_global
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code LIKE 'training_programs.%' AND p.is_active = true
WHERE r.is_system = true AND r.organization_id IS NULL
  AND r.code IN ('platform_super_admin', 'platform_admin')
ON CONFLICT DO NOTHING;

-- Gym Owner & Org Admin (Gym Manager org-wide): ALL EXCEPT manage_global
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code LIKE 'training_programs.%' AND p.is_active = true
WHERE r.is_system = true AND r.organization_id IS NULL
  AND r.code IN ('org_owner', 'org_admin')
  AND p.code <> 'training_programs.exercises.manage_global'
ON CONFLICT DO NOTHING;

-- Granular operational roles
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM (VALUES
  -- branch_manager (Gym Manager at branch scope)
  ('branch_manager', 'training_programs.exercises.view'),
  ('branch_manager', 'training_programs.exercises.create'),
  ('branch_manager', 'training_programs.exercises.update'),
  ('branch_manager', 'training_programs.programs.view'),
  ('branch_manager', 'training_programs.assessments.view'),
  ('branch_manager', 'training_programs.assessments.create'),
  ('branch_manager', 'training_programs.assessments.update'),
  ('branch_manager', 'training_programs.assessments.submit'),
  ('branch_manager', 'training_programs.assessments.approve'),
  ('branch_manager', 'training_programs.assessments.reject'),
  ('branch_manager', 'training_programs.assignments.view'),
  ('branch_manager', 'training_programs.assignments.create'),
  ('branch_manager', 'training_programs.assignments.customize'),
  ('branch_manager', 'training_programs.assignments.cancel'),
  ('branch_manager', 'training_programs.assignments.change_primary_trainer'),
  ('branch_manager', 'training_programs.assignments.manage_supporting_trainers'),
  ('branch_manager', 'training_programs.assignments.pause'),
  ('branch_manager', 'training_programs.assignments.resume'),
  ('branch_manager', 'training_programs.assignments.extend'),
  ('branch_manager', 'training_programs.assignments.complete'),
  ('branch_manager', 'training_programs.workouts.view'),
  ('branch_manager', 'training_programs.workouts.review'),
  ('branch_manager', 'training_programs.progress.view_assigned'),
  ('branch_manager', 'training_programs.reports.view'),
  ('branch_manager', 'training_programs.audit.view'),

  -- operations_manager
  ('operations_manager', 'training_programs.exercises.view'),
  ('operations_manager', 'training_programs.exercises.create'),
  ('operations_manager', 'training_programs.exercises.update'),
  ('operations_manager', 'training_programs.programs.view'),
  ('operations_manager', 'training_programs.programs.create'),
  ('operations_manager', 'training_programs.programs.update'),
  ('operations_manager', 'training_programs.versions.manage'),
  ('operations_manager', 'training_programs.goals.manage'),
  ('operations_manager', 'training_programs.assessments.view'),
  ('operations_manager', 'training_programs.assignments.view'),
  ('operations_manager', 'training_programs.workouts.view'),
  ('operations_manager', 'training_programs.progress.view_assigned'),
  ('operations_manager', 'training_programs.reports.view'),

  -- trainer_manager (Head Trainer)
  ('trainer_manager', 'training_programs.exercises.view'),
  ('trainer_manager', 'training_programs.exercises.create'),
  ('trainer_manager', 'training_programs.exercises.update'),
  ('trainer_manager', 'training_programs.exercises.archive'),
  ('trainer_manager', 'training_programs.exercises.manage_categories'),
  ('trainer_manager', 'training_programs.exercises.manage_equipment'),
  ('trainer_manager', 'training_programs.exercises.manage_muscles'),
  ('trainer_manager', 'training_programs.programs.view'),
  ('trainer_manager', 'training_programs.programs.create'),
  ('trainer_manager', 'training_programs.programs.update'),
  ('trainer_manager', 'training_programs.programs.publish'),
  ('trainer_manager', 'training_programs.programs.archive'),
  ('trainer_manager', 'training_programs.versions.manage'),
  ('trainer_manager', 'training_programs.goals.manage'),
  ('trainer_manager', 'training_programs.assessments.view'),
  ('trainer_manager', 'training_programs.assessments.create'),
  ('trainer_manager', 'training_programs.assessments.update'),
  ('trainer_manager', 'training_programs.assessments.submit'),
  ('trainer_manager', 'training_programs.assessments.approve'),
  ('trainer_manager', 'training_programs.assessments.reject'),
  ('trainer_manager', 'training_programs.assignments.view'),
  ('trainer_manager', 'training_programs.assignments.create'),
  ('trainer_manager', 'training_programs.assignments.customize'),
  ('trainer_manager', 'training_programs.assignments.cancel'),
  ('trainer_manager', 'training_programs.assignments.change_primary_trainer'),
  ('trainer_manager', 'training_programs.assignments.manage_supporting_trainers'),
  ('trainer_manager', 'training_programs.assignments.pause'),
  ('trainer_manager', 'training_programs.assignments.resume'),
  ('trainer_manager', 'training_programs.assignments.extend'),
  ('trainer_manager', 'training_programs.assignments.complete'),
  ('trainer_manager', 'training_programs.workouts.view'),
  ('trainer_manager', 'training_programs.workouts.log_assigned_members'),
  ('trainer_manager', 'training_programs.workouts.review'),
  ('trainer_manager', 'training_programs.workouts.correct'),
  ('trainer_manager', 'training_programs.progress.view_assigned'),
  ('trainer_manager', 'training_programs.reports.view'),
  ('trainer_manager', 'training_programs.audit.view'),

  -- trainer (STRICTLY NO assignments.create, NO manage_global, NO settings.manage, NO approve/reject)
  ('trainer', 'training_programs.exercises.view'),
  ('trainer', 'training_programs.programs.view'),
  ('trainer', 'training_programs.assessments.view'),
  ('trainer', 'training_programs.assessments.create'),
  ('trainer', 'training_programs.assessments.update'),
  ('trainer', 'training_programs.assessments.submit'),
  ('trainer', 'training_programs.assignments.view'),
  ('trainer', 'training_programs.assignments.customize'),
  ('trainer', 'training_programs.workouts.view'),
  ('trainer', 'training_programs.workouts.log_assigned_members'),
  ('trainer', 'training_programs.workouts.review'),
  ('trainer', 'training_programs.progress.view_assigned'),

  -- member (own records ONLY)
  ('member', 'training_programs.exercises.view'),
  ('member', 'training_programs.assessments.view'),
  ('member', 'training_programs.assignments.view'),
  ('member', 'training_programs.workouts.view'),
  ('member', 'training_programs.workouts.log_own'),
  ('member', 'training_programs.progress.view_own'),

  -- auditor & security_officer
  ('auditor', 'training_programs.exercises.view'),
  ('auditor', 'training_programs.programs.view'),
  ('auditor', 'training_programs.assessments.view'),
  ('auditor', 'training_programs.assignments.view'),
  ('auditor', 'training_programs.workouts.view'),
  ('auditor', 'training_programs.reports.view'),
  ('auditor', 'training_programs.audit.view'),
  ('security_officer', 'training_programs.audit.view')
) AS v(role_code, perm_code)
JOIN public.roles r ON r.code = v.role_code AND r.is_system = true AND r.organization_id IS NULL
JOIN public.permissions p ON p.code = v.perm_code
ON CONFLICT DO NOTHING;

COMMIT;
