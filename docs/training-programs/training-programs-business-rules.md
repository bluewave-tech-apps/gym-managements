# Training Programs — Business Rules

| Area | Approved Rule |
|---|---|
| Program Architecture | Template + Independent Member Snapshot |
| Program Customization | Full Customization + Full Audit History |
| Assignment Authority | Gym Manager (`org_owner`, `org_admin`, `branch_manager`) + Head Trainer (`trainer_manager`). Trainers CANNOT assign by default. |
| Exercise Library | Global (`organization_id IS NULL`) + Gym Custom (`organization_id`) + clone-from-global |
| Active Programs | Multiple active programs permitted with conflict warnings |
| Assessment | Mandatory approved & non-expired assessment before assignment |
| Assessment Validity | Gym-configurable (`no_expiry` / `NULL` or `days_from_approval` from `approved_at`) |
| Duration & Dates | Inclusive `planned_end_date = start_date + (duration_weeks * 7) - 1 days` |
| Start Date | Manual; future = `scheduled`, today/past = `active` |
| Trainers | Exactly 1 active Primary Trainer + 0..N Supporting Trainers (no duplicates) |
| Workout Tracking | Member logs directly; Trainers can log for assigned members |
| Trainer Review | Independent of workout completion (`pending` / `reviewed` / `needs_attention`) |
| Pause / Resume / Extend | Manual Pause (never auto-extends), Manual Resume, Separate Extension |
