# Membership Plans Builder & Database Foundation

Production documentation for the versioned **Membership Plans Builder** module (`feature/003-plan-builder`) on **Supabase PostgreSQL 17.6 + Prisma 7 + TanStack Start**.

## Architecture Decisions

- **Tenant Isolation:** Reuses existing `organization_id` and composite `(organization_id, id)` foreign keys across all 17 new tables.
- **No Duplicate Foundations:** Reuses `organizations`, `branches`, `membership_settings`, `app_modules`, `permissions`, `roles`, `role_permissions`, `user_role_assignments`, `user_permission_overrides`, `membership_benefit_types` (9 seeded rows), `membership_subscriptions`, `subscription_plan_snapshots`, `entitlement_usage_ledger`, and `audit_logs`.
- **Hard Cutover to Immutable Versions:** Legacy flat columns on `membership_plans` and empty tables `membership_plan_benefits` / `membership_plan_branches` were replaced by `membership_plan_versions` and version-scoped child tables (`plan_version_id`).
- **Dedicated Approval, Publication & Audit Tables:** `membership_plan_approval_requests`, `membership_plan_approval_logs`, `membership_plan_publications`, and `membership_plan_audit_logs`, with major lifecycle events mirrored to global `public.audit_logs`.
- **Conventions:** Lowercase `snake_case` `text` + `CHECK` constraints (no PostgreSQL enums), `SECURITY DEFINER` workflow functions strictly in private `app_security` schema with `SET search_path = ''`, and RLS enabled on every table.
- **Decoupled from `002-gym-operations`:** `membership_plan_class_policies` stores consumption modes and caps independently of live `classes` / `class_bookings` tables.

## Entity-Relationship Diagram

```mermaid
erDiagram
    organizations ||--o{ branches : has
    organizations ||--o{ customer_types : "optional custom"
    organizations ||--|| membership_settings : configures
    organizations ||--o{ membership_plans : owns
    currencies ||--o{ membership_plan_prices : denominates
    membership_entitlement_categories ||--o{ membership_benefit_types : groups

    membership_plans ||--o{ membership_plan_versions : versions
    membership_plans }o--o| membership_plan_versions : current_published_version_id

    membership_plan_versions ||--o{ membership_plan_prices : prices
    membership_plan_versions ||--o{ membership_plan_entitlements : grants
    membership_benefit_types ||--o{ membership_plan_entitlements : defines
    membership_plan_versions ||--o| membership_plan_freeze_policies : freeze_policy
    membership_plan_versions ||--o| membership_plan_guest_pass_policies : guest_policy
    membership_plan_versions ||--o| membership_plan_class_policies : class_policy
    membership_plan_versions ||--o{ membership_plan_branch_access : branch_rules
    branches ||--o{ membership_plan_branch_access : scopes
    membership_plan_versions ||--o{ membership_plan_customer_types : eligibility
    customer_types ||--o{ membership_plan_customer_types : allows
    membership_plan_versions ||--o| membership_plan_restrictions : restricts
    membership_plan_versions ||--o{ membership_plan_sales_channels : channels

    membership_plan_versions ||--o{ membership_plan_approval_requests : approvals
    membership_plan_approval_requests ||--o{ membership_plan_approval_logs : decisions
    membership_plan_versions ||--o{ membership_plan_publications : publications
    membership_plans ||--o{ membership_plan_audit_logs : audits

    membership_plan_versions ||--o{ membership_subscriptions : sold_as
    membership_plan_versions ||--o{ subscription_plan_snapshots : snapshotted_in
    membership_subscriptions ||--o{ entitlement_usage_ledger : consumes
```

## Migration Inventory & Execution Order

| Migration | Creates / Modifies | Idempotent? | Rollback Notes |
| --- | --- | --- | --- |
| `supabase/sql/000_preflight_inspection.sql` | Read-only inspection report | Yes | Read-only (no rollback needed) |
| `20261225000100_plan_builder_catalogs.sql` | `currencies`, `customer_types`, `membership_entitlement_categories`, `membership_benefit_types.category_id`, `branches.is_main_branch`, `membership_settings.require_membership_plan_approval` | Yes | Drop added columns and tables (reverse order) |
| `20261225000200_membership_plan_versions_core.sql` | Hard cutover on `membership_plans`, drops empty legacy `membership_plan_benefits` / `membership_plan_branches`, creates `membership_plan_versions`, `membership_plan_prices` (`btree_gist` exclusion), adds `plan_version_id` on `membership_subscriptions` & `subscription_plan_snapshots` | Guarded (0-row check) | Restore legacy columns from backup if populated; otherwise drop new tables/columns |
| `20261225000300_membership_plan_entitlements_and_policies.sql` | `membership_plan_entitlements` (re-binds `se_plan_ent_fk`), freeze, guest pass, class, branch access, customer eligibility, restrictions, sales channels + immutability triggers | No (DDL) | Drop 8 policy tables and guard functions |
| `20261225000400_plan_builder_approval_versioning_audit.sql` | Approval requests/logs, publications, audit logs, 9 `app_security` workflow routines, draft-edit audit triggers | Functions yes | Drop triggers, functions, and 4 workflow tables |
| `20261225000500_update_subscription_entitlement_functions.sql` | Updates `app_security.generate_subscription_entitlements` to read `membership_plan_entitlements` via `plan_version_id` | Yes | Re-apply previous function definition from `20261224000400` |
| `20261225000600_plan_builder_rbac_catalog.sql` | Seeds 20 granular `membership_plans.*` permissions + least-privilege role mappings | Yes (`ON CONFLICT DO NOTHING`) | Delete seeded permission rows if unused |
| `20261225000700_plan_builder_rls_and_security.sql` | Enables RLS, revokes `anon`/`PUBLIC`, grants `SELECT` to `authenticated`, creates tenant+RBAC policies on all 17 tables | No (CREATE POLICY) | Drop policies / revert grants |
| `20261225000800_plan_builder_indexes_comments.sql` | 25 supporting indexes + table/column/function `COMMENT` documentation | Indexes yes | Drop indexes |
| `20261225000900_seed_plan_builder_reference_data.sql` | Seeds 11 currencies (`EGP` incl.), 6 system customer types, 7 entitlement categories, links 9 `membership_benefit_types` | Yes | Delete reference rows if unreferenced |
| `20261225001000_grant_plan_builder_function_execute.sql` | Grants `EXECUTE` to `service_role, postgres` on the 9 callable Plan Builder functions from `20261225000400` and re-states the grant on `generate_subscription_entitlements` | Yes | `REVOKE EXECUTE ... FROM service_role, postgres` |

## Verification Commands

```powershell
# Preflight inspection (read-only)
Get-Content -Raw -Encoding UTF8 supabase/sql/000_preflight_inspection.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1

# Plan Builder & RLS verification suites (rolled back cleanly)
Get-Content -Raw -Encoding UTF8 scripts/verify-plan-builder-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
Get-Content -Raw -Encoding UTF8 scripts/verify-security-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
Get-Content -Raw -Encoding UTF8 scripts/verify-members-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
Get-Content -Raw -Encoding UTF8 scripts/verify-subscriptions-entitlements-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1

# Application checks
pnpm db:validate
pnpm typecheck
pnpm test
pnpm build
```

## Renewal Compatibility

When a subscription is created with `subscription_type = 'renewal'` (`after_previous`), `membership_subscriptions.plan_version_id` and `subscription_plan_snapshots.plan_version_id` preserve the exact immutable version and pricing purchased at checkout, independent of later plan version changes.
