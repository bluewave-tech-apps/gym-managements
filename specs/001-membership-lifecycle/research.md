# Phase 0 Research & Architectural Decisions: Membership Lifecycle Engine

**Feature Branch**: `001-membership-lifecycle`  
**Date**: 2026-12-22  
**Spec**: [spec.md](./spec.md)

All technical unknowns and pending specification clarifications are resolved below using existing repository evidence (`docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `supabase/migrations/0001`–`0015`, `src/server/*`) and PostgreSQL 17.6 / Supabase capabilities.

---

## 1. Walk-In Member Identity vs Existing `members_active_requires_user_chk` (Q1 → Option A)

- **Decision**: Allow walk-in members to hold `status = 'active'` **without** a linked `auth.users` / `app_users` account (`user_id` remains optional/nullable for future member portal sign-in). Add personal & contact columns directly onto `public.members`, remove `'frozen'` from `members.status`, add `'blocked'` and `'archived'`, and drop `members_active_requires_user_chk`. Keep `organization_settings` / `membership_settings.require_verified_account_for_active_member` (default `false`) for orgs that opt into strict portal-first activation.
- **Rationale**: In real gym operations, front-desk receptionists routinely register walk-in members with name/phone/optional email and activate paid memberships immediately. Requiring email invitation acceptance before activation blocks revenue and access at the desk. Decoupling member status (`pending`, `active`, `inactive`, `blocked`, `suspended`, `archived`) from subscription status (`pending_payment`, `scheduled`, `active`, `frozen`, `expired`, `cancelled`, `suspended`) also resolves the existing overlap where `members.status` contained `'frozen'`.
- **Alternatives considered**:
  - *Option B (keep mandatory `user_id`)*: Rejected because it blocks walk-ins without email and conflicts with the immediate payment→activation workflow.
  - *Drop `user_id` entirely*: Rejected because Phase 1 already built member portal invitations (`user_invitations.invitation_type = 'member'`) and self-service permissions (`members.self.*`).
- **Naming compatibility**: Keep `member_number` as the canonical PostgreSQL column (mapped as "Member Code" in UI/DTOs) to avoid breaking existing references and invitation queries.

---

## 2. Maker-Checker Approval Thresholds (Q2 → Option A)

- **Decision**: Reuse the existing `approval_policies`, `approval_requests`, `approval_actions` tables and `src/server/approvals/engine.ts`. Seed default `approval_policies` for new organizations (and idempotently via helper):
  - `payments.refund`: **approval required** (`approval_levels = 1`, `required_permission = approvals.approve`).
  - `membership_access.override`: **approval required** for non-emergency / post-hoc review, or immediate dual-logged emergency override with `approvals.approve` when policy allows *(implemented via `approval_policies` toggle; default requires reason + immediate `security_events` alert, with optional pre-approval mode)*.
  - `subscriptions.discount`: **approval required** when discount exceeds `membership_settings.max_auto_discount_percent` (default `10%`).
  - `subscriptions.freeze` & `payments.verify`: **direct execution** by holders of the explicit permission (no forced approval delay unless an org opts in via `approval_policies`).
- **Rationale**: Leverages the project's existing tested maker-checker engine (with self-approval block and canonical snapshot hash check) without slowing routine front-desk payment verification or standard freezes.
- **Alternatives considered**:
  - *Option B (strict approvals for every sensitive action)*: Creates unnecessary bottlenecks for routine InstaPay verifications and standard freezes.
  - *Option C (permission-only, no approvals)*: Misses financial control value of the existing `approval_*` engine.

---

## 3. Role Taxonomy Alignment (Q3 → Option A)

- **Decision**: Reuse the 10 existing system roles (`platform_super_admin`, `platform_admin`, `org_owner`, `org_admin`, `branch_manager`, `hr_manager`, `receptionist`, `trainer`, `auditor`, `member`) and add **only 2 new system roles**:
  - `accountant` (`is_system = true`, `is_assignable = true`) — financial view, payment verification, refund requests, financial/membership reports; no plan/subscription/RBAC admin.
  - `attendance_staff` (`is_system = true`, `is_assignable = true`) — member search, QR validation, check-in/check-out, attendance history/reports; no payments, plans, or member edits.
  - Business mapping: **Super Admin** → `platform_super_admin` / `org_owner`; **Gym Manager** → `branch_manager` (branch-scoped) & `org_admin` (org-scoped).
- **Rationale**: Zero duplicate roles, preserves all Phase 1 role assignments and tests, strictly honors least privilege.
- **Alternatives considered**:
  - *Add `gym_manager` alongside `branch_manager`*: Introduces overlapping semantics and confusion when assigning roles in the UI.
  - *Rename `branch_manager`*: Breaks existing seeds, tests, and audit references.

---

## 4. Automated Lifecycle Transitions & Deduplicated Notifications (`pg_cron`)

- **Decision**: Enable PostgreSQL extension `pg_cron` (verified **available** on the project's Postgres 17.6 instance) in a dedicated migration and schedule a lightweight internal database job (`app_security.run_membership_lifecycle_tick()`) every 15 minutes (or hourly) to:
  1. Transition `scheduled` → `active` where `payment_status = 'completed'`, member is not `blocked`/`suspended`/`archived`, and branch-local `CURRENT_DATE >= start_date`.
  2. Transition `frozen` → `active` where an active freeze record's `end_date < branch_local_today` (updating freeze status to `completed` and clearing freeze lock).
  3. Transition `active` → `expired` where branch-local `CURRENT_DATE > end_date`.
  4. Insert deduplicated `notifications` rows (using `UNIQUE (organization_id, dedupe_key)`) for `subscription.activated`, `subscription.expired`, `subscription.expiring_soon`, and `subscription.freeze_ended`.
  5. Record `subscription_status_history` and `audit_logs` (`source = 'system_job'`).
- **Rationale**: Database-native `pg_cron` guarantees transitions execute reliably **even when zero users open the web app** and without adding a separate worker/Redis container to `gym_backend/docker-compose.yml`. Every step is strictly idempotent using row-level `FOR UPDATE SKIP LOCKED` and unique deduplication keys.
- **Fallback / Manual Trigger**: Expose an internal/admin-only `runLifecycleTickFn` server function calling the exact same `app_security.run_membership_lifecycle_tick()` RPC for deterministic integration testing and ops recovery.
- **Alternatives considered**:
  - *Lazy evaluation on page load*: Explicitly forbidden by requirements.
  - *External Node cron container / BullMQ*: Adds unnecessary infrastructure beyond the existing self-hosted Supabase stack.

---

## 5. Timezone & Calendar Duration Math

- **Decision**: Store subscription boundaries (`start_date`, `end_date`) as PostgreSQL `DATE` and event timestamps as `TIMESTAMPTZ` (UTC). Evaluate "today" per branch using `COALESCE(branches.timezone, organizations.timezone, 'UTC')`: `(now() AT TIME ZONE tz)::date`. Implement calendar duration math (`days`, `weeks`, `months`, `years`) in **both** a pure shared TypeScript helper (`src/server/memberships/dates.ts`, unit-tested for leap years and month-end clamping) and matching SQL logic inside `app_security` lifecycle functions.
  - **Inclusive end-date convention**: A 1-month plan starting `2026-01-01` ends `2026-01-31` (or for N days: `start_date + (N - 1) days`); a renewal starts `prev_end_date + 1 day` (`2026-02-01`). Wait — let's double-check month-end: `2026-01-31 + 1 month` clamped = `2026-02-28` (exclusive next boundary `2026-02-28`, inclusive end `2026-02-27` OR standard gym rule: `addMonths(start, n) - 1 day` -> `2026-01-31 + 1mo - 1d = 2026-02-27`, so consecutive renewals never double-count a day or leave a gap!).
  - **Freeze extension**: Freezes use inclusive `[freeze_start, freeze_end]` so `freeze_days = (freeze_end - freeze_start) + 1`, and `subscription.end_date` extends by `+ freeze_days`. Early unfreeze recalculates actual consumed days and adjusts `end_date` by `-(unused_days)`, shifting any queued `scheduled` renewal start date (`renewed_from_subscription_id`) if needed to prevent overlap.
- **Rationale**: Eliminates off-by-one bugs, UTC midnight premature expirations, and gap/overlap issues on renewals.
- **Alternatives considered**:
  - *30-day fixed months*: Fails calendar-based duration requirement.

---

## 6. Opaque QR Membership Credentials

- **Decision**: Reuse the CSPRNG + SHA-256 hashing pattern already established in `src/server/lib/security.ts` (`generateInvitationToken` / `hashInvitationToken`). Store only `token_hash` (SHA-256 hex digest) + short non-sensitive `credential_prefix` (for display/audit) in `public.member_credentials`. The raw QR payload is an opaque prefixed token (`gml_<base64url-32-bytes>`), containing **zero PII** (no name, phone, national ID, email, or UUID). Support immediate revocation & rotation (`status = 'revoked'`, `revoked_at`, `revoked_by`, issuing a new active row while enforcing partial unique index `WHERE status = 'active'`).
- **Rationale**: Even if someone photographs or decodes a member's QR code, zero personal data is exposed. Forged/unknown tokens never match `token_hash` and immediately log a `membership_access_attempts` row + `security_events` (`forged_qr_attempt`).
- **Alternatives considered**:
  - *JWT QR codes*: Larger QR matrix, harder to revoke immediately without lookup anyway, risks leaking claims if inspected.
  - *Raw `member_id` or `member_number` in QR*: Predictable/enumerable (IDOR/spoofing risk).

---

## 7. Startup Permission Resolution & Guard Architecture

- **Decision**:
  1. Replace the N+1 loop in `getMyNavigationFn` with a **single batched query** calling the existing `public.get_my_effective_permissions(org_id, branch_id)` SQL RPC (or single Prisma parallel query matching `checkUserPermission`), returning `{ permissions: string[], screens: AllowedNavScreen[], accessibleBranches: BranchSummary[] }`.
  2. Add a TanStack Query `authorizationQueryOptions` loaded inside `src/routes/_app.tsx`'s `beforeLoad` (cached per `activeOrganizationId` + `activeBranchId`, invalidated immediately on org/branch switch or RBAC mutation). **No protected child route renders until authorization resolves.**
  3. Create reusable client guards (`src/components/auth/permission-guard.tsx` + `src/hooks/use-permission.ts`) exposing `hasPermission`, `hasAnyPermission`, `hasAllPermissions`, `canAccessScreen`, `canPerformAction`, `getEffectivePermissions`, `getAuthorizedScreens`, `<PermissionGuard>`, `<ProtectedRoute>`, `<CanAccess>`.
  4. Remove the hardcoded `IMPLEMENTED_ROUTES` filter in `app-sidebar.tsx` (or derive cleanly from registered route metadata) as each phase adds screens.
  5. Every server function continues enforcing `requireActiveSession` → `resolveActiveOrgId` → `requirePermission(session, orgId, code, branchId)` independently of UI guards.
- **Rationale**: Fixes the exact startup gap identified in Phase 0 discovery while keeping the existing 9-step PostgreSQL + TypeScript RBAC evaluator as the single source of truth.
- **Alternatives considered**:
  - *Storing permissions in JWT claims*: Stale until token refresh; breaks immediate mid-session permission revocation/deny override requirement.

---

## 8. Financial Integrity, Idempotency & Immutability

- **Decision**:
  - **Monetary type**: `NUMERIC(12, 2)` across all monetary columns (never `FLOAT`/`DOUBLE`). Serialize to string or exact integer minor units / `Decimal` in server logic; never do naive JS float comparisons.
  - **Full-payment-only enforcement**: Server + DB trigger validate `payments.amount = subscription.final_price` and `payments.currency_code = subscription.currency_code` on insert/completion.
  - **Idempotency**: Required `idempotency_key` on `createSubscription`, `createPayment`, `refundPayment`, and `checkIn` (unique partial indexes per `organization_id`). Replayed requests return the original committed record cleanly.
  - **Immutability triggers**: PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `public.payments` forbids mutating financial columns or deleting any row once `status IN ('completed', 'refunded')` (only allows controlled transition `completed → refunded` by refund workflow via flag/function or keep payment `completed` and compute refunded status via `payment_refunds`! **Even cleaner**: never modify a `completed` payment row directly except `status → 'refunded'` when fully refunded, or forbid all `UPDATE`/`DELETE` on `completed` rows except setting `status = 'refunded'` & `refunded_at` inside a `SECURITY DEFINER` refund transaction while recording `payment_refunds` as separate immutable rows).
  - **Payment verification**: `payment_methods.requires_verification boolean` (`true` for `bank_transfer` and `instapay`; `false` for `cash` if staff confirms receipt, though server-side `payments.verify` permission is checked if immediately marking completed).
- **Rationale**: Satisfies strict financial auditability, double-submit protection, and atomic `payment completed → subscription scheduled/active` transitions.

---

## 9. Storage for Member Profile Images

- **Decision**: Reuse existing self-hosted Supabase **Storage** (`supabase/storage` already active in `gym_backend/docker-compose.yml`). Store private `member-avatars` bucket objects keyed by `{organization_id}/{member_id}/{uuid}.{ext}` with signed URLs or server-proxied delivery, validating MIME type and size server-side.
- **Rationale**: Zero new infrastructure; multi-tenant path scoping prevents cross-org object leaks.

---

## 10. Migration & Verification Strategy (Protecting Phase 1 `0015`)

- **Decision**: Leave migrations `0001`–`0015` untouched so chronological replay stays 100% green (`0015` asserts Phase 1 baseline: 25 tables, 10 roles, 11 modules). Add ordered additive migrations starting at `20261222001600_*` through `20261222002400_*`, followed by a new `verify_membership_lifecycle_schema.sql` verification assertion migration and extended `scripts/verify-security-rls.sql`. After applying migrations, run `pnpm exec prisma db pull` and `pnpm db:generate`.
- **Rationale**: Preserves repository SQL-first migration discipline and clean forward history.
