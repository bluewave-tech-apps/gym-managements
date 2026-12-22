# Data Model: Membership Lifecycle Engine

**Feature Branch**: `001-membership-lifecycle`  
**Database**: PostgreSQL 17.6 (self-hosted Supabase)  
**Source of Truth**: SQL-first migrations `supabase/migrations/20261222001600_*.sql` → `20261222002400_*.sql`, followed by `pnpm exec prisma db pull` & `pnpm db:generate`.  
**Baseline**: Migrations `0001`–`0015` (25 tables, 10 system roles, 11 modules) are **preserved untouched**.

### Schema Conventions (inherited from Phase 1)
- Primary keys: `uuid PRIMARY KEY DEFAULT gen_random_uuid()`.
- Multi-tenant integrity: every tenant table carries `organization_id` and references parent tables via composite `FOREIGN KEY (organization_id, <parent_id>)` against `UNIQUE (organization_id, id)`.
- No PostgreSQL enums: `text` + named `CHECK` constraints (and lookup tables for extensible catalogs).
- Money: `NUMERIC(12, 2)` (never `FLOAT`/`DOUBLE`) paired with `currency_code char(3)`.
- Dates vs timestamps: `DATE` for calendar membership boundaries (evaluated in branch timezone); `TIMESTAMPTZ` (UTC) for event timestamps.
- RLS: explicitly `ENABLE ROW LEVEL SECURITY` on every new `public` table; `REVOKE ALL ON TABLE ... FROM anon`.

---

## Migration Sequence Overview

| Migration | Responsibility |
| --- | --- |
| `0016` | Extensions (`pg_cron`), `membership_settings`, extend `members` + `security_events` check, `member_credentials` |
| `0017` | `membership_benefit_types`, `membership_plans`, `membership_plan_benefits`, `membership_plan_branches` |
| `0018` | `membership_subscriptions`, `subscription_benefit_snapshots`, `membership_freezes`, `subscription_status_history` |
| `0019` | `payment_methods`, `payments`, `payment_refunds` + immutability/full-payment triggers |
| `0020` | `membership_access_attempts`, `attendance_records` (unique open session index) |
| `0021` | `notification_definitions`, `notifications` (deduplicated queue) |
| `0022` | `app_security` lifecycle functions (date math, activation, freeze, access check, `pg_cron` job) |
| `0023` | RLS policies for all new tables + updated branch-aware policies on `members` |
| `0024` | Idempotent seed: new modules, screens, permissions, `accountant` & `attendance_staff` roles, role grants, benefit types, payment methods, notification definitions, default `approval_policies` |
| `0025` | Schema & security verification assertions (table count, RLS enabled, anon revoked, immutability triggers present) |

---

## 1. Settings & Extended Existing Tables (`0016`)

### `public.membership_settings` *(NEW — 1:1 per organization)*
| Column | Type | Constraints / Default |
| --- | --- | --- |
| `organization_id` | `uuid` PK FK | `REFERENCES organizations(id) ON DELETE RESTRICT` |
| `require_national_id` | `boolean` | `NOT NULL DEFAULT false` |
| `require_verified_account_for_active_member` | `boolean` | `NOT NULL DEFAULT false` *(Q1: A default)* |
| `duplicate_phone_policy` | `text` | `NOT NULL DEFAULT 'block' CHECK IN ('allow','warn','block')` |
| `duplicate_national_id_policy` | `text` | `NOT NULL DEFAULT 'block' CHECK IN ('allow','warn','block')` |
| `multi_branch_access_mode` | `text` | `NOT NULL DEFAULT 'all_branches' CHECK IN ('all_branches','home_branch_only','selected_branches')` |
| `default_tax_rate_percent` | `numeric(5,2)` | `NOT NULL DEFAULT 0 CHECK (BETWEEN 0 AND 100)` |
| `max_auto_discount_percent` | `numeric(5,2)` | `NOT NULL DEFAULT 10 CHECK (BETWEEN 0 AND 100)` *(Q2: A threshold)* |
| `expiring_soon_days` | `integer` | `NOT NULL DEFAULT 7 CHECK (BETWEEN 1 AND 60)` |
| `qr_auto_issue_on_member_create` | `boolean` | `NOT NULL DEFAULT true` |
| `member_code_prefix` | `text` | `NOT NULL DEFAULT 'MEM' CHECK (~ '^[A-Z0-9]{2,8}$')` |
| `subscription_code_prefix` | `text` | `NOT NULL DEFAULT 'SUB' CHECK (~ '^[A-Z0-9]{2,8}$')` |
| `payment_code_prefix` | `text` | `NOT NULL DEFAULT 'PAY' CHECK (~ '^[A-Z0-9]{2,8}$')` |
| `updated_by` | `uuid` FK | `REFERENCES app_users(id) ON DELETE SET NULL` |
| `created_at` / `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

### `public.members` *(ALTER — preserve existing rows & `member_number`)*
- **Drop** constraint `members_active_requires_user_chk` (per Q1: A).
- **Replace** `members_status_chk`: `CHECK (status IN ('pending', 'active', 'inactive', 'blocked', 'suspended', 'archived'))` *(migrate any existing `'frozen'` rows to `'active'` before replacing constraint — safe zero-data-loss migration)*.
- **Add columns**:
  - `first_name text NOT NULL DEFAULT ''` *(backfill from `app_users.full_name` when `user_id IS NOT NULL`, then add length check `BETWEEN 1 AND 100` for new/updated rows or `btrim(first_name) <> ''`)*
  - `last_name text NOT NULL DEFAULT ''`
  - `primary_phone text` *(indexed normalized E.164/digits)*
  - `alternative_phone text`
  - `email extensions.citext`
  - `national_id text`
  - `address text`
  - `profile_image_path text` *(Supabase Storage key `{org}/{member}/{uuid}.{ext}`)*
  - `notes text`
  - `registration_branch_id uuid` *(composite FK `(organization_id, registration_branch_id) REFERENCES branches(organization_id, id)`)*
  - `archived_at timestamptz`
  - `updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL`
- **Indexes**:
  - `idx_members_org_branch_status ON (organization_id, registration_branch_id, status)`
  - `idx_members_org_phone ON (organization_id, primary_phone) WHERE primary_phone IS NOT NULL` *(non-unique so `warn` policy works; DB trigger checks `block` policy against `membership_settings`!)*
  - `idx_members_org_national_id ON (organization_id, national_id) WHERE national_id IS NOT NULL`
  - `idx_members_name_trgm` GIN trigram on `(first_name || ' ' || last_name)`
  - `idx_members_email_trgm` GIN trigram on `email`

### `public.member_credentials` *(NEW)*
| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` PK | `DEFAULT gen_random_uuid()` |
| `organization_id` | `uuid` NOT NULL FK | `organizations(id)` |
| `member_id` | `uuid` NOT NULL | Composite FK `members(organization_id, id)` |
| `credential_type` | `text` NOT NULL | `DEFAULT 'qr' CHECK IN ('qr','rfid','nfc')` |
| `credential_prefix` | `text` NOT NULL | First 8 chars of opaque token for display/support |
| `token_hash` | `text` NOT NULL | `UNIQUE (token_hash)`, `CHECK (char_length >= 64)` (SHA-256 hex) |
| `status` | `text` NOT NULL | `DEFAULT 'active' CHECK IN ('active','revoked')` |
| `issued_by` | `uuid` FK | `app_users(id) ON DELETE SET NULL` |
| `issued_at` | `timestamptz` NOT NULL | `DEFAULT now()` |
| `revoked_by` | `uuid` FK | `app_users(id) ON DELETE SET NULL` |
| `revoked_at` | `timestamptz` | |
| `revocation_reason` | `text` | |

- **Partial unique index**: `uq_member_credentials_active_type ON (member_id, credential_type) WHERE status = 'active'`.
- **Constraint**: `UNIQUE (organization_id, id)`.

### `public.security_events` *(ALTER check constraint)*
Extend `security_events_type_chk` with: `'qr_credential_revoked'`, `'qr_credential_issued'`, `'forged_qr_attempt'`, `'access_override_used'`, `'payment_tamper_attempt'`, `'discount_threshold_exceeded'`.

---

## 2. Membership Plans Domain (`0017`)

### `public.membership_benefit_types` *(NEW — extensible catalog)*
| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` PK | `DEFAULT gen_random_uuid()` |
| `organization_id` | `uuid` NULL FK | `NULL` = global system definition; non-null = org-custom type |
| `code` | `text` NOT NULL | `CHECK (~ '^[a-z][a-z0-9_]{1,63}$')` |
| `name` | `text` NOT NULL | `2..120` chars |
| `description` | `text` | |
| `value_type` | `text` NOT NULL | `CHECK IN ('boolean','integer','decimal','text','branch_list','json')` |
| `unit_label` | `text` | e.g., `'days'`, `'visits'`, `'passes'` |
| `is_system` | `boolean` NOT NULL | `DEFAULT false` |
| `is_active` | `boolean` NOT NULL | `DEFAULT true` |
| `sort_order` | `integer` NOT NULL | `DEFAULT 0` |
| `created_at` / `updated_at` | `timestamptz` | `DEFAULT now()` |

- Unique indexes: `uq_benefit_types_system_code (code) WHERE organization_id IS NULL` and `uq_benefit_types_org_code (organization_id, code) WHERE organization_id IS NOT NULL`.
- **Seeded system benefit types**: `guest_passes` (integer), `freeze_days` (integer), `freeze_count` (integer), `daily_visit_limit` (integer), `branch_access` (branch_list), `group_class_access` (boolean), `training_access` (boolean), `personal_training_access` (boolean), `personal_training_sessions` (integer).

### `public.membership_plans` *(NEW)*
| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` PK | |
| `organization_id` | `uuid` NOT NULL FK | `UNIQUE (organization_id, id)` |
| `plan_code` | `text` NOT NULL | `UNIQUE (organization_id, plan_code)`, `~ '^[A-Z0-9_-]{2,32}$'` |
| `name` | `text` NOT NULL | `2..150` chars |
| `description` | `text` | |
| `base_price` | `numeric(12,2)` NOT NULL | `CHECK (base_price >= 0)` |
| `min_allowed_price` | `numeric(12,2)` NOT NULL | `CHECK (min_allowed_price >= 0 AND min_allowed_price <= base_price)` |
| `default_discount_amount` | `numeric(12,2)` NOT NULL | `DEFAULT 0 CHECK (>= 0)` |
| `currency_code` | `char(3)` NOT NULL | `CHECK (~ '^[A-Z]{3}$')` |
| `tax_rate_percent` | `numeric(5,2)` NOT NULL | `DEFAULT 0 CHECK (BETWEEN 0 AND 100)` |
| `duration_value` | `integer` NOT NULL | `CHECK (duration_value > 0)` |
| `duration_unit` | `text` NOT NULL | `CHECK IN ('days','weeks','months','years')` |
| `start_date_policy` | `text` NOT NULL | `DEFAULT 'selected_date' CHECK IN ('purchase_date','selected_date','next_billing_cycle','after_previous')` |
| `allow_custom_duration` | `boolean` NOT NULL | `DEFAULT false` |
| `branch_availability_mode` | `text` NOT NULL | `DEFAULT 'all_branches' CHECK IN ('all_branches','selected_branches','home_branch_only')` |
| `status` | `text` NOT NULL | `DEFAULT 'active' CHECK IN ('draft','active','inactive','archived')` |
| `created_by` / `updated_by` | `uuid` FK | `app_users(id) ON DELETE SET NULL` |
| `created_at` / `updated_at` | `timestamptz` | `DEFAULT now()` |

### `public.membership_plan_benefits` *(NEW)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `plan_id uuid NOT NULL` (composite FK), `benefit_type_id uuid NOT NULL FK`, `is_enabled boolean NOT NULL DEFAULT true`, `config_value jsonb NOT NULL DEFAULT '{}'::jsonb`, `created_at`, `updated_at`.
- `UNIQUE (plan_id, benefit_type_id)`.

### `public.membership_plan_branches` *(NEW)*
- `organization_id uuid NOT NULL`, `plan_id uuid NOT NULL` (composite FK), `branch_id uuid NOT NULL` (composite FK), `can_sell boolean NOT NULL DEFAULT true`, `can_access boolean NOT NULL DEFAULT true`, `created_at`.
- `PRIMARY KEY (plan_id, branch_id)`.

---

## 3. Subscriptions Domain (`0018`)

### `public.membership_subscriptions` *(NEW)*
| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` PK | `UNIQUE (organization_id, id)` |
| `organization_id` | `uuid` NOT NULL FK | |
| `subscription_number` | `text` NOT NULL | `UNIQUE (organization_id, subscription_number)` |
| `member_id` | `uuid` NOT NULL | Composite FK `members(organization_id, id)` |
| `plan_id` | `uuid` NOT NULL | Composite FK `membership_plans(organization_id, id)` |
| `branch_id` | `uuid` NOT NULL | Composite FK `branches(organization_id, id)` (sales branch) |
| `renewed_from_subscription_id` | `uuid` NULL | Composite FK `membership_subscriptions(organization_id, id)` |
| `start_date` | `date` NOT NULL | |
| `original_end_date` | `date` NOT NULL | `CHECK (original_end_date >= start_date)` |
| `end_date` | `date` NOT NULL | `CHECK (end_date >= start_date)` *(includes approved freeze extensions)* |
| `duration_snapshot` | `jsonb` NOT NULL | `{ value, unit, isCustom, startDatePolicy, timezone }` |
| `plan_snapshot` | `jsonb` NOT NULL | `{ planCode, name, branchAvailabilityMode, allowedBranchIds }` |
| `original_price` | `numeric(12,2)` NOT NULL | `CHECK (>= 0)` |
| `discount_amount` | `numeric(12,2)` NOT NULL | `DEFAULT 0 CHECK (>= 0 AND <= original_price)` |
| `tax_amount` | `numeric(12,2)` NOT NULL | `DEFAULT 0 CHECK (>= 0)` |
| `final_price` | `numeric(12,2)` NOT NULL | `CHECK (>= 0)` (`original - discount + tax`) |
| `currency_code` | `char(3)` NOT NULL | |
| `payment_status` | `text` NOT NULL | `DEFAULT 'pending' CHECK IN ('pending','completed','failed','refunded','cancelled')` |
| `status` | `text` NOT NULL | `DEFAULT 'pending_payment' CHECK IN ('pending_payment','scheduled','active','frozen','expired','cancelled','suspended')` |
| `status_reason` | `text` | |
| `activated_at` | `timestamptz` | |
| `cancelled_at` / `suspended_at` | `timestamptz` | |
| `idempotency_key` | `text` | Partial unique `(organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL` |
| `created_by` / `updated_by` | `uuid` FK | `app_users(id)` |
| `created_at` / `updated_at` | `timestamptz` | `DEFAULT now()` |

- **Indexes**:
  - `idx_subs_org_member_status ON (organization_id, member_id, status, end_date DESC)`
  - `idx_subs_org_branch_status ON (organization_id, branch_id, status)`
  - `idx_subs_lifecycle_due ON (status, start_date, end_date) WHERE status IN ('scheduled','active','frozen')`
  - **Overlap exclusion index / constraint** (`btree_gist` already installed!):
    `EXCLUDE USING gist (organization_id WITH =, member_id WITH =, daterange(start_date, end_date, '[]') WITH &&) WHERE (status IN ('scheduled','active','frozen'))` — database-level guarantee against overlapping active/scheduled/frozen subscriptions for the same member!

### `public.subscription_benefit_snapshots` *(NEW — immutable per subscription)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `subscription_id uuid NOT NULL` (composite FK), `benefit_type_id uuid NOT NULL FK`, `benefit_code text NOT NULL`, `benefit_name text NOT NULL`, `value_type text NOT NULL`, `is_enabled boolean NOT NULL`, `config_value jsonb NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
- `UNIQUE (subscription_id, benefit_code)`.
- **Trigger**: `prevent_snapshot_mutation` (`BEFORE UPDATE OR DELETE` raises `42501`).

### `public.membership_freezes` *(NEW)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `subscription_id uuid NOT NULL` (composite FK), `branch_id uuid NOT NULL` (composite FK), `start_date date NOT NULL`, `end_date date NOT NULL`, `planned_days integer NOT NULL`, `actual_days integer`, `reason text NOT NULL`, `status text NOT NULL CHECK IN ('pending','active','completed','cancelled')`, `requested_by uuid NOT NULL FK`, `approved_by uuid FK`, `approval_request_id uuid FK approval_requests(id)`, `resumed_early_at timestamptz`, `created_at`, `updated_at`.
- `CHECK (end_date >= start_date)`, `CHECK (planned_days = (end_date - start_date) + 1)`.
- **Overlap exclusion** (`btree_gist`): `EXCLUDE USING gist (subscription_id WITH =, daterange(start_date, end_date, '[]') WITH &&) WHERE (status IN ('pending','active','completed'))`.

### `public.subscription_status_history` *(NEW — append-only)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `subscription_id uuid NOT NULL` (composite FK), `from_status text`, `to_status text NOT NULL`, `reason text`, `source text NOT NULL CHECK IN ('user','system_job','payment','freeze','refund')`, `actor_user_id uuid FK`, `metadata jsonb DEFAULT '{}'::jsonb`, `created_at timestamptz NOT NULL DEFAULT now()`.
- **Trigger**: `app_security.prevent_log_mutation()` (`BEFORE UPDATE OR DELETE`).

---

## 4. Payments Domain (`0019`)

### `public.payment_methods` *(NEW — configurable per org)*
- `id uuid PK`, `organization_id uuid NOT NULL FK`, `code text NOT NULL`, `name text NOT NULL`, `requires_verification boolean NOT NULL DEFAULT false`, `requires_reference boolean NOT NULL DEFAULT false`, `is_active boolean NOT NULL DEFAULT true`, `sort_order integer NOT NULL DEFAULT 0`, `UNIQUE (organization_id, code)`, `UNIQUE (organization_id, id)`.
- **Seeded per org helper** (plus defaults): `cash`, `card`, `bank_transfer` (`requires_verification=true, requires_reference=true`), `instapay` (`requires_verification=true, requires_reference=true`).

### `public.payments` *(NEW — full payment only, immutable once completed)*
| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `uuid` PK | `UNIQUE (organization_id, id)` |
| `organization_id` | `uuid` NOT NULL FK | |
| `payment_number` | `text` NOT NULL | `UNIQUE (organization_id, payment_number)` |
| `member_id` | `uuid` NOT NULL | Composite FK `members` |
| `subscription_id` | `uuid` NOT NULL | Composite FK `membership_subscriptions` |
| `branch_id` | `uuid` NOT NULL | Composite FK `branches` |
| `payment_method_id` | `uuid` NOT NULL | Composite FK `payment_methods` |
| `amount` | `numeric(12,2)` NOT NULL | `CHECK (amount >= 0)` |
| `currency_code` | `char(3)` NOT NULL | |
| `status` | `text` NOT NULL | `DEFAULT 'pending' CHECK IN ('pending','completed','failed','refunded','cancelled')` |
| `transaction_reference` | `text` | |
| `payment_date` | `timestamptz` NOT NULL | `DEFAULT now()` |
| `received_by` | `uuid` NOT NULL FK | `app_users(id)` |
| `verified_by` | `uuid` FK | `app_users(id)` |
| `verified_at` | `timestamptz` | |
| `failure_reason` | `text` | |
| `idempotency_key` | `text` NOT NULL | `UNIQUE (organization_id, idempotency_key)` |
| `notes` | `text` | |
| `created_at` / `updated_at` | `timestamptz` | `DEFAULT now()` |

- **Partial unique index**: `uq_payments_one_completed_per_sub ON (subscription_id) WHERE status = 'completed'` — guarantees at most ONE active completed payment per subscription (full-payment-only invariant).
- **Triggers**:
  - `guard_payment_full_amount`: rejects insert/update if `amount <> sub.final_price OR currency_code <> sub.currency_code`.
  - `guard_completed_payment_immutable`: once `OLD.status IN ('completed','refunded')`, raises `42501` on `DELETE` or any column update EXCEPT `status = 'refunded'` performed by the internal refund RPC (`SET LOCAL app.allow_refund_transition = 'true'`).

### `public.payment_refunds` *(NEW — append-only financial reversal)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `refund_number text NOT NULL UNIQUE (organization_id, refund_number)`, `payment_id uuid NOT NULL` (composite FK `payments`), `subscription_id uuid NOT NULL` (composite FK), `branch_id uuid NOT NULL` (composite FK), `amount numeric(12,2) NOT NULL CHECK (amount > 0)`, `currency_code char(3) NOT NULL`, `reason text NOT NULL`, `reference_number text`, `approval_request_id uuid FK approval_requests(id)`, `processed_by uuid NOT NULL FK`, `processed_at timestamptz NOT NULL DEFAULT now()`, `created_at timestamptz NOT NULL DEFAULT now()`.
- **Triggers**: validate `SUM(existing refunds) + NEW.amount <= payment.amount` (row lock `FOR UPDATE` on payment), and `prevent_log_mutation()` (`BEFORE UPDATE OR DELETE`).

---

## 5. Access & Attendance Domains (`0020`)

### `public.membership_access_attempts` *(NEW — append-only)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `branch_id uuid NOT NULL` (composite FK), `member_id uuid NULL` (composite FK — NULL when forged QR matches no member), `subscription_id uuid NULL` (composite FK), `credential_id uuid NULL` (composite FK), `entry_method text NOT NULL CHECK IN ('qr','manual_search','override')`, `access_result text NOT NULL CHECK IN ('allowed','denied')`, `denial_reason_code text`, `denial_reason_message text`, `device_id text`, `override_reason text`, `approval_request_id uuid FK`, `recorded_by uuid NOT NULL FK`, `evaluated_at timestamptz NOT NULL DEFAULT now()`.
- **Trigger**: `prevent_log_mutation()` (`BEFORE UPDATE OR DELETE`).
- **Indexes**: `(organization_id, branch_id, evaluated_at DESC)`, `(organization_id, member_id, evaluated_at DESC)`.

### `public.attendance_records` *(NEW — permanent history)*
- `id uuid PK`, `organization_id uuid NOT NULL`, `branch_id uuid NOT NULL` (composite FK), `member_id uuid NOT NULL` (composite FK), `subscription_id uuid NULL` (composite FK; NULL allowed only for emergency override), `access_attempt_id uuid NOT NULL UNIQUE` (composite FK `membership_access_attempts` — proves attendance only follows authorized access!), `entry_method text NOT NULL CHECK IN ('qr','manual_search','override')`, `check_in_at timestamptz NOT NULL DEFAULT now()`, `check_out_at timestamptz`, `recorded_by uuid NOT NULL FK`, `checked_out_by uuid FK`, `device_id text`, `idempotency_key text`, `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`.
- `CHECK (check_out_at IS NULL OR check_out_at >= check_in_at)`.
- **Partial unique index**: `uq_attendance_open_session ON (organization_id, member_id) WHERE check_out_at IS NULL` — DB-level prevention of duplicate open attendance sessions!
- **Partial unique index**: `uq_attendance_idempotency ON (organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL`.
- **Index for daily visit limit check**: `idx_attendance_member_branch_day ON (organization_id, member_id, check_in_at DESC)`.

---

## 6. Notifications Domain (`0021`)

### `public.notification_definitions` *(NEW)*
- `id uuid PK`, `code text NOT NULL UNIQUE`, `name text NOT NULL`, `channel text NOT NULL DEFAULT 'email' CHECK IN ('in_app','email','sms','whatsapp','push')`, `subject_template text`, `body_template text NOT NULL`, `is_active boolean NOT NULL DEFAULT true`, `created_at timestamptz NOT NULL DEFAULT now()`.
- Seeded codes: `subscription.activated`, `subscription.scheduled`, `subscription.expiring_soon`, `subscription.expired`, `subscription.frozen`, `subscription.freeze_ended`, `subscription.renewed`, `payment.completed`, `payment.failed`, `payment.refunded`.

### `public.notifications` *(NEW — deduplicated queue/log)*
- `id uuid PK`, `organization_id uuid NOT NULL FK`, `branch_id uuid NULL` (composite FK), `definition_code text NOT NULL FK notification_definitions(code)`, `member_id uuid NULL` (composite FK), `recipient_user_id uuid NULL FK`, `recipient_contact text`, `entity_type text NOT NULL`, `entity_id uuid NOT NULL`, `channel text NOT NULL`, `payload jsonb NOT NULL DEFAULT '{}'::jsonb`, `dedupe_key text NOT NULL`, `status text NOT NULL DEFAULT 'queued' CHECK IN ('queued','sent','failed','cancelled')`, `attempts integer NOT NULL DEFAULT 0`, `last_error text`, `sent_at timestamptz`, `created_at timestamptz NOT NULL DEFAULT now()`.
- `UNIQUE (organization_id, dedupe_key)` — guarantees zero duplicate notifications on job retries.

---

## 7. Subscription State Transition Matrix

```mermaid
stateDiagram-v2
    [*] --> pending_payment : createSubscription
    pending_payment --> scheduled : payment completed (start_date > today)
    pending_payment --> active : payment completed (start_date <= today)
    pending_payment --> cancelled : cancelSubscription
    scheduled --> active : pg_cron tick (start_date <= today)
    scheduled --> suspended : suspendSubscription
    scheduled --> cancelled : cancel / full refund
    active --> frozen : freezeSubscription (within snapshot entitlement)
    active --> expired : pg_cron tick (end_date < today)
    active --> suspended : suspendSubscription
    active --> cancelled : cancel / full refund
    frozen --> active : pg_cron tick (freeze end passed) / early resume
    frozen --> suspended : suspendSubscription
    frozen --> cancelled : cancel / full refund
    suspended --> active : reinstate (if paid & within dates)
    suspended --> cancelled : cancelSubscription
    expired --> [*]
    cancelled --> [*]
```

Invalid transitions (e.g., `expired → frozen`, `cancelled → active`, `pending_payment → active` without completed payment) are rejected by BOTH the centralized TypeScript state validator AND PostgreSQL checks/triggers.
