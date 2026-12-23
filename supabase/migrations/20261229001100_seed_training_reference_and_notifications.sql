-- =============================================================================
-- Migration 20261229001100: Seed Training Reference Data & Notifications
-- - Strictly idempotent (ON CONFLICT DO NOTHING).
-- - Seeds global exercise categories, muscle groups, exercise equipment,
--   training goals, starter global exercises, default org settings, and
--   19 training notification definitions.
-- =============================================================================

BEGIN;

-- 1. Exercise Categories (global) ---------------------------------------------
INSERT INTO public.exercise_categories (organization_id, code, name, name_ar, sort_order, is_system)
SELECT NULL, v.code, v.name, v.name_ar, v.sort_order, true
FROM (VALUES
  ('compound_strength', 'Compound Strength', 'قوة مركبة', 10),
  ('isolation_strength', 'Isolation Strength', 'قوة عزل', 20),
  ('cardio_conditioning', 'Cardio & Conditioning', 'كارديو ولياقة', 30),
  ('bodyweight_calisthenics', 'Bodyweight & Calisthenics', 'وزن الجسم', 40),
  ('mobility_warmup', 'Mobility & Warm-Up', 'مرونة وإحماء', 50),
  ('flexibility_stretching', 'Flexibility & Stretching', 'إطالة', 60),
  ('core_stability', 'Core & Stability', 'ثبات الجذع', 70),
  ('plyometrics_power', 'Plyometrics & Power', 'قوة انفجارية', 80)
) AS v(code, name, name_ar, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.exercise_categories ec WHERE ec.organization_id IS NULL AND ec.code = v.code
);

-- 2. Muscle Groups (global) ---------------------------------------------------
INSERT INTO public.muscle_groups (organization_id, code, name, name_ar, body_region, sort_order, is_system)
SELECT NULL, v.code, v.name, v.name_ar, v.region, v.sort_order, true
FROM (VALUES
  ('chest', 'Chest', 'الصدر', 'upper_body', 10),
  ('back', 'Back', 'الظهر', 'upper_body', 20),
  ('shoulders', 'Shoulders', 'الأكتاف', 'upper_body', 30),
  ('biceps', 'Biceps', 'البايسبس', 'upper_body', 40),
  ('triceps', 'Triceps', 'الترايسبس', 'upper_body', 50),
  ('forearms', 'Forearms', 'الساعدين', 'upper_body', 60),
  ('quadriceps', 'Quadriceps', 'الأفخاذ الأمامية', 'lower_body', 70),
  ('hamstrings', 'Hamstrings', 'الأفخاذ الخلفية', 'lower_body', 80),
  ('glutes', 'Glutes', 'الأرداف', 'lower_body', 90),
  ('calves', 'Calves', 'السمانة', 'lower_body', 100),
  ('core_abs', 'Core & Abs', 'البطن والجذع', 'core', 110),
  ('lower_back', 'Lower Back', 'أسفل الظهر', 'core', 120),
  ('cardiovascular', 'Cardiovascular System', 'الجهاز القلبي الوعائي', 'cardio', 130),
  ('full_body', 'Full Body', 'الجسم كامل', 'full_body', 140)
) AS v(code, name, name_ar, region, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.muscle_groups mg WHERE mg.organization_id IS NULL AND mg.code = v.code
);

-- 3. Exercise Equipment (global) ----------------------------------------------
INSERT INTO public.exercise_equipment (organization_id, code, name, name_ar, is_system)
SELECT NULL, v.code, v.name, v.name_ar, true
FROM (VALUES
  ('bodyweight', 'Bodyweight', 'وزن الجسم'),
  ('barbell', 'Barbell', 'بار'),
  ('dumbbell', 'Dumbbell', 'دامبل'),
  ('kettlebell', 'Kettlebell', 'كيتلبيل'),
  ('cable_machine', 'Cable Machine', 'جهاز كابل'),
  ('smith_machine', 'Smith Machine', 'سميث ماشين'),
  ('resistance_band', 'Resistance Band', 'حبل مقاومة'),
  ('pull_up_bar', 'Pull-Up Bar', 'عقلة'),
  ('bench', 'Bench', 'بنش'),
  ('treadmill', 'Treadmill', 'سير جري'),
  ('rowing_machine', 'Rowing Machine', 'جهاز تجديف'),
  ('stationary_bike', 'Stationary Bike', 'دراجة ثابتة'),
  ('yoga_mat', 'Mat', 'سجادة تمرين')
) AS v(code, name, name_ar)
WHERE NOT EXISTS (
  SELECT 1 FROM public.exercise_equipment eq WHERE eq.organization_id IS NULL AND eq.code = v.code
);

-- 4. Training Goals (global) --------------------------------------------------
INSERT INTO public.training_goals (organization_id, code, name, name_ar, sort_order, is_system)
SELECT NULL, v.code, v.name, v.name_ar, v.sort_order, true
FROM (VALUES
  ('fat_loss', 'Fat Loss', 'حرق الدهون', 10),
  ('hypertrophy', 'Muscle Hypertrophy', 'تضخيم العضلات', 20),
  ('strength', 'Maximal Strength', 'زيادة القوة', 30),
  ('endurance', 'Cardiovascular Endurance', 'التحمل القلبي', 40),
  ('mobility', 'Mobility & Joint Health', 'المرونة وصحة المفاصل', 50),
  ('flexibility', 'Flexibility', 'الإطالة', 60),
  ('general_fitness', 'General Fitness', 'اللياقة العامة', 70),
  ('athletic_performance', 'Athletic Performance', 'الأداء الرياضي', 80)
) AS v(code, name, name_ar, sort_order)
WHERE NOT EXISTS (
  SELECT 1 FROM public.training_goals tg WHERE tg.organization_id IS NULL AND tg.code = v.code
);

-- 5. Starter Global Exercises -------------------------------------------------
INSERT INTO public.exercises (
  organization_id, category_id, equipment_id, code, name, name_ar,
  description, instructions, safety_instructions,
  exercise_type, difficulty_level, default_measurement_type, status
)
SELECT
  NULL,
  c.id,
  eq.id,
  v.code,
  v.name,
  v.name_ar,
  v.description,
  v.instructions,
  v.safety,
  v.ex_type,
  v.diff,
  v.measure,
  'active'
FROM (VALUES
  ('compound_strength', 'barbell', 'barbell_back_squat', 'Barbell Back Squat', 'سكوات خلفي بالبار', 'Foundational lower-body compound lift.', 'Brace core, descend with knees tracking toes until thighs reach parallel, drive through mid-foot.', 'Keep spine neutral and use safety pins.', 'strength', 'intermediate', 'reps_weight'),
  ('compound_strength', 'barbell', 'barbell_bench_press', 'Barbell Bench Press', 'بنش برس بالبار', 'Primary horizontal pushing strength movement.', 'Retract scapulae, lower bar to mid-chest under control, press straight up.', 'Use a spotter or safety arms on heavy sets.', 'strength', 'intermediate', 'reps_weight'),
  ('compound_strength', 'barbell', 'barbell_deadlift', 'Barbell Deadlift', 'ديدليفت بالبار', 'Posterior-chain hinge pulling movement.', 'Set bar over mid-foot, brace lats and core, push floor away keeping bar close.', 'Avoid rounding the lumbar spine.', 'strength', 'intermediate', 'reps_weight'),
  ('compound_strength', 'dumbbell', 'dumbbell_shoulder_press', 'Dumbbell Shoulder Press', 'ضغط كتف بالدامبل', 'Overhead pressing exercise for shoulder strength.', 'Press dumbbells overhead without excessive lower-back arch; lower smoothly.', 'Stop if experiencing sharp shoulder impingement.', 'strength', 'beginner', 'reps_weight'),
  ('compound_strength', 'cable_machine', 'lat_pulldown', 'Lat Pulldown', 'سحب علوي', 'Vertical pulling movement for upper back.', 'Pull bar smoothly to upper chest while squeezing shoulder blades down.', 'Avoid swinging the torso excessively.', 'strength', 'beginner', 'reps_weight'),
  ('bodyweight_calisthenics', 'bodyweight', 'push_up', 'Push-Up', 'ضغط', 'Bodyweight horizontal pushing exercise.', 'Maintain straight plank line, lower chest near floor, press up fully.', 'Modify on knees or incline if hips sag.', 'bodyweight', 'beginner', 'reps_only'),
  ('core_stability', 'yoga_mat', 'forearm_plank', 'Forearm Plank', 'بلانك', 'Isometric core stabilization hold.', 'Elbows under shoulders, glutes and abs engaged, breathe steadily.', 'Do not let lower back sag toward the mat.', 'bodyweight', 'beginner', 'duration'),
  ('cardio_conditioning', 'treadmill', 'treadmill_run', 'Treadmill Run', 'جري على السير', 'Aerobic running conditioning interval or steady state.', 'Maintain upright posture and consistent cadence at prescribed pace/incline.', 'Attach safety clip when running fast.', 'cardio', 'all_levels', 'distance_duration'),
  ('cardio_conditioning', 'rowing_machine', 'rowing_intervals', 'Rowing Machine Intervals', 'تجديف متقطع', 'Full-body cardiovascular conditioning.', 'Drive with legs, hinge torso, pull handle to lower ribs, reverse sequence.', 'Maintain neutral back on catch.', 'cardio', 'all_levels', 'distance_duration'),
  ('mobility_warmup', 'yoga_mat', 'worlds_greatest_stretch', 'World''s Greatest Stretch', 'إطالة الحركة الشاملة', 'Dynamic hip, thoracic, and hamstring mobility drill.', 'Step into deep lunge, place inside hand down, rotate opposite arm skyward.', 'Move smoothly within pain-free range.', 'mobility', 'all_levels', 'rounds_duration')
) AS v(cat_code, eq_code, code, name, name_ar, description, instructions, safety, ex_type, diff, measure)
JOIN public.exercise_categories c ON c.organization_id IS NULL AND c.code = v.cat_code
LEFT JOIN public.exercise_equipment eq ON eq.organization_id IS NULL AND eq.code = v.eq_code
WHERE NOT EXISTS (
  SELECT 1 FROM public.exercises ex WHERE ex.organization_id IS NULL AND ex.code = v.code
);

-- Link primary/secondary muscle groups for starter global exercises
INSERT INTO public.exercise_muscle_groups (exercise_id, muscle_group_id, muscle_role)
SELECT ex.id, mg.id, v.role
FROM (VALUES
  ('barbell_back_squat', 'quadriceps', 'primary'),
  ('barbell_back_squat', 'glutes', 'secondary'),
  ('barbell_bench_press', 'chest', 'primary'),
  ('barbell_bench_press', 'triceps', 'secondary'),
  ('barbell_deadlift', 'hamstrings', 'primary'),
  ('barbell_deadlift', 'lower_back', 'secondary'),
  ('dumbbell_shoulder_press', 'shoulders', 'primary'),
  ('dumbbell_shoulder_press', 'triceps', 'secondary'),
  ('lat_pulldown', 'back', 'primary'),
  ('lat_pulldown', 'biceps', 'secondary'),
  ('push_up', 'chest', 'primary'),
  ('push_up', 'triceps', 'secondary'),
  ('forearm_plank', 'core_abs', 'primary'),
  ('treadmill_run', 'cardiovascular', 'primary'),
  ('rowing_intervals', 'cardiovascular', 'primary'),
  ('rowing_intervals', 'full_body', 'secondary'),
  ('worlds_greatest_stretch', 'full_body', 'primary')
) AS v(ex_code, mg_code, role)
JOIN public.exercises ex ON ex.organization_id IS NULL AND ex.code = v.ex_code
JOIN public.muscle_groups mg ON mg.organization_id IS NULL AND mg.code = v.mg_code
ON CONFLICT (exercise_id, muscle_group_id) DO NOTHING;

-- 6. Default org-level training_program_settings for all existing orgs --------
INSERT INTO public.training_program_settings (
  organization_id,
  branch_id,
  assessment_validity_mode,
  assessment_validity_days,
  require_assessment_approval,
  require_assessment_maker_checker,
  allow_reassessment,
  allow_multiple_active_programs,
  require_primary_trainer,
  allow_supporting_trainers,
  allow_cross_branch_assignments,
  require_active_member_status,
  require_active_subscription,
  allow_assessment_reuse_if_valid,
  block_on_schedule_conflicts,
  enable_snapshot_customization,
  enable_customization_after_first_workout,
  require_change_reason,
  allow_trainer_customization,
  require_head_trainer_approval_for_changes,
  allow_member_workout_logging,
  allow_trainer_workout_logging,
  enable_trainer_review,
  allow_workout_correction_with_audit,
  review_reminder_hours,
  enable_manual_pause,
  enable_manual_resume,
  enable_extension,
  max_extension_days,
  require_pause_reason,
  require_extension_reason
)
SELECT
  o.id,
  NULL,
  'no_expiry',
  NULL,
  true,
  false,
  true,
  true,
  true,
  true,
  false,
  true,
  true,
  true,
  false,
  true,
  true,
  false,
  true,
  false,
  true,
  true,
  true,
  true,
  48,
  true,
  true,
  true,
  180,
  true,
  true
FROM public.organizations o
WHERE NOT EXISTS (
  SELECT 1 FROM public.training_program_settings s
  WHERE s.organization_id = o.id AND s.branch_id IS NULL
);

-- 7. Notification Definitions (19 events from Section 8.6 & 14) ---------------
INSERT INTO public.notification_definitions (code, name, channel, subject_template, body_template) VALUES
  ('training.assessment_approved', 'Assessment Approved', 'in_app', 'Assessment approved', 'Member assessment {{assessment_number}} has been approved.'),
  ('training.assessment_rejected', 'Assessment Rejected', 'in_app', 'Assessment rejected', 'Member assessment {{assessment_number}} was rejected: {{reason}}.'),
  ('training.assessment_expiring', 'Assessment Expiring Soon', 'in_app', 'Assessment expiring soon', 'Assessment {{assessment_number}} expires on {{expires_at}}.'),
  ('training.program_assigned', 'Training Program Assigned', 'in_app', 'New training program assigned', 'Program {{program_name}} has been assigned starting {{start_date}}.'),
  ('training.program_scheduled_start', 'Program Starting Soon', 'in_app', 'Program starting soon', 'Your program {{program_name}} starts on {{start_date}}.'),
  ('training.program_activated', 'Program Activated', 'in_app', 'Training program active', 'Program {{program_name}} is now active.'),
  ('training.program_customized', 'Program Customized', 'in_app', 'Training program updated', 'Your program {{program_name}} has been customized by {{actor_name}}.'),
  ('training.primary_trainer_changed', 'Primary Trainer Changed', 'in_app', 'Primary trainer updated', 'Primary trainer for {{program_name}} has been updated.'),
  ('training.supporting_trainer_changed', 'Supporting Trainer Updated', 'in_app', 'Supporting trainers updated', 'Supporting trainer assignments for {{program_name}} were updated.'),
  ('training.workout_scheduled', 'Workout Scheduled', 'in_app', 'Workout scheduled', 'Workout {{session_name}} is scheduled for {{scheduled_date}}.'),
  ('training.workout_missed', 'Workout Missed', 'in_app', 'Workout missed', 'Workout {{session_name}} scheduled for {{scheduled_date}} was missed.'),
  ('training.workout_completed', 'Workout Completed', 'in_app', 'Workout completed', 'Workout {{session_name}} has been completed.'),
  ('training.review_pending', 'Trainer Review Pending', 'in_app', 'Workout ready for review', 'Completed workout {{session_name}} is awaiting trainer review.'),
  ('training.review_completed', 'Trainer Review Completed', 'in_app', 'Trainer feedback received', 'Your trainer reviewed workout {{session_name}} ({{review_status}}).'),
  ('training.program_paused', 'Program Paused', 'in_app', 'Training program paused', 'Program {{program_name}} was paused: {{reason}}.'),
  ('training.program_resumed', 'Program Resumed', 'in_app', 'Training program resumed', 'Program {{program_name}} has been resumed.'),
  ('training.program_extended', 'Program Extended', 'in_app', 'Training program extended', 'Program {{program_name}} end date extended to {{new_end_date}}.'),
  ('training.program_completed', 'Program Completed', 'in_app', 'Training program completed', 'Program {{program_name}} has been marked completed.'),
  ('training.program_cancelled', 'Program Cancelled', 'in_app', 'Training program cancelled', 'Program {{program_name}} was cancelled: {{reason}}.')
ON CONFLICT (code) DO NOTHING;

COMMIT;
