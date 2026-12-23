# Training Programs — Prisma Models & Migration Notes

- **Prisma Version:** `7.10.1` (`@prisma/adapter-pg`, `previewFeatures = ["partialIndexes"]`).
- **Total Models After Phase 1:** `217` (up from `186`; `+31` new public tables).
- **Generated Client Path:** `src/server/db/generated/prisma/`.
- **Important Runtime Rule:** Prisma connects with database-level privileges and bypasses RLS. Every server query **must** explicitly filter by server-resolved `organization_id` (and `branch_id` / trainer / member scope where applicable).

## Prisma 7 `db pull` Back-Relation Note
Because `previewFeatures = ["partialIndexes"]` causes `prisma db pull` to occasionally infer partial-unique-index child tables as `1:1` (`model?`) instead of `1:N` (`model[]`) on the parent model, always verify with `pnpm db:validate` after pulling and keep array back-relations on:
- `member_training_assessments.member_assessment_goals[]`
- `member_training_programs.member_program_pause_periods[]`
- `member_training_programs.member_program_trainers[]`
- `training_program_versions.training_program_goals[]`
- `organizations.training_program_settings[]` / `branches.training_program_settings[]`

## Naming Notes
- Constraint prefixes `mtasm_*` (`member_training_assessments`) and `mpex_*` (`member_program_exercises`) avoid collisions with pre-existing `mta_org_id_key` (`member_tag_assignments`) and `mpe_org_id_key` (`membership_plan_entitlements`).
