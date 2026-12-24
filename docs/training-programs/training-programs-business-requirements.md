# Training Programs — Business Requirements

1. Maintain a two-tier Exercise Library (Global System + Gym Custom) with clone-from-global and archive-only historical preservation.
2. Build versioned Training Program Templates (Programs → Versions → Goals / Phases / Weeks → Sessions → Flexible Exercise Prescriptions) with immutable published versions.
3. Require an approved, non-expired Member Assessment prior to any program assignment (validity configured per organization; `NULL` = no expiry).
4. Clone published template versions into independent Member Training Program Snapshots with manual start date (`Scheduled` vs `Active`) and inclusive `planned_end_date`.
5. Support exactly one active Primary Trainer and 0..N Supporting Trainers per member program.
6. Allow multiple active programs per member with proactive conflict warnings.
7. Permit full snapshot customization with complete field-level audit history.
8. Enable direct Member workout logging without approval blockers, plus independent Trainer review.
9. Provide manual Pause, Resume, and separate Extension operations (pause never auto-extends).
10. Deliver real-data progress analytics, configurable settings, append-only audit logs, notifications, and granular RBAC/RLS.
