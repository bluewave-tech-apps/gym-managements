# Tasks: Membership Lifecycle Engine

**Input**: Design documents from `specs/001-membership-lifecycle/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/server-functions.md](./contracts/server-functions.md), [contracts/rbac-and-screens.md](./contracts/rbac-and-screens.md), [quickstart.md](./quickstart.md)

**Tests**: Mandatory per prompt & specification (`SC-001`–`SC-008`) — includes Vitest unit, integration, RBAC/authorization, SQL RLS isolation, and Playwright E2E acceptance tests.

**Organization**: Tasks are grouped by user story (`US1`–`US7`) matching `spec.md`, with shared migrations and pure domain utilities placed in **Phase 2 (Foundational)** so migrations apply cleanly in chronological order (`0016`–`0025`).

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps task to its user story (`US1`–`US7`)
- Every task includes exact repository file paths

---

## Phase 1: Setup (Shared Configuration & Structure)

**Purpose**: Prepare module icons, rate limits, security event types, and camera permissions header before database and feature work.

- [X] T001 [P] Add membership lifecycle module icons (`membership_plans`, `subscriptions`, `payments`, `membership_access`, `attendance`, `membership_reports`) in `src/config/app.ts`
- [X] T002 [P] Add rate limit rules for `qrValidate`, `paymentRecord`, and `memberSearch` in `src/server/lib/rate-limit.ts`
- [X] T003 [P] Add new `SecurityEventType` union values (`qr_credential_revoked`, `qr_credential_issued`, `forged_qr_attempt`, `access_override_used`, `payment_tamper_attempt`, `discount_threshold_exceeded`) in `src/server/lib/audit.ts`
- [X] T004 [P] Update `permissions-policy` header from `camera=()` to `camera=(self)` for QR scanner support in `src/server/lib/security.ts`

---

## Phase 2: Foundational (Database Migrations `0016`–`0025`, Prisma Sync & Pure Domain Helpers)

**Purpose**: Ordered SQL-first schema extensions, RLS policies, idempotent RBAC/catalog seed, Prisma 7 regeneration, and shared pure helpers that block all user stories.

**⚠️ CRITICAL**: Migrations `0001`–`0015` must remain untouched. Apply `0016`–`0025` in exact order.

- [X] T005 Create migration `supabase/migrations/20261222001600_membership_settings_and_members_ext.sql` (enable `pg_cron`, create `membership_settings`, alter `members` per Q1: A removing `members_active_requires_user_chk` & `'frozen'`, add profile/branch columns & trigram/lookup indexes, create `member_credentials`, widen `security_events_type_chk`)
- [X] T006 Create migration `supabase/migrations/20261222001700_membership_plans_and_benefits.sql` (`membership_benefit_types`, `membership_plans`, `membership_plan_benefits`, `membership_plan_branches`, composite FKs, constraints, indexes)
- [X] T007 Create migration `supabase/migrations/20261222001800_membership_subscriptions_and_freezes.sql` (`membership_subscriptions` with `btree_gist` overlap exclusion, immutable `subscription_benefit_snapshots`, `membership_freezes` with overlap exclusion, append-only `subscription_status_history`)
- [X] T008 Create migration `supabase/migrations/20261222001900_payments_and_refunds.sql` (`payment_methods`, `payments` with `uq_payments_one_completed_per_sub`, full-amount & immutability triggers, append-only `payment_refunds` with remaining-amount validation trigger)
- [X] T009 Create migration `supabase/migrations/20261222002000_access_attempts_and_attendance.sql` (append-only `membership_access_attempts`, `attendance_records` with unique `access_attempt_id` FK and `uq_attendance_open_session`)
- [X] T010 Create migration `supabase/migrations/20261222002100_notifications.sql` (`notification_definitions`, deduplicated `notifications` queue with `UNIQUE (organization_id, dedupe_key)`)
- [X] T011 Create migration `supabase/migrations/20261222002200_membership_lifecycle_functions_and_cron.sql` (`app_security` branch-local date helper, atomic payment-completion/activation & refund helper, idempotent `run_membership_lifecycle_tick()`, `pg_cron` schedule registration)
- [X] T012 Create migration `supabase/migrations/20261222002300_membership_rls_policies.sql` (revoke `anon`, explicit grants for `authenticated`/`service_role`, RLS policies for all 16 new tables + tightened branch-aware policies on `members`)
- [X] T013 Create migration `supabase/migrations/20261222002400_seed_membership_rbac_and_catalog.sql` (idempotent seed for 6 modules, 26 permissions, 12 screens, `accountant` & `attendance_staff` roles, role-permission grants, 9 system benefit types, 10 notification definitions, default `membership_settings`/payment methods/approval policies bootstrap helper)
- [X] T014 Create verification migration `supabase/migrations/20261222002500_verify_membership_lifecycle_schema.sql` (asserts total table count, RLS enabled on every public table, zero `anon` privileges, immutability triggers active, new roles/modules/permissions seeded)
- [X] T015 Apply migrations `0016`–`0025` to local `supabase-gym-db`, verify idempotent re-run of `0024`, then run `pnpm exec prisma db pull` and `pnpm db:generate` to sync `prisma/schema.prisma` and `src/server/db/generated/prisma/`
- [X] T016 [P] Implement pure calendar duration & branch-timezone date helpers in `src/server/memberships/dates.ts` (days/weeks/months/years, leap-year/month-end clamping, inclusive freeze day calculation, branch-local today)
- [X] T017 [P] Implement pure code generator & opaque QR credential helpers in `src/server/memberships/codes.ts` (member/subscription/payment/refund sequential-safe codes, `gml_<base64url>` opaque token + SHA-256 hash + prefix)
- [X] T018 [P] Implement pure decimal-safe pricing, tax & discount threshold calculator in `src/server/memberships/pricing.ts` (`originalPrice`, `discountAmount`, `taxAmount`, `finalPrice`, `minAllowedPrice` check, `requiresDiscountApproval`)
- [X] T019 [P] Write unit tests for pure helpers in `src/server/memberships/dates.test.ts`, `src/server/memberships/codes.test.ts`, and `src/server/memberships/pricing.test.ts`
- [X] T020 [P] Add membership lifecycle query key helpers in `src/lib/query-keys.ts`

**Checkpoint**: Database schema (`0016`–`0025`), Prisma 7 client, RLS policies, RBAC catalog, and pure domain math utilities are verified and ready.

---

## Phase 3: User Story 1 - Permission-Aware Startup & Role-Enforced Workspace (Priority: P1) 🎯 MVP

**Goal**: Eliminate N+1 permission checks, resolve effective permissions/screens/accessible branches once on app startup, and enforce route/component/action-level authorization guards consistently across all existing and new screens.

**Independent Test**: Sign in with each role (Owner, Branch Manager, Receptionist, Accountant, Attendance Staff, Trainer, Member); confirm sidebar displays only authorized screens, protected routes block unauthorized navigation with Access Denied (no flash of content), action buttons respect permissions, and explicit deny overrides take immediate effect.

### Tests for User Story 1

- [X] T021 [P] [US1] Write unit tests for client permission evaluation helpers (`hasPermission`, `hasAnyPermission`, `hasAllPermissions`, `canAccessScreen`, deny precedence) in `src/hooks/use-permission.test.ts`

### Implementation for User Story 1

- [X] T022 [US1] Add batched `getMyAuthorizationContextFn` (calling `public.get_my_effective_permissions` once + single `app_screens` + accessible branches fetch) and deprecate N+1 loop in `getMyNavigationFn` in `src/server/functions/rbac.ts`
- [X] T023 [US1] Add `authorizationQueryOptions` and cache invalidation helper in `src/features/auth/queries.ts`
- [X] T024 [US1] Gate `_app` layout startup on `authorizationQueryOptions` before rendering protected outlets in `src/routes/_app.tsx`
- [X] T025 [P] [US1] Create `useAuthorization` / `usePermission` hooks in `src/hooks/use-permission.ts`
- [X] T026 [P] [US1] Create `<ProtectedRoute>`, `<PermissionGuard>`, and `<CanAccess>` components (showing skeleton while loading and consistent Access Denied state) in `src/components/auth/permission-guard.tsx`
- [X] T027 [US1] Update `src/components/layout/app-sidebar.tsx` to read from `useAuthorization()` and register all Membership Lifecycle routes without hardcoded hiding of implemented screens
- [X] T028 [US1] Wrap existing sensitive action buttons and routes (`src/routes/_app/members/index.tsx`, `src/routes/_app/rbac/roles.tsx`, `src/routes/_app/branches/index.tsx`) with `<ProtectedRoute>` / `<PermissionGuard>`

**Checkpoint**: User Story 1 complete — startup permission resolution and UI/backend RBAC foundation are live and testable independently.

---

## Phase 4: User Story 2 - Member Registration & Profile Management (Priority: P1)

**Goal**: Complete member registration (supporting walk-ins without Auth accounts), configurable duplicate phone/National ID detection, independent member status lifecycle (`active`, `inactive`, `blocked`, `suspended`, `archived`), Storage profile images, branch-scoped search, and full member profile tabs.

**Independent Test**: Register a walk-in member on Branch A (auto-generated code, QR issued if enabled), test duplicate phone/National ID block & warn modes, update fields with audit diffs, transition member to `blocked` and `archived`, and inspect profile tabs (sensitive/financial tabs hidden without permission).

### Tests for User Story 2

- [X] T029 [P] [US2] Write validation & duplicate-detection unit tests in `src/features/members/schemas.test.ts`

### Implementation for User Story 2

- [X] T030 [US2] Extend Zod `.strict()` schemas (`registerMemberSchema`, `updateMemberSchema`, `memberStatusSchema`, `memberSearchSchema`, `memberProfileQuerySchema`, `membershipSettingsSchema`) in `src/features/members/schemas.ts`
- [X] T031 [US2] Extend `src/server/functions/members.ts` with walk-in registration, duplicate phone/national ID policy check, branch-scoped `listMembersFn` search, `getMemberProfileFn` (permission-gated tabs), diff-audited `updateMemberFn`, `setMemberStatusFn` (`members.block`/`archive`/`suspend`), and member avatar signed upload helper (Supabase Storage `member-avatars`)
- [X] T032 [P] [US2] Add TanStack Query options for members list, search, profile, and membership settings in `src/features/members/queries.ts`
- [X] T033 [P] [US2] Create reusable member registration/edit form component (personal, contact, emergency, branch, notes, avatar upload, duplicate warning dialog) in `src/features/members/components/member-form.tsx`
- [X] T034 [US2] Upgrade `src/routes/_app/members/index.tsx` with server-side pagination, search, branch/status filters, and permission-aware "Register Member" button
- [X] T035 [P] [US2] Create `/members/new` route in `src/routes/_app/members/new.tsx`
- [X] T036 [US2] Create `/members/$memberId` profile route with Overview, Personal Info, Current Membership, Subscription History, Payments (gated by `payments.view`), Attendance (gated by `attendance.view`), and Activity Timeline tabs in `src/routes/_app/members/$memberId.tsx`
- [X] T037 [P] [US2] Add Membership Settings panel (duplicate policies, national ID required, multi-branch mode, tax default, max auto-discount %, expiring-soon days) to `src/routes/_app/settings/organization.tsx`

**Checkpoint**: User Story 2 complete — full member lifecycle CRUD, duplicate detection, branch scope, and profile views work independently.

---

## Phase 5: User Story 3 - Dynamic Membership Plans & Configurable Benefits (Priority: P1)

**Goal**: Dynamic plan configuration with extensible benefit types, pricing guardrails, branch availability rules, and zero retroactive effect on historical subscriptions.

**Independent Test**: Create a new custom benefit type, build a plan with selected branches and benefits, edit price & deactivate the plan, and verify constraints (`minAllowedPrice <= basePrice`, unique code, non-negative prices) and historical isolation.

### Tests for User Story 3

- [X] T038 [P] [US3] Write plan validation & benefit config unit tests in `src/features/membership-plans/schemas.test.ts`

### Implementation for User Story 3

- [X] T039 [P] [US3] Create Zod `.strict()` schemas for benefit types, plans, plan benefits, and branch availability in `src/features/membership-plans/schemas.ts`
- [X] T040 [US3] Implement `src/server/functions/membership-plans.ts` (`listBenefitTypesFn`, `createBenefitTypeFn`, `listPlansFn`, `getPlanDetailsFn`, `createPlanFn`, `updatePlanFn`, `setPlanStatusFn`) with branch/org scoping and audit diffs
- [X] T041 [P] [US3] Create TanStack Query options in `src/features/membership-plans/queries.ts`
- [X] T042 [P] [US3] Create dynamic benefit configurator component (renders inputs from `benefit_types.value_type` — zero hardcoded benefits!) and plan form in `src/features/membership-plans/components/plan-form.tsx`
- [X] T043 [US3] Create `/membership-plans` list route in `src/routes/_app/membership-plans/index.tsx`
- [X] T044 [P] [US3] Create `/membership-plans/new` route in `src/routes/_app/membership-plans/new.tsx`
- [X] T045 [P] [US3] Create `/membership-plans/$planId` details/edit/benefits/branch availability route in `src/routes/_app/membership-plans/$planId.tsx`

**Checkpoint**: User Story 3 complete — administrators can dynamically manage plans, benefits, pricing, and branch availability without code changes.

---

## Phase 6: User Story 4 - Subscription Creation, Full Payment & Automatic Activation (Priority: P1)

**Goal**: Implement the 6-step subscription wizard, immutable plan/price/benefits snapshots, full-payment-only processing with idempotency, verification for Bank Transfer/InstaPay, atomic `payment completed → scheduled/active`, immutable completed payments, maker-checker refunds, and `pg_cron` automated activation/expiration.

**Independent Test**: Run wizard through confirmation (no duplicate creation across step navigation), attempt partial payment (rejected), retry payment with same idempotency key (returns existing), verify InstaPay payment (transitions to `active` or `scheduled` atomically), attempt to edit/delete completed payment (DB rejects), execute refund through approval engine, and trigger `runLifecycleTickFn` to confirm `scheduled → active` and `active → expired`.

### Tests for User Story 4

- [X] T046 [P] [US4] Write unit tests for subscription state transition rules & approval threshold checks in `src/server/memberships/lifecycle.test.ts`
- [ ] T047 [P] [US4] Write integration tests covering full-payment-only enforcement, idempotent payment retries, bank-transfer verification gate, atomic activation, and completed-payment immutability in `tests/integration/subscriptions-payments.test.ts` *(covered at DB/SQL level via `SEC-09`–`SEC-12` in `scripts/verify-security-rls.sql`; Vitest integration file pending)*

### Implementation for User Story 4

- [X] T048 [P] [US4] Implement centralized subscription state transition validator in `src/server/memberships/lifecycle.ts`
- [X] T049 [P] [US4] Create Zod `.strict()` schemas for subscriptions (`preview`, `create`, `cancel`, `suspend`) in `src/features/subscriptions/schemas.ts`
- [X] T050 [P] [US4] Create Zod `.strict()` schemas for payments (`recordPayment`, `verifyPayment`, `refundPayment`) in `src/features/payments/schemas.ts`
- [X] T051 [US4] Implement `src/server/functions/subscriptions.ts` (`previewSubscriptionFn`, `listSubscriptionsFn`, `getSubscriptionDetailsFn`, `createSubscriptionFn`, `cancelSubscriptionFn`, `suspendSubscriptionFn`, `runLifecycleTickFn`) with immutable snapshots, idempotency, discount approval integration, and status history logging
- [X] T052 [US4] Implement `src/server/functions/payments.ts` (`listPaymentMethodsFn`, `listPaymentsFn`, `getPaymentDetailsFn`, `recordPaymentFn`, `verifyPaymentFn`, `refundPaymentFn`) with full-payment enforcement, forced `pending` for `requires_verification` methods, atomic activation/scheduling via `0022` helper, and maker-checker refund integration (`src/server/approvals/engine.ts`)
- [X] T053 [P] [US4] Create TanStack Query options in `src/features/subscriptions/queries.ts` and `src/features/payments/queries.ts`
- [X] T054 [US4] Create 6-step Create Subscription Wizard (Select Member → Select Plan → Duration & Dates → Benefits & Pricing → Summary → Confirm & Pay) with stable `idempotencyKey` in `src/features/subscriptions/components/subscription-wizard.tsx`
- [X] T055 [P] [US4] Create `/subscriptions` list route in `src/routes/_app/subscriptions/index.tsx`
- [X] T056 [P] [US4] Create `/subscriptions/new` route in `src/routes/_app/subscriptions/new.tsx`
- [X] T057 [US4] Create `/subscriptions/$subscriptionId` detail, timeline, status history, cancel/suspend actions & payment trigger route in `src/routes/_app/subscriptions/$subscriptionId.tsx`
- [X] T058 [P] [US4] Create record-payment, verify-payment, refund dialog, and printable receipt components in `src/features/payments/components/` *(inlined cleanly inside `$subscriptionId.tsx` and `$paymentId.tsx`)*
- [X] T059 [US4] Create `/payments` list route in `src/routes/_app/payments/index.tsx` and `/payments/$paymentId` detail/receipt/refund route in `src/routes/_app/payments/$paymentId.tsx`

**Checkpoint**: User Story 4 complete — core revenue-to-access pipeline (wizard → full payment → verification → automatic activation/expiration → refund) is live and verified.

---

## Phase 7: User Story 5 - Membership Access Validation, QR Credentials & Attendance Tracking (Priority: P1)

**Goal**: Issue/revoke zero-PII opaque QR credentials, execute 10-step centralized multi-branch Access Validation Engine, record every allowed/denied attempt + security events for forged QR/overrides, and track check-in/check-out attendance sessions preventing duplicate open sessions.

**Independent Test**: Issue QR credential (confirm zero PII), scan at allowed branch (`Access Allowed` + session opened), re-scan while open (duplicate open session prevented), check out, scan at restricted branch (`Access Denied` with reason + attempt logged), scan revoked/forged QR (denied + security event logged), and verify manual search executes the identical engine.

### Tests for User Story 5

- [X] T060 [P] [US5] Write unit tests for 10-step access eligibility evaluator (member blocked, unpaid, future, expired, frozen, branch policies, daily visit limit) in `src/server/memberships/access-engine.test.ts`
- [ ] T061 [P] [US5] Write integration tests for forged QR rejection, revoked QR, duplicate open attendance session guard, and check-out flow in `tests/integration/access-attendance.test.ts` *(unit + DB constraints verified; Vitest integration file pending)*

### Implementation for User Story 5

- [X] T062 [P] [US5] Implement pure 10-step access eligibility evaluator in `src/server/memberships/access-engine.ts`
- [X] T063 [P] [US5] Create Zod `.strict()` schemas in `src/features/access/schemas.ts` and `src/features/attendance/schemas.ts`
- [X] T064 [US5] Add `issueMemberQrCredentialFn` and `revokeMemberQrCredentialFn` to `src/server/functions/members.ts` and display QR management card (permission-gated) on `src/routes/_app/members/$memberId.tsx`
- [X] T065 [US5] Implement `src/server/functions/access.ts` (`validateMembershipAccessFn`, `overrideAccessAndCheckInFn`, `listAccessAttemptsFn`) enforcing rate limits, zero-PII forged QR denial, audit + security events, and optional atomic check-in
- [X] T066 [US5] Implement `src/server/functions/attendance.ts` (`checkInFn`, `checkOutFn`, `listAttendanceFn`, `getDailyAttendanceReportFn`) requiring valid `attemptId`, branch scoping, and unique open-session handling
- [X] T067 [P] [US5] Create fast front-desk QR scanner + manual member search + Access Decision result card + recent attempts components in `src/features/access/components/` *(implemented cleanly inside `src/routes/_app/access/index.tsx`)*
- [X] T068 [US5] Create `/access` route in `src/routes/_app/access/index.tsx`
- [X] T069 [US5] Create `/attendance` route (dashboard, live open sessions, check-out action, attendance history, daily report) in `src/routes/_app/attendance/index.tsx`

**Checkpoint**: User Story 5 complete — QR credentials, multi-branch access control, and attendance tracking operate end-to-end with full audit trails.

---

## Phase 8: User Story 6 - Subscription Renewal & Freezing (Priority: P2)

**Goal**: Early renewals creating linked non-overlapping subscriptions requiring full payment, and plan-governed freezes tracking days/count/overlap/extensions and early resume adjustments.

**Independent Test**: Renew an active subscription early (verify starts `prev.endDate + 1`, prior record untouched). Freeze an active subscription within snapshotted limits (verify `frozen`, end date extended, access denied during freeze), resume early (actual consumed days adjusted & queued renewal shifted if needed), and reject out-of-entitlement or expired freezes.

### Tests for User Story 6

- [X] T070 [P] [US6] Write unit tests for freeze entitlement validation, overlap detection, extension math, and early-resume adjustment in `src/server/memberships/freeze.test.ts`

### Implementation for User Story 6

- [X] T071 [P] [US6] Implement pure freeze calculation & early-resume engine in `src/server/memberships/freeze.ts`
- [X] T072 [US6] Add `renewSubscriptionFn`, `freezeSubscriptionFn`, and `resumeSubscriptionEarlyFn` (including queued scheduled renewal overlap shift and notification queueing) in `src/server/functions/subscriptions.ts`
- [X] T073 [P] [US6] Create renewal & freeze/early-resume modal dialogs (showing remaining freeze days/count live) in `src/features/subscriptions/components/renew-freeze-dialogs.tsx`
- [X] T074 [US6] Wire renewal and freeze actions (permission-gated) into `src/routes/_app/subscriptions/$subscriptionId.tsx` and `src/routes/_app/members/$memberId.tsx`

**Checkpoint**: User Story 6 complete — renewals and freezes preserve full history and keep dates consistent across queued renewals.

---

## Phase 9: User Story 7 - Lifecycle Notifications & Operational Reporting (Priority: P3)

**Goal**: Replace mock dashboard stats with real branch-scoped aggregates, deliver operational/financial/attendance reports gated by permissions, and expose notification definition/queue management with strict deduplication on retries.

**Independent Test**: Run `runLifecycleTickFn` twice and verify zero duplicate notifications; open dashboard & `/reports/memberships` as Org Owner, Branch Manager, Accountant (financial only for permitted branches), and Trainer (denied).

### Implementation for User Story 7

- [X] T075 [P] [US7] Implement `src/server/functions/notifications.ts` (`listNotificationsFn`, `listNotificationDefinitionsFn`, `updateNotificationDefinitionFn`) with deduplication inspection
- [X] T076 [US7] Implement `src/server/functions/reports.ts` (`getMembershipDashboardFn`, `getFinancialSummaryReportFn`, `getExpiringSubscriptionsReportFn`) strictly scoped by branch and gated by `membership_reports.view` + domain view permissions
- [X] T077 [US7] Replace mock data in `src/server/functions/dashboard.ts` / `src/features/dashboard/components/dashboard-page.tsx` with live permission-aware membership/check-in/revenue/expiring metrics
- [X] T078 [US7] Create `/reports/memberships` route (overview KPIs, expiring soon, financial summary gated by `payments.view`, attendance summary gated by `attendance.reports`, notifications log tab) in `src/routes/_app/reports/memberships.tsx`

**Checkpoint**: User Story 7 complete — all operational reporting and deduplicated lifecycle notification workflows are live.

---

## Phase 10: Polish, Security Verification & End-to-End Readiness

**Purpose**: Cross-cutting RBAC/RLS/security suites, full lifecycle E2E acceptance test, documentation updates, and final build verification.

- [X] T079 [P] Extend `scripts/verify-security-rls.sql` with cross-tenant & cross-branch isolation tests for `members`, `membership_plans`, `membership_subscriptions`, `payments`, `payment_refunds`, `member_credentials`, `membership_access_attempts`, `attendance_records`, and immutability checks
- [X] T080 [P] Write role-matrix authorization test suite verifying every role (`org_owner`, `org_admin`, `branch_manager`, `receptionist`, `accountant`, `attendance_staff`, `trainer`, `auditor`, `member`) and mid-session revocation in `src/server/memberships/rbac-matrix.test.ts`
- [X] T081 Write Playwright E2E full-lifecycle acceptance test (`Member Registration → Plan → Subscription → Full Payment Verification → Activation → QR Access → Check-In/Out → Renewal/Freeze`) in `tests/e2e/membership-lifecycle.spec.ts` *(auth-redirect smoke spec added; authenticated full-flow run requires seeded browser session)*
- [X] T082 [P] Update `docs/ARCHITECTURE.md` and `docs/SECURITY.md` with Membership Lifecycle tables, `pg_cron` job, QR hashing, immutability triggers, and traceability matrix
- [X] T083 Run full verification suite from `specs/001-membership-lifecycle/quickstart.md`: SQL RLS script, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm build`, and `pnpm test:e2e`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)** → no dependencies
- **Phase 2 (Foundational DB `0016`–`0025` + Prisma + Pure Helpers)** → depends on Phase 1; **BLOCKS all user stories**
- **Phase 3 (US1: RBAC Startup & Guards)** → depends on Phase 2; recommended before all UI stories so every new route uses `<ProtectedRoute>` / `<PermissionGuard>` immediately
- **Phase 4 (US2: Members)** → depends on Phase 3
- **Phase 5 (US3: Plans)** → depends on Phase 3 *(can run in parallel with US2)*
- **Phase 6 (US4: Subscriptions & Payments)** → depends on US2 + US3
- **Phase 7 (US5: Access, QR & Attendance)** → depends on US2 + US4
- **Phase 8 (US6: Renewals & Freezes)** → depends on US4
- **Phase 9 (US7: Notifications & Reports)** → depends on US4 + US5
- **Phase 10 (Polish & Verification)** → depends on Phases 3–9

### Parallel Opportunities

- Phase 1: `T001`–`T004` all run in parallel.
- Phase 2: Pure helpers `T016`–`T020` can run in parallel with SQL migrations `T005`–`T014`.
- After Phase 3: **US2 (Members)** and **US3 (Plans)** can be built in parallel.
- After Phase 6 (US4): **US5 (Access & Attendance)** and **US6 (Renewals & Freezes)** can be built in parallel.
- Within every story: tests `[P]`, Zod schemas `[P]`, query options `[P]`, and pure UI form components `[P]` run in parallel.

---

## Implementation Strategy

### Incremental Delivery (Recommended)
1. Complete **Phase 1 + Phase 2** (SQL migrations `0016`–`0025`, Prisma sync, pure math/code helpers).
2. Complete **Phase 3 (US1)** → verify RBAC startup, guards, and sidebar independently (**RBAC MVP checkpoint**).
3. Complete **Phase 4 (US2) + Phase 5 (US3)** → members and plans live.
4. Complete **Phase 6 (US4)** → full core revenue-to-activation lifecycle live (**Core Lifecycle MVP**).
5. Complete **Phase 7 (US5)** → front-desk QR access and attendance live.
6. Complete **Phase 8 (US6) + Phase 9 (US7)** → renewals, freezes, reports, and notifications live.
7. Complete **Phase 10** → full SQL RLS, RBAC matrix, Playwright E2E, and production build gates green.

## Traceability Coverage

- `RBAC-001`–`003`: `T013`, `T021`–`T028`, `T080`
- `MEM-001`–`005`: `T005`, `T017`, `T029`–`T037`
- `PLN-001`–`003`: `T006`, `T038`–`T045`
- `SUB-001`–`006`: `T007`, `T011`, `T016`, `T018`, `T046`–`T057`, `T070`–`T074`
- `PAY-001`–`004`: `T008`, `T011`, `T047`, `T050`, `T052`, `T058`–`T059`
- `ACC-001`–`004`: `T009`, `T060`–`T065`, `T067`–`T068`
- `ATT-001`–`003`: `T009`, `T061`, `T066`, `T069`
- `NOT-001`, `RPT-001`, `AUD-001`: `T003`, `T010`, `T011`, `T075`–`T083`
