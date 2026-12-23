# Training Programs — Migration Plan

All migrations are **additive**, **SQL-first**, and located in `supabase/migrations/`:

| Migration | Purpose |
|---|---|
| `20261229000100_training_programs_extensions_and_settings.sql` | Preconditions, additive columns on `training_programs`, `training_program_settings`, `training_number_sequences` |
| `20261229000200_exercise_library_schema.sql` | `exercise_categories`, `muscle_groups`, `exercise_equipment`, `exercises`, `exercise_muscle_groups` |
| `20261229000300_program_templates_versioning_schema.sql` | `training_goals`, `training_program_versions`, `training_program_goals`, phases, weeks, sessions, session exercises |
| `20261229000400_member_assessments_schema.sql` | `member_training_assessments`, `member_assessment_goals`, `member_assessment_metrics` |
| `20261229000500_member_program_snapshots_schema.sql` | `member_training_programs`, `member_program_trainers`, snapshot phases/weeks/sessions/exercises |
| `20261229000600_workout_tracking_reviews_schema.sql` | `member_workout_sessions`, `member_exercise_logs`, `member_exercise_set_logs`, `trainer_program_reviews` |
| `20261229000700_training_programs_lifecycle_audit_schema.sql` | `member_program_status_history`, `member_program_pause_periods`, `member_program_extensions`, `training_program_audit_logs` |
| `20261229000800_training_programs_triggers_and_functions.sql` | `updated_at`, append-only immutability, published version locks, integrity trigger, sequence helper, RLS helpers, publish validator |
| `20261229000900_training_programs_rbac_and_catalog.sql` | 41 new 3-segment permissions (+ 6 existing = 47), 25 new screens (+ 3 existing = 28), least-privilege role grants |
| `20261229001000_training_programs_rls_and_storage.sql` | RLS on all 31 tables, private `exercise-media` bucket, widened `security_events_type_chk` (preserving all 66 existing values) |
| `20261229001100_seed_training_reference_and_notifications.sql` | Idempotent seed catalogs, 10 starter global exercises, default org settings, 19 notification definitions |
| `20261229001200_verify_training_programs_schema.sql` | Structural assertions verifying tables, RLS, FK preservation, permission counts, and RBAC invariants |

## Apply Order (PowerShell)
Run as `supabase_admin` (owner of `gym` database tables) with `-v ON_ERROR_STOP=1`:
```powershell
Get-ChildItem "supabase\migrations\20261229*.sql" | Sort-Object Name | ForEach-Object {
  Get-Content -Raw -Encoding UTF8 $_.FullName |
    docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
}
```

## Rollback Strategy
Because all migrations are strictly additive and no existing columns/tables were dropped or altered destructively, rolling back before production usage only requires dropping the 31 new tables (reverse dependency order), removing `tp_current_published_version_fk` + new nullable columns on `training_programs`, and deleting the `exercise-media` bucket. Existing `classes`, `members`, `trainers`, and `training_programs` rows remain unaffected.
