# Training Programs — RBAC Matrix

All 41 new 3-segment permissions live alongside the 6 existing 2-segment permissions via dual-catalog guards in `src/server/training-programs/permissions.ts`. Explicit `override_deny` on ANY alias blocks access immediately.

| Domain | `platform_super_admin` | `org_owner` / `org_admin` | `branch_manager` | `trainer_manager` (Head Trainer) | `trainer` | `member` |
|---|---|---|---|---|---|---|
| Exercises (org) | All | All | view/create/update | All | view | view |
| `exercises.manage_global` | **Yes** | No | No | No | No | No |
| Programs & Versions | All | All | view | All | view | No |
| Assessments | All | All | All (branch) | All | view/create/update/submit | view own |
| `assignments.create` | **Yes** | **Yes** | **Yes** (branch) | **Yes** | **No** | **No** |
| `assignments.customize` | Yes | Yes | Yes | Yes | Yes (assigned) | No |
| Lifecycle (`pause/resume/extend/complete/cancel`) | Yes | Yes | Yes | Yes | No | No |
| Workouts | All | All | view/review | All | view/log_assigned/review | view/log_own |
| Progress & Reports | All | All | assigned + reports | assigned + reports | view_assigned | view_own |
| Settings & Audit | All | All | audit (branch) | audit | No | No |
