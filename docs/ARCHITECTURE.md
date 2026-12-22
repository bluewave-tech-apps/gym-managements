# Gym Management — Architecture

Multi-tenant SaaS modular monolith on **TanStack Start** (SSR React 19) + **Supabase** (PostgreSQL 17.6 + GoTrue Auth + PostgREST) + **Prisma 7** (`@prisma/adapter-pg`).

## Layers & Boundaries

```
Routes (src/routes)                 Thin SSR pages, loaders, auth guard (_app.tsx)
  ↓ TanStack Query
Server Functions (src/server/functions)  Zod .strict() -> Auth/RBAC -> Audit -> DB
  ↓
Server Infrastructure (src/server)  env, db, supabase, auth, approvals, audit, middleware
  ↓
PostgreSQL 17.6 (supabase/migrations/)   public (25 RLS tables) + app_security (private helpers) + auth (GoTrue)
```

## Implemented Modules (Phase 1 Complete)

- **Database (`supabase/migrations/0001`–`0015`):** Organizations, `organization_settings`, branches, `app_users` (1:1 `auth.users` synced via trigger), `platform_role_assignments`, `organization_memberships`, employees, `employee_branch_assignments`, members, trainers, `user_invitations`, `employee_registration_requests`, `app_modules`, `app_screens`, `permissions`, `roles`, `role_permissions`, `user_role_assignments`, `user_permission_overrides`, `approval_policies`, `approval_requests`, `approval_actions`, `audit_logs`, `audit_log_changes`, `security_events`.
- **Server Infra:** `src/server/env.ts`, `src/server/db/client.ts`, `src/server/supabase/{admin,auth-client}.ts`, `src/server/lib/{logger,security,rate-limit,audit}.ts`, `src/server/middleware/security-headers.ts`.
- **Auth & Identity:** `src/server/auth/{cookies,types,session,authorization,context,middleware}.ts`, `src/server/functions/auth.ts`, and all 13 auth screens + `/auth/callback`.
- **Domain & RBAC:** `src/server/functions/{organization,employees,members,rbac}.ts` + permission-aware sidebar navigation (`getMyNavigationFn`) + interactive CRUD/matrix/overrides/effective-viewer routes.
- **Approvals & Audit:** `src/server/approvals/engine.ts`, `src/server/functions/{approvals,audit}.ts`, inbox/policy/audit/security/settings routes.
- **Localization:** `src/lib/i18n-utils.ts` & `src/lib/i18n.tsx` (EN/AR + dynamic `dir="rtl"`/`"ltr"`).

## Key Architectural Decisions

1. **Package Manager:** `pnpm` (`packageManager: pnpm@10.26.1`, `pnpm-lock.yaml`).
2. **Migration Source of Truth:** SQL-first in `supabase/migrations/` (required for RLS, `app_security` `SECURITY DEFINER` helpers, partial indexes, `citext`, and immutability triggers), followed by `prisma db pull` + `prisma generate`.
3. **Composite Tenant FKs:** Tenant parents expose `UNIQUE (organization_id, id)` so cross-org references are rejected by PostgreSQL itself.
4. **No PostgreSQL Enums:** `text` + `CHECK` constraints (and lookup tables) avoid transactional enum migration friction.
5. **Private `app_security` Schema:** Not exposed via PostgREST (`PGRST_DB_SCHEMAS=public,graphql_public`); prevents recursive RLS and untrusted RPC invocation.

## Membership Lifecycle Engine (Feature `001-membership-lifecycle`)

- **Database (`supabase/migrations/20261222001600`–`20261222002500`):** 17 additive tables (42 total `public` tables, all RLS-enabled): `membership_settings`, `member_credentials`, `membership_benefit_types`, `membership_plans`, `membership_plan_benefits`, `membership_plan_branches`, `membership_subscriptions`, `subscription_benefit_snapshots`, `membership_freezes`, `subscription_status_history`, `payment_methods`, `payments`, `payment_refunds`, `membership_access_attempts`, `attendance_records`, `notification_definitions`, `notifications`.
- **Automation (`pg_cron`):** `membership-lifecycle-tick` runs every 15 minutes calling `app_security.run_membership_lifecycle_tick()` for idempotent `scheduled → active`, `frozen → active`, `active → expired`, and deduplicated `notifications` queueing (`UNIQUE (organization_id, dedupe_key)`).
- **Pure Domain Engines (`src/server/memberships/`):** `dates.ts`, `codes.ts`, `pricing.ts`, `lifecycle.ts`, `freeze.ts`, `access-engine.ts`.
- **Batched RBAC Startup:** `getMyAuthorizationContextFn` resolves effective permissions, screens, and accessible branches once in `_app.tsx` (`ProtectedRoute`, `PermissionGuard`, `useAuthorization`).
- **RBAC Additions:** 6 modules, 26 permissions, 12 screens, and 2 system roles (`accountant`, `attendance_staff`) seeded idempotently in `0024`.
