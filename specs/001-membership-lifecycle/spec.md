# Feature Specification: Membership Lifecycle Engine

**Feature Branch**: `001-membership-lifecycle`  
**Created**: 2026-12-22  
**Status**: Draft  
**Input**: Build a production-ready Membership Lifecycle Engine for the multi-tenant, multi-branch Gym Management System covering member registration, dynamic membership plans and benefits, subscriptions, full-payment processing, automatic activation, renewals, freezing, QR/branch access authorization, attendance tracking, notifications, reporting, and end-to-end permission-driven RBAC.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Permission-Aware Startup & Role-Enforced Workspace (Priority: P1)

As a gym staff member or administrator, when I sign in and navigate the application, I want my available screens, actions, and branch data to strictly reflect my assigned roles, permissions, overrides, and accessible branches so that I can only view and perform authorized operations.

**Why this priority**: Security and RBAC enforcement are foundational. Every subsequent module (members, plans, subscriptions, payments, access, attendance, reports) depends on consistent authorization across navigation, screen rendering, action visibility, branch scope, and backend enforcement.

**Independent Test**: Sign in with each business role (Super Admin / Org Owner, Gym/Branch Manager, Receptionist, Accountant, Attendance Staff, Trainer, Member), verify navigation menus only display authorized screens, direct navigation to unauthorized routes shows an Access Denied state, restricted buttons and sensitive fields are hidden, and direct unauthorized operations are rejected.

**Acceptance Scenarios**:

1. **Given** an authenticated user whose session is initializing, **When** the user visits a protected screen, **Then** no protected content is displayed until effective permissions and accessible branches are resolved.
2. **Given** a Receptionist assigned only to Branch A without refund permission, **When** they open the Payments screen or attempt a refund directly, **Then** the refund action is not shown, Branch B payment records are excluded, and any direct refund or Branch B request is denied.
3. **Given** a user whose explicit deny override revokes `members.update` despite holding a role that grants it, **When** the user accesses a member profile or attempts to save changes, **Then** the edit action is unavailable and any update attempt is rejected.
4. **Given** a Trainer without financial viewing permissions, **When** they navigate to the payments screen or view a member profile, **Then** the payments screen displays Access Denied and no payment or pricing figures are exposed on the member profile.
5. **Given** an organization administrator with an unverified or suspended account, **When** they attempt any membership operation, **Then** access is denied regardless of granted permissions or overrides.

---

### User Story 2 - Member Registration & Profile Management (Priority: P1)

As a Receptionist or Manager, I want to register a new gym member once with full personal, contact, emergency, and branch details, detect duplicates, manage member lifecycle status independently from subscriptions, and view their complete history without ever creating duplicate member records for repeat purchases.

**Why this priority**: Every subscription, payment, access check, and attendance record belongs to a single canonical member record. Duplicate or incomplete member records corrupt lifecycle history and access control.

**Independent Test**: Register a member, verify a unique member code is generated, attempt duplicate phone and national ID registrations, update profile fields, transition member status (active/inactive/blocked/archived), and inspect the member profile tabs (overview, personal info, current membership, subscription history, payments, attendance, activity timeline).

**Acceptance Scenarios**:

1. **Given** an authorized Receptionist on Branch A, **When** they submit a valid new member registration with required fields, **Then** the member is created with an auto-generated unique member code, registration branch set to Branch A, creator/timestamp recorded, and an audit entry logged.
2. **Given** an existing active member with primary phone `+201001234567`, **When** a staff member attempts to register another member with the same phone while duplicate phone detection is enabled, **Then** the system warns or blocks creation according to organization duplicate-detection settings and offers to view the existing member.
3. **Given** an existing member with a National ID recorded, **When** another registration uses the same National ID, **Then** duplication is detected and rejected according to configuration.
4. **Given** an existing member whose previous subscription expired, **When** they purchase a new subscription, **Then** the system links the new subscription to the existing member record without creating a new member.
5. **Given** a member with an active subscription who is subsequently blocked by a Manager, **When** the member's profile is checked, **Then** member status is Blocked while subscription status remains recorded independently, and gym entry is denied until unblocked.

---

### User Story 3 - Dynamic Membership Plans & Configurable Benefits (Priority: P1)

As a Gym Administrator, I want to create and configure membership plans—including pricing, calendar duration, branch availability, and extensible benefits/entitlements—without modifying application code, while ensuring edits or plan deactivation never alter existing or historical subscriptions.

**Why this priority**: Subscriptions and access rules rely on dynamic plan configurations, pricing guardrails, and snapshotted entitlements.

**Independent Test**: Create a plan with duration, pricing rules, minimum allowed price, selected branch availability, and configurable benefits (guest passes, freeze days, freeze count, daily visit limit, group class access, PT access). Update the plan price and deactivate it, then verify previously created subscriptions still reflect the original snapshot.

**Acceptance Scenarios**:

1. **Given** an authorized administrator, **When** they create a plan with a unique plan code, base price, currency, minimum allowed price, calendar duration (days/weeks/months/years), start-date policy, branch availability, and multiple benefits, **Then** the plan is saved and available only at eligible branches.
2. **Given** an administrator adds a new benefit type definition, **When** configuring a plan, **Then** the new benefit type can be attached and configured without redesigning subscription records or screens.
3. **Given** an existing subscription created from Plan X at price 1,000 EGP with 14 freeze days, **When** Plan X is updated to 1,200 EGP with 7 freeze days or deactivated, **Then** the existing subscription retains its 1,000 EGP price and 14 freeze-day entitlement snapshot, and Plan X can no longer be sold for new subscriptions.
4. **Given** a user attempts to configure a negative price, duplicate plan code, or minimum price exceeding base price, **When** submitting the plan, **Then** validation rejects the request with clear field-level feedback.

---

### User Story 4 - Subscription Creation, Full Payment & Automatic Activation (Priority: P1)

As a Receptionist or Accountant, I want to guide a member through creating a subscription, reviewing calculated dates/benefits/pricing, recording and verifying a **full** payment (no installments or partial payments), and automatically activating eligible subscriptions on their start date—or scheduling them for future start dates—using atomic, idempotent operations.

**Why this priority**: This is the core revenue-to-access pipeline of the entire Gym Management System. Financial integrity and automatic activation without manual page loads are non-negotiable business invariants.

**Independent Test**: Create a subscription via the 6-step wizard, verify status starts as `Pending Payment`, attempt partial payment (rejected), submit duplicate payment with same idempotency key (returns original, no double charge), verify full payment for future start date (becomes `Scheduled`) and current/past start date (becomes `Active`), simulate scheduled job transition from `Scheduled` → `Active` and `Active` → `Expired`, and verify an authorized refund creates a separate financial event without mutating the completed payment.

**Acceptance Scenarios**:

1. **Given** an existing member and an active plan available at the selected branch, **When** an employee completes the 6-step subscription wizard (Select Member → Select Plan → Duration & Dates → Benefits & Pricing → Summary → Confirm), **Then** exactly one subscription is created in `Pending Payment` status with auto-calculated end date, unique subscription number, duration snapshot, benefits snapshot, and pricing snapshot (no duplicate subscriptions created when moving back and forth across wizard steps).
2. **Given** a subscription with final price 1,500 EGP in `Pending Payment` status, **When** an employee attempts to record a 1,000 EGP partial payment, **Then** the system rejects the payment because only full payment is supported.
3. **Given** a Bank Transfer or InstaPay payment is recorded with a transaction reference, **When** it is submitted by a Receptionist, **Then** the payment remains `Pending` and the subscription remains `Pending Payment` until an authorized verifier confirms the transaction as `Completed`.
4. **Given** a full payment is verified as `Completed` and the subscription start date is today (or reached) and the member is not blocked, **When** the verification commits, **Then** the subscription automatically transitions to `Active` in the same atomic transaction, an activation timestamp is recorded, an audit record is created, and an activation notification event is queued.
5. **Given** a full payment is verified as `Completed` and the subscription start date is in the future, **When** the verification commits, **Then** the subscription transitions to `Scheduled`; when the start date arrives, an automated server-side lifecycle process transitions it to `Active` without requiring any user to open the application.
6. **Given** an `Active` subscription whose effective end date (including any approved freeze extensions) has passed, **When** the automated lifecycle process runs, **Then** the subscription transitions to `Expired` and an expiration notification event is queued without duplicating notifications on retry.
7. **Given** a `Completed` payment exists, **When** any user attempts to edit or delete it, **Then** the operation is rejected; issuing an authorized refund creates a separate immutable refund record linked to the payment and preserves the original payment intact.
8. **Given** a payment submission is retried with the same idempotency key due to network timeout, **When** the request reaches the server, **Then** the existing payment result is returned without creating a duplicate financial record.

---

### User Story 5 - Membership Access Validation, QR Credentials & Attendance Tracking (Priority: P1)

As Attendance Staff or a Receptionist, I want to scan a member's opaque QR credential (or search manually), receive an immediate server-verified Access Granted/Denied decision evaluating member status, subscription validity, payment completion, freeze state, branch policy, and daily visit limits, and automatically record check-in/check-out attendance with full auditing of both granted and denied attempts.

**Why this priority**: Front-desk check-in speed, preventing unauthorized entry/fraud, and accurate attendance history are daily core operations.

**Independent Test**: Issue a member QR credential, confirm it contains no personal data, scan at an allowed branch (Granted + attendance session opened), scan again immediately while session is open (duplicate open session prevented), check out, scan at a disallowed branch (Denied + logged attempt), freeze/block/expire the member and scan (Denied with exact reason), revoke the QR and scan old code (Denied), and test with a forged QR string (Denied + security event logged).

**Acceptance Scenarios**:

1. **Given** an active member with an `Active`, fully paid, unfrozen subscription eligible for Branch A and under their daily visit limit, **When** staff scan the member's valid QR credential at Branch A, **Then** the system returns `Access Allowed` with member summary, plan/expiration details, branch validation, and timestamp, and records an open attendance session linked to the authorizing subscription.
2. **Given** a member with a valid membership restricted to Branch A (by plan or company branch policy), **When** the member scans at Branch B, **Then** the system returns `Access Denied` with reason `Branch access not permitted`, logs an access attempt record, and does not create an attendance record.
3. **Given** a member already has an open attendance session (checked in, not yet checked out), **When** another check-in is attempted, **Then** the system prevents a duplicate open session and clearly informs staff of the active session.
4. **Given** a member presents a revoked, regenerated, or forged QR credential, **When** validated, **Then** the system returns `Access Denied`, never discloses sensitive member information, logs the attempt, and records a security event for forged credentials.
5. **Given** a member's QR credential is inspected directly, **When** decoded by any reader, **Then** it contains only an opaque secure identifier or signed token with zero sensitive personal information (no phone, national ID, email, or name).
6. **Given** an authorized staff member manually searches a member as a fallback when a QR cannot be scanned, **When** they trigger access validation, **Then** the exact same server-side access validation rules execute and produce the same structured result and audit trail.

---

### User Story 6 - Subscription Renewal & Freezing (Priority: P2)

As a Receptionist or Manager, I want to renew a member's subscription early without overwriting history or creating unintended overlaps, and freeze eligible subscriptions according to snapshotted plan entitlements with consistent end-date extension calculations.

**Why this priority**: Retaining members via seamless early renewals and plan-governed freezes directly drives retention and prevents revenue leakage from ad-hoc manual date edits.

**Independent Test**: Renew an active subscription early (verify new subscription starts the day after current ends, requires full payment, preserves prior subscription unchanged). Freeze an active subscription within plan entitlements (verify status becomes `Frozen`, freeze record tracks dates/days/reason/requester/approver, end date extends consistently, access is denied during freeze). Attempt to freeze beyond allowed days/count or freeze an expired/cancelled subscription (rejected).

**Acceptance Scenarios**:

1. **Given** a member has an `Active` subscription ending on `2026-06-30`, **When** staff initiate an early renewal for a 1-month plan, **Then** a new subscription record is created starting `2026-07-01` (preserving the prior subscription untouched), requiring full payment, and snapshotting the new plan's pricing and benefits.
2. **Given** a member has an `Active` subscription with 14 remaining freeze days and 2 remaining freeze operations, **When** a 7-day freeze is requested and approved (if required), **Then** an independent freeze record is created, subscription status becomes `Frozen` for the freeze window, remaining entitlements decrease to 7 days and 1 freeze operation, and the subscription end date extends by 7 days.
3. **Given** a member has an `Expired`, `Cancelled`, or `Suspended` subscription, **When** someone attempts to freeze it, **Then** the request is rejected with a clear eligibility message.
4. **Given** a freeze period exceeds remaining freeze days or freeze count, or overlaps an existing freeze period, **When** submitted, **Then** the request is rejected.
5. **Given** a `Frozen` subscription reaches its freeze end date, **When** the automated lifecycle process runs, **Then** the subscription automatically resumes to `Active` (or transitions appropriately if suspended/cancelled in the interim).

---

### User Story 7 - Lifecycle Notifications & Operational Reporting (Priority: P3)

As a Gym Manager or Accountant, I want operational dashboards, membership/attendance/financial summaries scoped to my permitted branches, and reliable lifecycle notifications (activation, scheduled, expiring soon, expired, frozen, renewed, payment completed/failed) without duplicate sends on retries.

**Why this priority**: Visibility into revenue, expirations, attendance patterns, and timely member communication maximizes operational efficiency once the core lifecycle transactions are live.

**Independent Test**: Run lifecycle transitions and verify notification events are queued exactly once per transition/window (idempotent on retries); open membership, payment, and attendance reports as Manager (branch-scoped), Accountant (financial access), and Trainer (no financial reports accessible).

**Acceptance Scenarios**:

1. **Given** subscriptions expiring in the configured reminder window (e.g., 7 days), **When** the scheduled expiration check runs twice in a row, **Then** each expiring subscription generates at most one expiring-soon notification per reminder window.
2. **Given** an Accountant with branch scope for Branch A and `payments.view`, **When** they open financial summaries, **Then** only Branch A completed/refunded/pending payment metrics appear.
3. **Given** a Receptionist or Trainer without `membership_reports.view`, **When** they attempt to access membership reports, **Then** access is denied.

---

### Edge Cases

- **Timezones & Date Boundaries**: Subscription start/end dates represent calendar dates evaluated consistently in the organization or branch timezone so members are not prematurely expired or blocked at UTC midnight.
- **Calendar Duration Math**: Month/year additions handle month-end dates consistently (e.g., Jan 31 + 1 month → Feb 28 or Feb 29 in leap year; Feb 29 + 1 year → Feb 28).
- **Stacked Freezes & Early Unfreeze**: When a freeze ends early (unfreeze/resume), only the actually consumed freeze days are deducted and the end date is adjusted consistently; historical freeze record remains auditable.
- **Overlapping Renewal + Freeze**: If an active subscription with a queued `Scheduled` renewal is frozen and its end date extends past the renewal's original start date, the system flags or shifts the scheduled renewal start date so no unintended overlap occurs.
- **Refund of Active / Scheduled Subscription**: When a completed payment for an active or scheduled subscription is fully refunded, the subscription transition (e.g., cancelled or reverted) must execute atomically with full audit trail.
- **Deactivated Branch**: Attempting to create a new subscription, record a payment, or validate check-in against an inactive or archived branch is rejected.
- **Concurrent Double-Click / Retry**: Simultaneous duplicate clicks on "Confirm Subscription", "Complete Payment", "Check In", or "Refund" are safely serialized and deduplicated without double records.
- **Blocked Member with Valid Paid Subscription**: Member status `Blocked` always overrides an `Active` subscription for access validation; unblocking restores eligibility without losing remaining subscription days.
- **Role/Permission Revocation Mid-Session**: If an administrator revokes a user's permission or assigns a deny override while the user is signed in, the next protected server action is immediately denied.

## Requirements *(mandatory)*

### Functional Requirements

#### Members Domain
- **MEM-001 (Create Member)**: System MUST allow authorized users (`members.create`) to register a new member with auto-generated unique member code, personal info (first name, last name, gender, date of birth, optional national ID per settings, profile image, notes), contact info (primary phone, alternative phone, email, address, emergency contact name & phone), and administrative info (registration branch, status, creator, timestamps).
  - *Acceptance Criteria*: Unique member code generated automatically; duplicate phone and duplicate National ID (when provided) checked per configurable organization settings; member status tracked independently from subscription status; audit event logged.
- **MEM-002 (Update Member)**: System MUST allow authorized users (`members.update`) to update permitted member profile fields within their branch/org scope with audit diff tracking.
- **MEM-003 (Member Status Lifecycle)**: System MUST allow authorized users (`members.block`, `members.archive`, `members.suspend`) to activate, deactivate, block, suspend, or archive a member independently of any subscription status, preserving complete history.
- **MEM-004 (Walk-In Member Identity Policy)**: System MUST allow walk-in members to be registered and hold `Active` member and subscription status WITHOUT a verified login/email account (making portal login optional via an optional identity link), while separating subscription freeze state out of member status. Organizations retain the ability to invite/link a login account later for member self-service access. *(Resolved default — Q1: A; org-level override toggle supported in settings.)*
- **MEM-005 (Member Search & Profile History)**: System MUST allow fast search by member code, name, phone, email, or national ID, paginated and branch-scoped, with a unified profile view showing overview, personal info, current membership, subscription history, payments (if authorized), attendance history, and activity timeline.

#### Membership Plans Domain
- **PLN-001 (Create & Update Membership Plan)**: System MUST allow authorized users (`membership_plans.create`, `membership_plans.update`) to create and manage dynamic membership plans with unique plan code, name, description, base price, discount rules, minimum allowed price, currency, applicable tax (if configured), duration value & unit (Days, Weeks, Months, Years), start-date policy, custom duration permission flag, status, and branch availability (all branches or selected branches).
- **PLN-002 (Configurable Plan Benefits & Entitlements)**: System MUST provide an extensible benefit-type catalog and allow plans to attach configurable benefit entitlements (including guest passes, freeze days, freeze count, branch access, daily visit limit, group class access, training access, personal training access, and future administrator-defined benefit types) without modifying frontend code or redesigning subscription records.
- **PLN-003 (Plan Immutability & Snapshot Protection)**: Disabling, archiving, or editing a plan (`membership_plans.delete` / `update`) MUST NOT affect any existing or historical subscription; every subscription stores an immutable snapshot of duration, pricing, and benefits captured at creation.

#### Subscriptions Domain
- **SUB-001 (Create Subscription)**: System MUST allow authorized users (`subscriptions.create`) to create a subscription via a multi-step wizard linking an existing member, active eligible plan, sales branch, start date, calculated end date, discount (if authorized), and snapshots, generating a unique subscription number in `Pending Payment` status with idempotency protection against duplicate submission.
- **SUB-002 (Calculate Subscription Duration)**: System MUST calculate subscription end dates server-side using calendar-based duration math (days, weeks, months, years) anchored to the organization/branch timezone, respecting the plan's start-date policy and authorized custom duration overrides.
- **SUB-003 (Activate & Expire Subscriptions Automatically)**: System MUST transition subscriptions across the lifecycle statuses (`Pending Payment`, `Scheduled`, `Active`, `Frozen`, `Expired`, `Cancelled`, `Suspended`) using centralized server-side validation rules: full payment + non-blocked member + future start date → `Scheduled`; start date reached → `Active`; effective end date passed → `Expired`. Automated server-side scheduled processing MUST execute `Scheduled` → `Active`, `Active` → `Expired`, and `Frozen` → `Active` (on freeze end) transitions without depending on any user opening the app.
- **SUB-004 (Renew Subscription)**: System MUST allow authorized users (`subscriptions.renew`) to perform early renewals by creating a new subscription record linked to the prior one without overwriting history, defaulting start date to the day after the active subscription ends, preventing unintended overlaps, and requiring full payment.
- **SUB-005 (Freeze Subscription)**: System MUST allow authorized users (`subscriptions.freeze`) to freeze eligible `Active` subscriptions based strictly on snapshotted plan entitlements (freeze allowed, remaining freeze days, remaining freeze count, non-overlapping dates, approval when required), recording each freeze independently and extending subscription end dates consistently.
- **SUB-006 (Cancel & Suspend Subscription)**: System MUST allow authorized users (`subscriptions.cancel`, `subscriptions.suspend`) to cancel or suspend subscriptions with mandatory reason, status history entry, and audit log.

#### Payments Domain
- **PAY-001 (Record Payment)**: System MUST allow authorized users (`payments.create`) to record **full payments only** (partial payments and installments are rejected) supporting configurable payment methods (Cash, Credit/Debit Card, Bank Transfer, InstaPay, and other configured methods), storing unique payment number, member, subscription, amount, currency, payment method, status (`Pending`, `Completed`, `Failed`, `Refunded`, `Cancelled`), transaction reference, payment date, receiving employee, branch, and idempotency key.
- **PAY-002 (Verify Full Payment & Atomic Activation)**: System MUST allow authorized users (`payments.verify`) to verify payments before marking them `Completed`. Bank transfers and InstaPay payments MUST start as `Pending` and MUST NOT complete or activate a subscription without explicit verification. Marking a payment `Completed` and transitioning the subscription to `Scheduled` or `Active` MUST occur atomically in one transaction.
- **PAY-003 (Immutable Completed Payments & Refunds)**: System MUST forbid editing or deleting any `Completed` payment. Refunds and reversals (`payments.refund`) MUST be recorded as separate immutable financial events linked to the original payment, validated against remaining refundable amount, with full audit trail and coordinated subscription status handling.
- **PAY-004 (Approval Thresholds & Maker-Checker Integration)**: System MUST integrate sensitive operations with the organization's configurable approval policies, seeded with safe defaults: refunds and manual access overrides require maker-checker approval before execution; manual discounts exceeding the organization's configured threshold require approval; subscription freezes and bank-transfer/InstaPay verifications execute directly for users holding the explicit permission (`subscriptions.freeze`, `payments.verify`). *(Resolved default — Q2: A.)*

#### Access & Credentials Domain
- **ACC-001 (Validate Membership Access)**: System MUST provide a centralized server-side Membership Access Validation Engine (`membership_access.validate`) returning a structured decision (`Access Allowed` or `Access Denied`, explicit denial reason, member summary, subscription summary, branch info, validation timestamp) after evaluating: (1) member status, (2) active subscription, (3) payment completion, (4) start date, (5) expiration date, (6) freeze status, (7) suspension/cancellation, (8) branch access policy, (9) plan entitlements, and (10) daily visit limits.
- **ACC-002 (Multi-Branch Access Policy)**: System MUST evaluate both company-level multi-branch policy settings (all branches / registration branch only / selected branches) and plan-level branch restrictions to decide branch eligibility.
- **ACC-003 (Opaque QR Membership Credentials)**: System MUST issue a unique, opaque or signed QR credential per member containing zero sensitive personal data, validated server-side, supporting revocation and regeneration, and logging security events on forged credential attempts.
- **ACC-004 (Manual Override & Attempt Audit)**: System MUST record every granted and denied access attempt separately from attendance records. Authorized emergency overrides (`membership_access.override`) MUST require a mandatory reason and produce both an audit record and a security event.

#### Attendance Domain
- **ATT-001 (Record Check-In)**: System MUST record an attendance session (`attendance.check_in`) ONLY after a successful access authorization (or authorized override), linking member, authorizing subscription, branch, check-in timestamp, entry method (QR / manual), recorded-by user, and optional device ID, while preventing duplicate open attendance sessions for the same member.
- **ATT-002 (Record Check-Out)**: System MUST allow authorized users (`attendance.check_out`) to close an open attendance session with check-out timestamp and audit trail.
- **ATT-003 (Attendance History & Reports)**: System MUST allow authorized users (`attendance.view`, `attendance.reports`) to inspect branch-scoped attendance records, daily attendance summaries, and member attendance history permanently retained per organization retention policy.

#### Notifications, Reporting & Governance Domain
- **NOT-001 (Lifecycle Notification Events)**: System MUST emit idempotent lifecycle notification events for Subscription Activated, Subscription Scheduled, Subscription Expiring Soon, Subscription Expired, Subscription Frozen, Subscription Renewed, Payment Completed, and Payment Failed, supporting configurable templates and delivery channels without duplicate notifications when jobs retry.
- **RPT-001 (Operational & Business Reporting)**: System MUST provide branch-scoped membership dashboard metrics, expiring-soon lists, financial payment/refund summaries, and attendance reports gated by `membership_reports.view` and corresponding domain view permissions.
- **RBAC-001 (Permission Catalog, Role Matrix & Screen Registry)**: System MUST extend the existing permission catalog (`<module>.<action>`), screen registry, and idempotent seeders for all Membership Lifecycle modules without duplicating existing RBAC tables, preserving admin-customized role permissions on re-seed.
- **RBAC-002 (Role Taxonomy Alignment)**: System MUST reuse existing system roles (`platform_super_admin` / `org_owner` for Super Admin; `branch_manager` at branch scope and `org_admin` at org scope for Gym Manager; existing `receptionist`, `trainer`, `auditor`, `member`) and add only `accountant` and `attendance_staff` as new system roles — avoiding duplicate role definitions. *(Resolved default — Q3: A.)*
- **RBAC-003 (Startup Permission Resolution & Guards)**: System MUST resolve effective permissions and authorized screens once on startup/session change (avoiding redundant per-screen lookups), gate every route with explicit screen permission enforcement (rendering Access Denied if unauthorized), hide unauthorized actions/sensitive fields, and enforce identical permission and branch-scope checks in backend business logic and data-access controls.
- **AUD-001 (Comprehensive Immutable Auditing)**: System MUST log all member, plan, subscription, freeze, renewal, payment, refund, access, override, and attendance lifecycle events into the existing immutable audit log (and security events stream for denied/forged access, overrides, and privilege violations).

### Key Entities *(include if feature involves data)*

- **Member**: Gym customer profile scoped to one organization and registration branch, with unique member code, personal/contact/emergency details, optional login identity link, notes, profile image, and independent lifecycle status (`pending`, `active`, `inactive`, `blocked`, `suspended`, `archived`).
- **Member Credential**: Opaque/signed QR access token linked to a member, with status (`active`, `revoked`), issued/revoked timestamps, and rotation history.
- **Membership Plan**: Dynamic package definition scoped to an organization, with unique code, description, base price, minimum allowed price, currency, tax settings, duration value/unit, start-date policy, custom-duration rule, branch access mode, and status.
- **Benefit Type & Plan Benefit**: Extensible catalog of benefit definitions (guest passes, freeze days, freeze count, daily visit limit, branch access, class access, PT access, etc.) mapped dynamically to plans with typed configuration values.
- **Plan Branch Availability**: Explicit mapping of which branches can sell or honor a restricted membership plan.
- **Membership Subscription**: Contractual membership instance linking member, plan, sales branch, optional renewed-from subscription, unique subscription number, calendar start/end dates, original/discount/final price, currency, immutable duration & benefits snapshots, payment status, and lifecycle status.
- **Subscription Freeze**: Independent freeze record linked to a subscription, tracking start/end dates, consumed days, reason, requester, approver, and status.
- **Subscription Status History**: Append-only timeline of every subscription state transition with actor, reason, and timestamp.
- **Payment Method & Payment**: Organization-configurable payment methods and immutable full-payment records with unique payment number, idempotency key, amount, currency, status, transaction reference, verifier, receiver, branch, and payment date.
- **Payment Refund**: Separate immutable reversal/refund event linked to a completed payment, tracking amount, reason, actor, approval link, and timestamp.
- **Membership Access Attempt**: Immutable record of every access validation request (granted or denied), entry method, denial reason, branch, subscription evaluated, optional device, and actor.
- **Attendance Record**: Physical gym visit session created solely after authorized access, linking member, authorizing subscription, branch, check-in/check-out times, entry method, device, and recorded-by actor.
- **Notification Definition & Queue/Log**: Configurable lifecycle notification templates/events and deduplicated delivery tracking records.
- **Membership & Access Policy Settings**: Organization-level configuration for duplicate detection (phone/national ID), national ID requirement, multi-branch access mode, expiring-soon reminder window, tax defaults, and discount/freeze/QR policies.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Receptionists can complete new member registration in under 90 seconds and complete subscription creation (through payment initiation) in under 2 minutes without creating duplicate member or subscription records.
- **SC-002**: 95% of QR access validations return a structured Allow/Deny decision and record the attempt in under 1 second under normal front-desk load.
- **SC-003**: 100% of completed payments match the full subscription amount; zero partial payments, zero silent edits/deletions of completed payments, and zero duplicate charges under retried requests.
- **SC-004**: 100% of eligible `Scheduled` subscriptions activate on their start date and 100% of past-due `Active` subscriptions expire via automated processing without manual page visits.
- **SC-005**: 100% of plan edits or deactivations leave all previously created subscriptions' pricing, duration, and benefit snapshots unchanged.
- **SC-006**: 100% of tested unauthorized route navigations, forbidden actions, cross-branch data reads/writes, and forged QR scans are denied across both interface and server/data-access layers and logged appropriately.
- **SC-007**: Zero duplicate open attendance sessions and zero duplicate lifecycle notifications are created when operations or scheduled jobs are retried.
- **SC-008**: Every functional requirement (`MEM-*`, `PLN-*`, `SUB-*`, `PAY-*`, `ACC-*`, `ATT-*`, `NOT-*`, `RPT-*`, `RBAC-*`, `AUD-*`) maps cleanly to implemented data structures, services, screens, permissions, and passing automated tests.

## Assumptions

- **Existing Phase 1 Foundation Is Reused**: The existing multi-tenant organization, branch, authentication (with MFA), user profile, staff, branch assignment, trainer, role-based access control (modules, screens, permissions, roles, assignments, overrides), maker-checker approval engine, and immutable audit/security logging foundation remains authoritative and will NOT be replaced or duplicated.
- **Full Payment Only**: Installments, split payments, and partial balances are explicitly out of scope for this phase.
- **Multi-Currency Per Organization**: Each organization defaults to its configured currency code; monetary values are stored with exact fixed-precision decimal arithmetic (never floating point).
- **Timezone Consistency**: Date-only membership boundaries (`start_date`, `end_date`) are evaluated against the branch timezone (falling back to organization timezone, then UTC). Event timestamps are stored in UTC.
- **Existing Hardware/Device Integration**: Attendance device management is modeled with an optional device identifier/reference for future turnstile/kiosk integrations; physical hardware driver integration is out of scope for this phase.
- **Email/Notification Transport**: Existing email delivery capability handles development notifications; SMS, WhatsApp, and push providers are behind configurable delivery-channel interfaces and out of scope for provider credentials in this phase.
- **No Demo Passwords / Production Users Seeded**: Seeders populate only idempotent system definitions (modules, screens, permissions, default roles if missing, benefit types, payment methods, notification definitions, default policies) and optional non-user demo plans separated from system seeds.
