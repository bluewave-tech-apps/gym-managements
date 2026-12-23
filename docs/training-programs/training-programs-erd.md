# Training Programs — Entity-Relationship Diagram

```mermaid
erDiagram
    organizations ||--o{ training_program_settings : configures
    organizations ||--o{ training_number_sequences : numbers
    organizations ||--o{ exercises : owns_custom
    exercise_categories ||--o{ exercises : classifies
    exercise_equipment ||--o{ exercises : uses
    exercises ||--o{ exercise_muscle_groups : targets
    muscle_groups ||--o{ exercise_muscle_groups : targeted_by
    exercises ||--o{ exercises : cloned_from

    training_programs ||--o{ training_program_versions : versions
    training_program_versions ||--o{ training_program_goals : requires
    training_goals ||--o{ training_program_goals : linked_to
    training_program_versions ||--o{ training_program_phases : contains
    training_program_versions ||--o{ training_program_weeks : contains
    training_program_phases ||--o{ training_program_weeks : groups
    training_program_weeks ||--o{ training_program_sessions : schedules
    training_program_sessions ||--o{ training_session_exercises : prescribes
    exercises ||--o{ training_session_exercises : prescribed_as

    members ||--o{ member_training_assessments : assessed_via
    member_training_assessments ||--o{ member_assessment_goals : selects
    member_training_assessments ||--o{ member_assessment_metrics : records

    members ||--o{ member_training_programs : assigned
    member_training_assessments ||--o{ member_training_programs : authorizes
    training_program_versions ||--o{ member_training_programs : snapshot_source
    branches ||--o{ member_training_programs : hosted_at

    member_training_programs ||--o{ member_program_trainers : supervised_by
    trainers ||--o{ member_program_trainers : supervises
    member_training_programs ||--o{ member_program_phases : snapshots
    member_program_phases ||--o{ member_program_weeks : groups
    member_program_weeks ||--o{ member_program_sessions : schedules
    member_program_sessions ||--o{ member_program_exercises : prescribes

    member_training_programs ||--o{ member_workout_sessions : executes
    member_program_sessions ||--o{ member_workout_sessions : materializes
    member_workout_sessions ||--o{ member_exercise_logs : logs
    member_exercise_logs ||--o{ member_exercise_set_logs : records_sets
    member_workout_sessions ||--o{ trainer_program_reviews : reviewed_by

    member_training_programs ||--o{ member_program_status_history : tracks_status
    member_training_programs ||--o{ member_program_pause_periods : pauses
    member_training_programs ||--o{ member_program_extensions : extends
    member_training_programs ||--o{ training_program_audit_logs : audits
```
