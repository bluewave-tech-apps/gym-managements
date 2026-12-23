# Training Programs — Database Design

## Conventions
- **PostgreSQL 17.6**, Prisma `7.10.1` (`@prisma/adapter-pg`), SQL-first migrations in `supabase/migrations/`.
- **Tenant scoping:** `organization_id UUID` + composite `UNIQUE (organization_id, id)` on parent entities.
- **No PostgreSQL enums in `public`:** All statuses and categories use `TEXT` + explicit `CHECK` constraints.
- **Global + org catalogs:** Nullable `organization_id` with separate partial unique indexes (`WHERE organization_id IS NULL` vs `WHERE organization_id IS NOT NULL`).
- **Immutability & audit:** `app_security.set_updated_at()` on mutable tables, `app_security.prevent_log_mutation()` on append-only history/audit/review tables, and version immutability triggers on published `training_program_versions` and their children.

## Reused / Extended Existing Tables
- `public.training_programs`: Extended additively with `program_kind`, `current_published_version_id`, `target_fitness_level`, `estimated_duration_weeks`, `days_per_week`, `estimated_session_minutes`, `cover_image_path`, `archived_at`, `updated_by`. Hard FK from `public.classes.training_program_id` is preserved intact.
- `public.training_program_categories` (10 system rows) & `public.training_levels` (4 system rows): Reused directly.
- `public.member_medical_profiles`: **Not duplicated** — read-only integration gated by `members.view_medical`.

## 31 New Tables by Domain
1. **Settings & Sequences:** `training_program_settings`, `training_number_sequences`.
2. **Exercise Library:** `exercise_categories`, `muscle_groups`, `exercise_equipment` (optional FK to `equipment_categories`), `exercises` (with `source_global_exercise_id` clone tracking), `exercise_muscle_groups`.
3. **Program Templates & Versioning:** `training_goals`, `training_program_versions`, `training_program_goals`, `training_program_phases`, `training_program_weeks`, `training_program_sessions`, `training_session_exercises`.
4. **Assessments:** `member_training_assessments`, `member_assessment_goals`, `member_assessment_metrics`.
5. **Member Program Snapshots:** `member_training_programs`, `member_program_trainers`, `member_program_phases`, `member_program_weeks`, `member_program_sessions`, `member_program_exercises`.
6. **Workout Tracking & Reviews:** `member_workout_sessions`, `member_exercise_logs`, `member_exercise_set_logs`, `trainer_program_reviews`.
7. **Lifecycle & Audit:** `member_program_status_history`, `member_program_pause_periods`, `member_program_extensions`, `training_program_audit_logs`.

## Key Integrity Partial Unique Indexes
- `uq_mpt_one_active_primary`: at most 1 active primary trainer per member program.
- `uq_mpt_one_active_trainer_per_program`: prohibits duplicate active trainer rows (and prevents primary trainer from also being active supporting trainer).
- `uq_mppp_one_open_pause`: at most 1 open pause period per member program.
- `uq_mws_prog_session_date`: prevents duplicate on-demand workout session stubs for the same snapshot session + date.
- `uq_mtp_idempotency`: prevents duplicate assignment creation on retried requests.
- `uq_tpg_one_primary` / `uq_mag_one_primary`: at most 1 primary goal per version / assessment.
- `uq_tps_org_default` / `uq_tps_org_branch`: 1 org default + at most 1 override per branch.

## Private Storage Bucket
- `exercise-media` (`public = false`, 50 MB limit, allowed MIME types: `image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/webm`).
