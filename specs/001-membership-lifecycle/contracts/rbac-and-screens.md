# RBAC Catalog, Role Matrix & Screen Registry Contract

Reuses existing `app_modules`, `app_screens`, `permissions`, `roles`, `role_permissions`, `user_role_assignments`, `user_permission_overrides`. All seeds are strictly **idempotent** (`ON CONFLICT DO NOTHING`) — re-running never duplicates records or overwrites admin-customized custom role permissions.

---

## 1. New Modules (`app_modules`)

| Code | Name | Sort Order |
| --- | --- | --- |
| `membership_plans` | Membership Plans | 42 |
| `subscriptions` | Subscriptions | 44 |
| `payments` | Payments | 46 |
| `membership_access` | Membership Access | 48 |
| `attendance` | Attendance | 49 |
| `membership_reports` | Membership Reports | 55 |

*(Reuses existing `members` module at sort order 40.)*

---

## 2. New Permissions (`permissions` — 23 new codes)

| Module | Permission Code | Sensitive | Description |
| --- | --- | --- | --- |
| `members` | `members.block` | `true` | Block or unblock members |
| `members` | `members.archive` | `true` | Archive member records |
| `membership_plans` | `membership_plans.view` | `false` | View membership plans and benefit types |
| `membership_plans` | `membership_plans.create` | `false` | Create membership plans and benefit types |
| `membership_plans` | `membership_plans.update` | `false` | Update membership plans and benefit configs |
| `membership_plans` | `membership_plans.delete` | `true` | Deactivate or archive membership plans |
| `subscriptions` | `subscriptions.view` | `false` | View subscriptions and history |
| `subscriptions` | `subscriptions.create` | `false` | Create new member subscriptions |
| `subscriptions` | `subscriptions.activate` | `true` | Trigger or manage subscription activation |
| `subscriptions` | `subscriptions.renew` | `false` | Renew existing subscriptions |
| `subscriptions` | `subscriptions.freeze` | `true` | Freeze or early-resume subscriptions |
| `subscriptions` | `subscriptions.cancel` | `true` | Cancel subscriptions |
| `subscriptions` | `subscriptions.suspend` | `true` | Suspend or reinstate subscriptions |
| `subscriptions` | `subscriptions.discount` | `true` | Apply manual discounts to subscriptions |
| `payments` | `payments.view` | `false` | View payment records and receipts |
| `payments` | `payments.create` | `false` | Record full subscription payments |
| `payments` | `payments.verify` | `true` | Verify pending payments (bank transfer, InstaPay) |
| `payments` | `payments.refund` | `true` | Request or process payment refunds |
| `membership_access` | `membership_access.validate` | `false` | Scan QR / search member and validate access |
| `membership_access` | `membership_access.override` | `true` | Perform emergency access override with reason |
| `membership_access` | `membership_access.credentials.manage` | `true` | Issue, regenerate, or revoke member QR credentials |
| `attendance` | `attendance.view` | `false` | View attendance records and history |
| `attendance` | `attendance.check_in` | `false` | Record member check-in after access allowed |
| `attendance` | `attendance.check_out` | `false` | Record member check-out |
| `attendance` | `attendance.reports` | `false` | View daily and summary attendance reports |
| `membership_reports` | `membership_reports.view` | `false` | View membership lifecycle & operational reports |

*(26 total new permissions; all existing 42 permissions preserved untouched.)*

---

## 3. Default Role-Permission Matrix (Least Privilege)

New system roles seeded: **`accountant`**, **`attendance_staff`**. Existing roles extended idempotently:

| Permission | `org_owner` | `org_admin` | `branch_manager` | `receptionist` | `accountant` | `attendance_staff` | `trainer` | `auditor` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `members.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `members.view_sensitive` | ✓ | ✓ | ✓ | — | — | — | — | ✓ |
| `members.create` / `.update` | ✓ | ✓ | ✓ | ✓ | — | — | — | — |
| `members.block` / `.archive` | ✓ | ✓ | ✓ | — | — | — | — | — |
| `membership_plans.view` | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| `membership_plans.create` / `.update` / `.delete` | ✓ | ✓ | — | — | — | — | — | — |
| `subscriptions.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `subscriptions.create` / `.renew` | ✓ | ✓ | ✓ | ✓ | — | — | — | — |
| `subscriptions.activate` / `.freeze` / `.cancel` / `.suspend` / `.discount` | ✓ | ✓ | ✓ | — | — | — | — | — |
| `payments.view` | ✓ | ✓ | ✓ | ✓ *(branch)* | ✓ | — | — | ✓ |
| `payments.create` | ✓ | ✓ | ✓ | ✓ | — | — | — | — |
| `payments.verify` | ✓ | ✓ | ✓ | — | ✓ | — | — | — |
| `payments.refund` | ✓ | ✓ | — *(approval)* | — | ✓ *(approval)* | — | — | — |
| `membership_access.validate` | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | — |
| `membership_access.override` | ✓ | ✓ | ✓ | — | — | — | — | — |
| `membership_access.credentials.manage` | ✓ | ✓ | ✓ | ✓ | — | — | — | — |
| `attendance.view` | ✓ | ✓ | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| `attendance.check_in` / `.check_out` | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | — |
| `attendance.reports` | ✓ | ✓ | ✓ | — | — | ✓ | — | ✓ |
| `membership_reports.view` | ✓ | ✓ | ✓ | — | ✓ | — | — | ✓ |

*(Note: `org_owner` and `org_admin` automatically receive active tenant permissions per existing Phase 1 rule, excluding `security.manage` for `org_admin`.)*

---

## 4. Screen Registry Additions (`app_screens`)

| Code | Screen Name | Route | Module | Required Permission |
| --- | --- | --- | --- | --- |
| `SCR-MEM-03` | Member Profile | `/members/$memberId` | `members` | `members.view` |
| `SCR-PLN-01` | Membership Plans | `/membership-plans` | `membership_plans` | `membership_plans.view` |
| `SCR-PLN-02` | Create Plan | `/membership-plans/new` | `membership_plans` | `membership_plans.create` |
| `SCR-PLN-03` | Plan Details | `/membership-plans/$planId` | `membership_plans` | `membership_plans.view` |
| `SCR-SUB-01` | Subscriptions | `/subscriptions` | `subscriptions` | `subscriptions.view` |
| `SCR-SUB-02` | Create Subscription | `/subscriptions/new` | `subscriptions` | `subscriptions.create` |
| `SCR-SUB-03` | Subscription Details | `/subscriptions/$subscriptionId` | `subscriptions` | `subscriptions.view` |
| `SCR-PAY-01` | Payments | `/payments` | `payments` | `payments.view` |
| `SCR-PAY-02` | Payment Details | `/payments/$paymentId` | `payments` | `payments.view` |
| `SCR-ACC-01` | Access Scanner | `/access` | `membership_access` | `membership_access.validate` |
| `SCR-ATT-01` | Attendance | `/attendance` | `attendance` | `attendance.view` |
| `SCR-RPT-01` | Membership Reports | `/reports/memberships` | `membership_reports` | `membership_reports.view` |

*(Reuses existing `SCR-MEM-01` `/members` and `SCR-MEM-02` `/members/new`.)*

---

## 5. Client Authorization API Contract

Hook & components in `src/hooks/use-permission.ts` and `src/components/auth/permission-guard.tsx`:
- `useAuthorization()` → `{ isLoading, isReady, permissions, screens, accessibleBranches, hasPermission(code), hasAnyPermission(codes), hasAllPermissions(codes), canAccessScreen(screenCode), canPerformAction(code), getEffectivePermissions(), getAuthorizedScreens() }`
- `<ProtectedRoute permission="members.view" screenCode="SCR-MEM-01">` — renders skeleton while loading, `<UnauthorizedView />` (or redirects `/unauthorized`) when denied, never flashes protected content.
- `<PermissionGuard permission="payments.refund" fallback={null}>` / `<CanAccess>` — action/field-level gating.
