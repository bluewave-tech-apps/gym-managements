# Implementation Plan: Membership Lifecycle Engine

**Branch**: `001-membership-lifecycle` | **Date**: 2026-12-22 | **Spec**: [spec.md](./spec.md)  
**Input**: Feature specification from `/specs/001-membership-lifecycle/spec.md`

## Summary

Extend the Phase 1 multi-tenant Gym Management SaaS foundation with a production-ready **Membership Lifecycle Engine** spanning Members Management, Dynamic Membership Plans & Extensible Benefits, Subscriptions (snapshots, calendar duration, renewals, freezes, automated `pg_cron` transitions), Full-Payment Processing & Atomic Activation (immutable completed payments, idempotency, maker-checker refunds), Opaque QR Credentials & Centralized Multi-Branch Access Validation, Attendance Tracking (check-in/check-out, duplicate open-session guard), Deduplicated Lifecycle Notifications, Operational Reporting, and End-to-End Permission-Driven RBAC (startup permission resolution, route guards, action/field guards, backend checks, and PostgreSQL RLS).

All existing Phase 1 tables, auth, 9-step RBAC evaluator, maker-checker approvals, and immutable audit/security logs are **reused without duplication**. Three unresolved spec clarifications were resolved with documented recommended defaults (`Q1: A` optional walk-in Auth account, `Q2: A` configurable `approval_policies` with safe defaults, `Q3: A` add `accountant` & `attendance_staff` while reusing `branch_manager`/`org_admin`) — see [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), Node.js >= 22.12, SQL (PostgreSQL 17.6)  
**Primary Dependencies**: TanStack Start 1.170 (SSR React 19), TanStack Router, TanStack Query v5, TanStack Table v8, TanStack Form, Tailwind CSS v4, shadcn/ui (Radix), Prisma 7 (`@prisma/adapter-pg`), `@supabase/supabase-js` v2, Zod 3.25, `lucide-react`, `sonner`, `@tanstack/react-store`  
**Storage**: Self-hosted Supabase PostgreSQL 17.6 (`public` + private `app_security` schema; `pg_cron`, `btree_gist`, `pg_trgm`, `citext`, `pgcrypto`) + Supabase Storage (`member-avatars` private bucket)  
**Testing**: Vitest 5 (unit, domain rules, RBAC matrix, integration) + Playwright 1.66 (E2E) + PostgreSQL SQL/RLS isolation suite (`scripts/verify-security-rls.sql`)  
**Target Platform**: Web SSR application (desktop + tablet/mobile responsive front-desk workflows; EN/AR RTL)  
**Project Type**: Full-stack multi-tenant modular monolith web application  
**Performance Goals**: QR access validation < 1s p95 (`SC-002`); member search < 300ms p95 via trigram indexes; startup permission resolution in a single batched RPC (zero N+1)  
**Constraints**: Full payment only; `NUMERIC(12,2)` money; `DATE` boundaries in branch timezone; zero PII in QR codes; immutable completed payments/audit/access attempts; `permissions-policy` updated from `camera=()` to `camera=(self)` for QR scanner  
**Scale/Scope**: Multi-tenant, multi-branch; 16 new tables + 2 extended existing tables (`members`, `security_events`), 6 new modules, 26 new permissions, 2 new system roles, 12 new routes, 9 implementation phases

## Constitution Check

*Note: `.specify/memory/constitution.md` is currently an unpopulated template; gates below are evaluated directly against the repository's established non-negotiable standards in `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and the prompt's 25 Engineering Rules.*

| Gate | Status | Notes |
| --- | --- | --- |
| Package manager `pnpm` only | PASS | Uses `pnpm@10.26.1` |
| SQL-first migrations (`supabase/migrations/`) + `prisma db pull` | PASS | Additive migrations `0016`–`0025`; `0001`–`0015` untouched |
| Multi-tenant composite `(organization_id, id)` FKs + RLS on all tables | PASS | Enforced on all 16 new tables + `verify` assertions in `0025` |
| No PostgreSQL enums (`text` + `CHECK`) | PASS | All statuses/types use `text` + `CHECK` or catalog tables |
| Reuse existing Auth, RBAC, Approvals, Audit (zero duplication) | PASS | Zero duplicate RBAC/audit/approval tables |
| Strict server-side Zod `.strict()` + RBAC + branch scope | PASS | Every `createServerFn` enforces auth, org, permission, branch |
| `NUMERIC` money + `TIMESTAMPTZ` events + `DATE` boundaries | PASS | Strictly applied in [data-model.md](./data-model.md) |
| Zero secret/service-role leakage to client | PASS | `src/server/*` isolated; QR stores SHA-256 hash only |
| Tests required before completion (Vitest + SQL RLS + Playwright) | PASS | Planned per phase & Phase 9 gates |

*Gate Exception Note*: The repository is **TanStack Start** (with `@tanstack/react-store` and custom EN/AR i18n) rather than Next.js/Zustand/`next-intl`; preserving the existing repository stack per the prompt's explicit rule ("Follow the current project's technology stack. Do not introduce unnecessary dependencies.") takes precedence.

## Project Structure

### Documentation (this feature)

```text
specs/001-membership-lifecycle/
├── spec.md                         # Business & functional specification (Q1-Q3 resolved)
├── plan.md                         # This implementation plan
├── research.md                     # Architectural decisions & Phase 0 findings
├── data-model.md                   # Complete PostgreSQL 17.6 schema & state machine
├── quickstart.md                   # Migration, RLS, test & acceptance walkthrough
├── checklists/
│   └── requirements.md             # Spec quality checklist (16/16 complete)
└── contracts/
    ├── server-functions.md         # Typed server-function API contracts
    └── rbac-and-screens.md         # Permission catalog, role matrix, screen registry
```

### Source Code Layout (extending existing repository structure)

```text
supabase/migrations/
├── 20261222001600_membership_settings_and_members_ext.sql
├── 20261222001700_membership_plans_and_benefits.sql
├── 20261222001800_membership_subscriptions_and_freezes.sql
├── 20261222001900_payments_and_refunds.sql
├── 20261222002000_access_attempts_and_attendance.sql
├── 20261222002100_notifications.sql
├── 20261222002200_membership_lifecycle_functions_and_cron.sql
├── 20261222002300_membership_rls_policies.sql
├── 20261222002400_seed_membership_rbac_and_catalog.sql
└── 20261222002500_verify_membership_lifecycle_schema.sql

src/
├── components/
│   ├── auth/
│   │   └── permission-guard.tsx          # ProtectedRoute, PermissionGuard, CanAccess
│   ├── layout/app-sidebar.tsx            # Updated to use batched authorization context
│   └── shared/                           # Reuse DataTable, ConfirmDialog, PageHeader, etc.
├── hooks/
│   └── use-permission.ts                 # useAuthorization / usePermission hooks
├── features/
│   ├── members/                          # Extended schemas, queries, profile tabs, forms
│   ├── membership-plans/                 # Schemas, queries, dynamic benefits builder
│   ├── subscriptions/                    # Schemas, queries, 6-step wizard, freeze/renew dialogs
│   ├── payments/                         # Schemas, queries, record/verify/refund/receipt UI
│   ├── access/                           # Schemas, QR scanner + manual search + decision card
│   ├── attendance/                       # Schemas, check-in/out list + daily report
│   └── reports/                          # Dashboard aggregates + financial/attendance reports
├── server/
│   ├── memberships/                      # Pure domain engines (unit-testable, zero UI deps)
│   │   ├── dates.ts                      # Calendar duration math + branch TZ boundaries
│   │   ├── pricing.ts                    # Decimal-safe pricing, tax, discount thresholds
│   │   ├── lifecycle.ts                  # Subscription & member status transition validator
│   │   ├── access-engine.ts              # 10-step access eligibility evaluator
│   │   ├── freeze.ts                     # Freeze days/count/overlap & extension calculator
│   │   └── codes.ts                      # Member/sub/payment code + opaque QR token helpers
│   ├── functions/
│   │   ├── rbac.ts                       # Add getMyAuthorizationContextFn (no N+1)
│   │   ├── members.ts                    # Extend CRUD, duplicate check, QR credentials
│   │   ├── membership-plans.ts           # NEW
│   │   ├── subscriptions.ts              # NEW
│   │   ├── payments.ts                   # NEW
│   │   ├── access.ts                     # NEW
│   │   ├── attendance.ts                 # NEW
│   │   ├── reports.ts                    # NEW (replaces dashboard.ts mock data)
│   │   └── notifications.ts              # NEW
│   └── lib/security.ts                   # Update permissions-policy to camera=(self)
└── routes/_app/
    ├── members/                          # index.tsx (ext), new.tsx, $memberId.tsx
    ├── membership-plans/                 # index.tsx, new.tsx, $planId.tsx
    ├── subscriptions/                    # index.tsx, new.tsx, $subscriptionId.tsx
    ├── payments/                         # index.tsx, $paymentId.tsx
    ├── access/index.tsx                  # QR scanner + manual search + recent attempts
    ├── attendance/index.tsx              # Attendance dashboard, list, daily report
    └── reports/memberships.tsx           # Membership & financial reports
```

**Structure Decision**: Extends the existing TanStack Start modular monolith cleanly with pure, unit-testable domain logic under `src/server/memberships/`, thin `createServerFn` orchestration under `src/server/functions/`, feature-sliced UI & Zod schemas under `src/features/`, and thin SSR route modules under `src/routes/_app/`.

## Implementation Phases (Ordered, Incremental, Verified Per Phase)

1. **Phase 1 — Authorization Foundation**: `0024` RBAC seed (modules, screens, 26 perms, `accountant` & `attendance_staff` roles), `getMyAuthorizationContextFn` (batched RPC), `_app.tsx` startup gate, `useAuthorization` + `PermissionGuard` + `ProtectedRoute`, guard existing routes/buttons.
2. **Phase 2 — Members Management**: `0016` (`membership_settings`, `members` extensions, `member_credentials`), `0023` member RLS, duplicate detection, profile image Storage integration, `/members`, `/members/new`, `/members/$memberId` tabs.
3. **Phase 3 — Membership Plans**: `0017` (benefit types, plans, plan benefits, plan branches), dynamic benefits builder UI, `/membership-plans/*`.
4. **Phase 4 — Subscription Engine**: `0018` + `0022` (`pg_cron` tick, date math, exclusion constraints), pure `dates/pricing/lifecycle/freeze` engines + Vitest unit tests, 6-step wizard, renewal/freeze/cancel/suspend workflows, `/subscriptions/*`.
5. **Phase 5 — Payments & Activation**: `0019` (methods, payments, refunds, immutability + full-amount triggers), maker-checker refund integration (`approval_policies`), idempotent `recordPayment` → atomic activation, `/payments/*` + receipt view.
6. **Phase 6 — Membership Access**: `0020` (`membership_access_attempts`), `access-engine.ts`, QR issuance/revocation, forged QR security events, `camera=(self)` header update, `/access`.
7. **Phase 7 — Attendance**: `0020` (`attendance_records` + unique open session), `checkIn` / `checkOut`, daily reports, `/attendance`.
8. **Phase 8 — Reporting & Notifications**: `0021` (notification definitions + deduplicated queue), replace mock `dashboard.ts`, `/reports/memberships`.
9. **Phase 9 — Production Readiness**: `0025` DB assertions, extended `scripts/verify-security-rls.sql`, full Vitest unit/integration/RBAC/security suites, Playwright full-lifecycle E2E test, `pnpm typecheck && pnpm lint && pnpm build` check.

## Complexity Tracking

No unjustified violations. All additions reuse existing infrastructure (`approval_*`, `audit_logs`, `security_events`, `app_security` schema, `DataTable`, `ConfirmDialog`, TanStack Start SSR/Query). `pg_cron` is chosen specifically to avoid introducing an extra background-worker container.
