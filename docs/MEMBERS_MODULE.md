# Members Management Module

Production documentation for the **Members Management Module** in `gym-managements` (branch `feat/members-management`).

## 1. Module Ownership & Boundaries

| Owns (Members Management) | Read-Only Integrations (Other Modules) |
| --- | --- |
| Member identity (`members`), sequential `member_number` | Membership Plans & Subscriptions (`membership_subscriptions`) |
| Normalized contacts (`member_contacts`), addresses (`member_addresses`) | Payments & Refunds (`payments`, `payment_refunds`) |
| Emergency contacts (`member_emergency_contacts`) | Attendance check-in/out (`attendance_records`) |
| Guardians (`member_guardians`, `member_guardian_relationships`) | Access Control & QR (`membership_access_attempts`, `member_credentials`) |
| Restricted medical profile (`member_medical_profiles`) | Notifications (`notifications`) |
| Private documents (`member_documents`, `member_document_types`) | Centralized Audit & Security (`audit_logs`, `security_events`) |
| Versioned consents (`member_consents`), notes (`member_notes`) | Organization / Branch master (`organizations`, `branches`) |
| Tags (`member_tags`, `member_tag_assignments`), status history (`member_status_history`) | |
| Duplicate merges (`member_merges`), import jobs (`member_import_jobs`) | |

**Key rules:**
- Registering a member **never** creates a subscription, payment, or attendance record.
- Member status (`pending`, `active`, `inactive`, `suspended`, `blocked`, `archived`) is strictly independent of subscription status (`frozen` lives on subscriptions only).
- Members are organization-owned (`organization_id`); `registration_branch_id` and `preferred_branch_id` are metadata only.

## 2. Database Migrations (`supabase/migrations/`)

1. `20261223000100_geo_lookups_and_settings_ext.sql` — `geo_countries`, `geo_governorates`, `geo_cities` (Egypt 27 governorates + GCC/MENA starter set, EN/AR), extended `membership_settings` columns, updated `guard_member_duplicates()`, `organization_member_sequences` + `app_security.next_member_code(uuid)`.
2. `20261223000200_members_core_ext_and_history.sql` — additive `members` columns (`middle_name`, `nationality_country_id`, `preferred_branch_id`, `preferred_contact_method`, `merged_into_member_id`, `deleted_at`), `member_status_history` (immutable), `member_merges` (immutable), `member_import_jobs`, widened `security_events` types.
3. `20261223000300_member_profile_subtables.sql` — 12 normalized tables + idempotent backfill from flat `members` columns.
4. `20261223000400_members_rbac_and_catalog.sql` — 21 new `members.*` permissions (30 total), 6 new screens (`SCR-MEM-04..09`), `medical_staff` system role, notification definitions, default org tags.
5. `20261223000500_members_rls_and_storage.sql` — RLS on all 19 new tables, private Supabase Storage buckets (`member-avatars`, `member-documents`), `storage.objects` RLS.
6. `20261223000600_verify_members_module_schema.sql` — automated DDL/RLS/seed assertions.
7. `20261223000700_fix_members_rls_recursion.sql` — `app_security.member_has_branch_activity()` eliminates RLS mutual recursion between `members` and `membership_subscriptions`/`attendance_records`.
8. `20261223000800_fix_self_update_guard_role_check.sql` — fixes `guard_members_self_update()` role check inside `SECURITY DEFINER`.

## 3. Member Status Transition Matrix

| From | Allowed Targets | Notes |
| --- | --- | --- |
| `pending` | `active`, `inactive`, `archived` | Archive requires reason |
| `active` | `inactive`, `suspended`, `blocked`, `archived` | Suspend/Block/Archive require reason |
| `inactive` | `active`, `suspended`, `archived` | Suspend/Archive require reason |
| `suspended` | `active`, `inactive`, `blocked`, `archived` | Reactivate/Block/Archive require reason |
| `blocked` | `active`, `suspended`, `archived` | All require reason |
| `archived` | `active` (restore) | Requires `members.archive` + reason |

## 4. Verification Commands

```bash
# Schema & RLS tests (rolled back cleanly)
Get-Content -Raw -Encoding UTF8 scripts/verify-members-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
Get-Content -Raw -Encoding UTF8 scripts/verify-security-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1

# App checks
pnpm db:validate
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```
