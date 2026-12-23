# Membership Subscriptions & Membership Entitlements Module

## Overview

Extends the existing **Membership Lifecycle** foundation (`001-membership-lifecycle`) on **TanStack Start + Supabase PostgreSQL 17.6 + Prisma 7** using `organization_id` tenant isolation, composite foreign keys, private `app_security` routines, and strict RLS.

## Database Migrations (`20261224000100`–`20261224000700`)

1. **`20261224000100_subscription_settings_and_plan_snapshots.sql`**
   - Extends `membership_settings` (`refund_policy_mode`, `require_entitlement_adjustment_approval`, `require_freeze_approval`, `require_cancellation_approval`, `low_entitlement_balance_threshold`, `guest_pass_code_prefix`).
   - Extends `membership_benefit_types` & `membership_plan_benefits` with entitlement engine defaults (`limit_type`, `reset_policy`, `reset_anchor`, `carry_forward_policy`, `carry_forward_limit`, `freeze_behavior`, `rules_json`).
   - Extends `membership_subscriptions` with `subscription_type` (`new`, `renewal`, `upgrade`, `downgrade`, `replacement`), `draft` + `pending_approval` statuses, derived stored `end_date_exclusive = end_date + 1`, `scheduled_start_date`, `actual_start_date`, `expired_at`, and predecessor validation trigger `trg_subs_validate_predecessor`.
   - Creates immutable 1:1 `public.subscription_plan_snapshots` (`trg_sps_immutable`).
2. **`20261224000200_entitlements_engine_schema.sql`**
   - Creates `public.subscription_entitlements` (half-open `[valid_from, valid_until_exclusive)`).
   - Creates `public.subscription_entitlement_balances` (period-based projections with non-negative & non-overdraft CHECK constraints).
   - Evolves existing `public.entitlement_usage_ledger` additively (preserving existing `delta`, `source_type`, `idempotency_key` columns and immutability trigger).
3. **`20261224000300_freezes_branch_access_guests_cancellations.sql`**
   - Extends `public.membership_freezes` (`member_id`, `end_date_exclusive`, `approved`, `rejected`, `approved_at`, `decided_by`, `rejected_reason`, `idempotency_key`).
   - Creates `public.subscription_branch_access` (both `allowed` and `denied` rows, `source_type`: `plan`, `gym_policy`, `override`).
   - Creates `public.subscription_guest_passes` (SHA-256 `pass_code_hash` only, half-open validity, reserve-on-issue).
   - Creates `public.subscription_cancellation_requests` (linked to `approval_requests` & `payment_refunds`).
4. **`20261224000400_subscription_entitlement_functions_and_cron.sql`**
   - Adds `app_security.{compute_entitlement_period_end, materialize_subscription_branch_access, generate_subscription_entitlements, apply_entitlement_operation, apply_freeze_to_entitlements}` and updates `complete_payment_and_activate`, `process_payment_refund`, and `run_membership_lifecycle_tick` (`pg_cron` every 15 minutes).
5. **`20261224000500_subscriptions_entitlements_rbac_and_catalog.sql`**
   - Adds 5 modules, 35 non-overlapping permissions, 6 screens, 12 notification definitions, 3 default approval policies, and 8 `security_events` types.
6. **`20261224000600_subscriptions_entitlements_rls.sql`**
   - Enables RLS and SELECT-only grants for `authenticated` on all 7 tables (zero direct mutations).
7. **`20261224000700_verify_subscriptions_entitlements_schema.sql`**
   - Assertion check confirming RLS, immutability triggers, and revoked `PUBLIC` execute privileges.

## Key Business Rules

- **Balance Formula (limited):** `available = granted + adjusted - reserved - consumed` over half-open `[period_start, period_end_exclusive)`.
- **Unlimited Entitlements:** Explicit `limit_type = 'unlimited'`, `total_quantity IS NULL` (never magic numbers).
- **Freeze Behaviors:**
  - `pause_validity` (default for access/classes/daily limit): blocked during freeze, validity & subscription-anchored periods extend by `actual_days`.
  - `preserve_balance` (default for PT sessions/guest passes): credits preserved, subscription-anchored periods extend, calendar-anchored boundaries stay fixed without double-granting.
  - `continue_validity` (default for freeze allowances): tracks normally during freeze.
- **Branch Access Precedence:** Existing `override` (unless reset) → `gym_policy` ceiling (`multi_branch_access_mode`) → `plan` rules.
- **Guest Pass Security:** CSPRNG `gpass_` token returned once; only SHA-256 hash stored; `RESERVE` on issue → `CONSUME` on check-in → `RELEASE` on revoke/expiry; rate-limited atomic single-use check.
- **Cancellation & Refunds:** Paid/active subscriptions require `subscription_cancellation_requests` → approval → optional `payment_refunds` execution → completion (revokes open guest passes & cancels remaining entitlements).

## Operational Verification

```powershell
# Re-run dynamic DB assertions (rolls back all test fixtures)
Get-Content scripts/verify-subscriptions-entitlements-rls.sql -Raw | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1

# Run lifecycle tick manually
docker exec -i supabase-gym-db psql -U supabase_admin -d gym -c "SELECT app_security.run_membership_lifecycle_tick();"

# Application checks
pnpm test
pnpm typecheck
pnpm build
```
