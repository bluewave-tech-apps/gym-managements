# Interface Contracts: TanStack Start Server Functions

All operations live in `src/server/functions/*` using `createServerFn`, validated strictly with Zod `.strict()` schemas in `src/features/<domain>/schemas.ts`. Every handler runs:
1. `requireActiveSession()`
2. `resolveActiveOrgId(session, data.organizationId)`
3. `requirePermission(session, orgId, permissionCode, branchId)` (independent of UI guards!)
4. Domain service logic inside `prisma.$transaction(...)` (or `app_security.*` RPC when atomic trigger bypass / cron needed)
5. Immutable `logAuditEvent` / `logSecurityEvent` inside the same transaction

Zero direct DB queries from React UI components.

---

## 1. Authorization & Startup (`src/server/functions/rbac.ts` — extend)

### `getMyAuthorizationContextFn` *(GET — replaces N+1 loop in `getMyNavigationFn`)*
- **Input**: `{ branchId?: uuid }`
- **Output**:
  ```ts
  {
    organizationId: string | null;
    branchId: string | null;
    permissions: string[];          // from public.get_my_effective_permissions(org, branch)
    screens: AllowedNavScreen[];    // filtered in-memory against `permissions` Set
    accessibleBranches: Array<{ id: string; branchCode: string; name: string; timezone: string }>;
    roles: Array<{ roleCode: string; roleName: string; scopeType: "organization" | "branch"; branchId: string | null }>;
  }
  ```
- **Performance**: Single RPC + 1 screen catalog fetch + 1 branch lookup (zero per-screen N+1 calls).

---

## 2. Members (`src/server/functions/members.ts` — extend)

| Function | Method | Permission | Branch Scope | Idempotency / Audit |
| --- | --- | --- | --- | --- |
| `listMembersFn` | GET | `members.view` | Filters `registration_branch_id` to accessible branches (or org-wide) | Paginated + trigram search (`query`: code, name, phone, email, nationalId) |
| `getMemberProfileFn` | GET | `members.view` *(gates sensitive/payment tabs by `members.view_sensitive`, `payments.view`, `attendance.view`)* | Branch-checked | Returns member, current sub, history, QR prefix/status (never hash/raw secret unless issued) |
| `registerMemberFn` | POST | `members.create` | Must have access to `registrationBranchId` | Auto-generates unique `member_number`; runs duplicate phone/national ID check per `membership_settings`; optionally creates QR credential; `member.registered` audit |
| `updateMemberFn` | POST | `members.update` | Branch-checked | Diff audit (`audit_log_changes`) |
| `setMemberStatusFn` | POST | `members.block` (for `blocked`), `members.archive` (for `archived`), `members.suspend` (for `suspended`/`active`/`inactive`) | Branch-checked | Independent of subscription status; `member.status_<x>` audit |
| `issueMemberQrCredentialFn` | POST | `membership_access.credentials.manage` | Branch-checked | Revokes any previous active QR, returns raw opaque token **once** (never stored), logs `qr_credential_issued` |
| `revokeMemberQrCredentialFn` | POST | `membership_access.credentials.manage` | Branch-checked | Immediate revocation + `qr_credential_revoked` security event |

---

## 3. Membership Plans (`src/server/functions/membership-plans.ts` — NEW)

| Function | Method | Permission | Key Validations / Behavior |
| --- | --- | --- | --- |
| `listBenefitTypesFn` | GET | `membership_plans.view` | System + org-custom benefit definitions |
| `createBenefitTypeFn` | POST | `membership_plans.create` | Unique `code` per org; validates `value_type` |
| `listPlansFn` | GET | `membership_plans.view` | Filters by `status`, `branchId` (availability), `query`; paginated |
| `getPlanDetailsFn` | GET | `membership_plans.view` | Plan + configured benefits + branch mappings |
| `createPlanFn` | POST | `membership_plans.create` | Unique `plan_code`, `base_price >= 0`, `0 <= min_allowed_price <= base_price`, valid duration, active branch IDs; audit |
| `updatePlanFn` | POST | `membership_plans.update` | **Never** touches existing `membership_subscriptions` or snapshots; audit diffs |
| `setPlanStatusFn` | POST | `membership_plans.delete` *(for archive/deactivate)* or `.update` | Disabling blocks new sales only |

---

## 4. Subscriptions (`src/server/functions/subscriptions.ts` — NEW)

| Function | Method | Permission | Key Rules / Output |
| --- | --- | --- | --- |
| `previewSubscriptionFn` | GET/POST | `subscriptions.create` | Pure server calculation: validates member + plan + branch, calculates `endDate` (calendar math in branch TZ), `originalPrice`, `discountAmount`, `taxAmount`, `finalPrice`, `requiresDiscountApproval`, benefits preview — **no DB write** |
| `listSubscriptionsFn` | GET | `subscriptions.view` | Branch-scoped, filter by `status`, `memberId`, `planId`, `expiringWithinDays`, paginated |
| `getSubscriptionDetailsFn` | GET | `subscriptions.view` | Full subscription, immutable benefit snapshots, freeze records, status history, payments (only if `payments.view`) |
| `createSubscriptionFn` | POST | `subscriptions.create` *(+ `subscriptions.discount` if discount > 0)* | Required `idempotencyKey`; creates `pending_payment` row + `subscription_benefit_snapshots` + `subscription_status_history`; enforces `finalPrice >= min_allowed_price`; triggers `approval_requests` if discount > `max_auto_discount_percent` |
| `renewSubscriptionFn` | POST | `subscriptions.renew` | Creates **new** linked subscription (`renewed_from_subscription_id`), defaults `startDate = prev.endDate + 1 day`, prevents overlap, preserves prior subscription unchanged |
| `freezeSubscriptionFn` | POST | `subscriptions.freeze` | Validates `status = 'active'`, snapshotted `freeze_days` & `freeze_count` remaining, non-overlapping dates; inserts `membership_freezes`, sets sub `frozen`, extends `end_date` (+ shifts queued `scheduled` renewal if overlapping); logs history + notification |
| `resumeSubscriptionEarlyFn` | POST | `subscriptions.freeze` | Closes active freeze early, recalculates consumed days, adjusts `end_date`, restores `active` |
| `cancelSubscriptionFn` | POST | `subscriptions.cancel` | Mandatory reason; updates status + history + audit |
| `suspendSubscriptionFn` | POST | `subscriptions.suspend` | Mandatory reason; updates status + history + audit |
| `runLifecycleTickFn` | POST | `settings.manage` *(or platform admin)* | Calls `app_security.run_membership_lifecycle_tick()` for manual ops / tests |

---

## 5. Payments (`src/server/functions/payments.ts` — NEW)

| Function | Method | Permission | Key Rules / Output |
| --- | --- | --- | --- |
| `listPaymentMethodsFn` | GET | `payments.view` or `payments.create` | Active org payment methods (`requires_verification`, `requires_reference`) |
| `listPaymentsFn` | GET | `payments.view` | Branch-scoped, paginated, filter by `status`, `methodId`, `dateRange`, `memberId` |
| `getPaymentDetailsFn` | GET | `payments.view` | Payment + receipt data + linked refunds |
| `recordPaymentFn` | POST | `payments.create` *(+ `payments.verify` if marking instant method completed immediately)* | Required `idempotencyKey`. Rejects if `amount !== subscription.final_price`. Bank transfer / InstaPay **forced to `pending`** regardless of client payload. When `completed`: atomically sets `sub.payment_status = 'completed'` and transitions sub to `scheduled` or `active`, queues notification & audit |
| `verifyPaymentFn` | POST | `payments.verify` | Verifies a `pending` payment (`confirm` → `completed` + atomic sub activation/scheduling; `reject` → `failed` + notification). Locked `FOR UPDATE` |
| `refundPaymentFn` | POST | `payments.refund` | Checks `approval_policies` for `payments.refund` (Q2: A → creates `approval_requests` by default, executes via `approveRequest` callback once maker-checker approved). Inserts immutable `payment_refunds` row, updates payment status to `'refunded'` if full amount refunded, cancels/reverts linked subscription atomically |

---

## 6. Access & Attendance (`src/server/functions/access.ts`, `src/server/functions/attendance.ts` — NEW)

### `validateMembershipAccessFn` *(POST — `membership_access.validate`)*
- **Input**: `{ organizationId?, branchId: uuid, qrToken?: string, memberId?: uuid, entryMethod: "qr" | "manual_search", deviceId?: string, autoCheckIn?: boolean, idempotencyKey?: string }`
- **10-step server validation**:
  1. Valid active branch in org
  2. Credential lookup by SHA-256 `token_hash` (if `qr`) → forged/revoked returns denied + logs `forged_qr_attempt` security event with zero PII
  3. Member status (`active` only; `blocked`/`suspended`/`archived`/`inactive`/`pending` denied)
  4. Active subscription lookup for member
  5. Payment completion (`payment_status === 'completed'`)
  6. Start date reached (`branchToday >= start_date`)
  7. Not expired (`branchToday <= end_date`)
  8. Not frozen (`status !== 'frozen'`)
  9. Not suspended/cancelled + Branch access policy (org `multi_branch_access_mode` AND plan `branch_availability_mode` / `membership_plan_branches`)
  10. Entitlement check (snapshotted `daily_visit_limit` vs count of today's branch-local check-ins)
- **Output**:
  ```ts
  {
    result: "allowed" | "denied";
    attemptId: string;
    denialReasonCode: string | null;
    denialReasonMessage: string | null;
    member: { id: string; memberNumber: string; fullName: string; profileImageUrl: string | null; status: string } | null; // null on forged QR
    subscription: { id: string; subscriptionNumber: string; planName: string; startDate: string; endDate: string; status: string } | null;
    branch: { id: string; name: string };
    openSessionId: string | null;
    attendanceRecordId: string | null;
    evaluatedAt: string;
  }
  ```
- **Atomicity**: Always inserts `membership_access_attempts`. If `result === "allowed"` AND `autoCheckIn === true`, checks duplicate open session and inserts `attendance_records` inside the same transaction.

### `overrideAccessAndCheckInFn` *(POST — `membership_access.override`)*
- Mandatory `reason` (min 5 chars), `memberId`, `branchId`, `idempotencyKey`.
- Respects `approval_policies` (`membership_access.override`). Logs `membership_access_attempts` (`entry_method='override'`) + `security_events` (`access_override_used`) + `attendance_records`.

### `checkInFn` / `checkOutFn` / `listAttendanceFn` / `getDailyAttendanceReportFn`
- `checkInFn` (`attendance.check_in`): Requires a fresh `allowed` `attemptId` (never allows unverified check-in!); prevents duplicate open session via `uq_attendance_open_session`.
- `checkOutFn` (`attendance.check_out`): Closes open session (`check_out_at = now()`, `checked_out_by = session.userId`); branch-scoped.
- `listAttendanceFn` (`attendance.view`): Branch-scoped, paginated, filter by date range, member, entry method.
- `getDailyAttendanceReportFn` (`attendance.reports`): Branch-scoped daily aggregates.

---

## 7. Reports & Notifications (`src/server/functions/reports.ts`, `src/server/functions/notifications.ts` — NEW)

| Function | Method | Permission | Behavior |
| --- | --- | --- | --- |
| `getMembershipDashboardFn` | GET | `membership_reports.view` *(or fallback scoped dashboard perms)* | Replaces mock data in `dashboard.ts` with real branch-scoped aggregates |
| `getFinancialSummaryReportFn` | GET | `membership_reports.view` AND `payments.view` | Completed payments, pending verifications, refunds, net revenue by branch/method |
| `getExpiringSubscriptionsReportFn` | GET | `membership_reports.view` AND `subscriptions.view` | Expiring within configurable window |
| `listNotificationsFn` | GET | `membership_reports.view` or `settings.view` | Inspect deduplicated notification queue/log |
| `listNotificationDefinitionsFn` / `updateNotificationDefinitionFn` | GET/POST | `settings.manage` | Configure templates/channels |
