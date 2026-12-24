# Training Programs — Validation Rules

- **Exercises:** `code` matches `^[a-z][a-z0-9_-]{1,63}$`; at least 1 primary muscle group; `video_url` must start with `https://`; media uploads validated by MIME allowlist, size limit (`10 MB` image / `50 MB` video), and **magic-byte signatures**.
- **Prescriptions:** Flexible validation by `measurement_type` (`reps_weight`, `reps_only`, `duration`, `distance_duration`, `rounds_duration`, `rpe_duration`, `custom`); `minReps <= maxReps`; positive sets/reps/duration/distance; non-negative rest/weight; RPE in `1..10`.
- **Publishing:** Requires `status = 'draft'`, ≥1 goal, ≥1 week, ≥1 session, and valid prescriptions on every non-rest exercise. Published versions and their children are locked by DB triggers.
- **Assessments:** Requires active member, active branch, primary goal, date, fitness level. Approval respects optional maker-checker toggle (`requireAssessmentMakerChecker`). Expiry computed from `approved_at`.
- **Assignments:** Strictly requires `assignments.create`, active member, valid approved assessment belonging to selected member, published version of non-archived program, active branch-eligible primary + supporting trainers, no duplicate trainers, idempotency key support.
- **Lifecycle:** Pause blocked if paused/completed/cancelled (never auto-extends `planned_end_date`); Resume allowed only from `paused`; Extension requires `newEndDate > currentEndDate` and respects `maxExtensionDays`.
- **Workouts:** Flexible actual validation by `measurement_type`; completion never blocked by trainer review; post-completion edits require `workouts.correct` and write `training_workout_corrected` security event.
