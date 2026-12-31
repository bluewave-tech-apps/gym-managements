-- =============================================================================
-- Migration 20261230000100: Offline-First Synchronization & Provisional Intents
-- Adds ONLY the minimal backend tables required for server-authoritative sync:
--   1. public.sync_devices            (registered offline-capable staff devices)
--   2. public.sync_operations         (server-side idempotency & audit ledger)
--   3. public.sync_conflicts          (entity-specific conflicts & review items)
--   4. public.sync_cursors            (incremental per-device pull cursors)
--   5. public.offline_payment_intents (provisional offline cash/bank intents;
--                                      NEVER mints invoices or activates plans)
-- Zero duplication of existing business tables (reuses members, payments,
-- membership_access_attempts, financial_transactions, audit_logs).
-- Rollback: DROP TABLE IF EXISTS ... CASCADE in reverse dependency order.
-- =============================================================================

BEGIN;

-- 1. public.sync_devices ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  device_fingerprint text NOT NULL,
  device_label text NOT NULL,
  platform text NOT NULL DEFAULT 'web',
  app_version text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  last_sync_at timestamptz,
  is_revoked boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sdev_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sdev_org_user_fp_key UNIQUE (organization_id, user_id, device_fingerprint),
  CONSTRAINT sdev_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE SET NULL (branch_id),
  CONSTRAINT sdev_platform_chk CHECK (platform IN ('web', 'android_pwa', 'ios_pwa', 'desktop_pwa', 'tablet_pwa')),
  CONSTRAINT sdev_label_chk CHECK (char_length(btrim(device_label)) >= 1 AND char_length(btrim(device_label)) <= 120),
  CONSTRAINT sdev_fp_chk CHECK (char_length(btrim(device_fingerprint)) >= 8 AND char_length(btrim(device_fingerprint)) <= 128)
);

CREATE INDEX IF NOT EXISTS idx_sync_devices_org_user
  ON public.sync_devices (organization_id, user_id, is_revoked);

CREATE INDEX IF NOT EXISTS idx_sync_devices_org_branch
  ON public.sync_devices (organization_id, branch_id)
  WHERE is_revoked = false;

DROP TRIGGER IF EXISTS trg_sync_devices_updated_at ON public.sync_devices;
CREATE TRIGGER trg_sync_devices_updated_at
  BEFORE UPDATE ON public.sync_devices
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 2. public.sync_operations ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  device_id uuid,
  client_op_id uuid NOT NULL,
  idempotency_key text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  operation_type text NOT NULL,
  schema_version integer NOT NULL DEFAULT 1,
  client_captured_at timestamptz NOT NULL,
  server_received_at timestamptz NOT NULL DEFAULT now(),
  server_processed_at timestamptz,
  status text NOT NULL DEFAULT 'PENDING',
  error_code text,
  error_message text,
  result_entity_id text,
  response_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  payload_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sop_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sop_org_idempotency_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT sop_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE SET NULL (branch_id),
  CONSTRAINT sop_device_fk FOREIGN KEY (organization_id, device_id)
    REFERENCES public.sync_devices(organization_id, id) ON DELETE SET NULL (device_id),
  CONSTRAINT sop_entity_type_chk CHECK (entity_type IN (
    'member', 'membership', 'plan', 'attendance_event', 'payment_intent',
    'cash_shift', 'class_schedule', 'class_session', 'facility', 'branch', 'settings'
  )),
  CONSTRAINT sop_op_type_chk CHECK (operation_type IN ('CREATE', 'UPDATE', 'DELETE', 'COMMAND')),
  CONSTRAINT sop_status_chk CHECK (status IN (
    'PENDING', 'PROCESSING', 'SYNCED', 'FAILED', 'CONFLICT', 'REQUIRES_REVIEW', 'REJECTED'
  )),
  CONSTRAINT sop_schema_ver_chk CHECK (schema_version >= 1),
  CONSTRAINT sop_idemp_len_chk CHECK (char_length(btrim(idempotency_key)) >= 8 AND char_length(btrim(idempotency_key)) <= 160),
  CONSTRAINT sop_response_obj_chk CHECK (jsonb_typeof(response_snapshot) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_sync_operations_org_branch_status
  ON public.sync_operations (organization_id, branch_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_operations_org_user_created
  ON public.sync_operations (organization_id, user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_sync_operations_updated_at ON public.sync_operations;
CREATE TRIGGER trg_sync_operations_updated_at
  BEFORE UPDATE ON public.sync_operations
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 3. public.sync_conflicts ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  sync_operation_id uuid NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  conflict_reason text NOT NULL,
  local_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  server_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  base_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolution_status text NOT NULL DEFAULT 'OPEN',
  resolution_notes text,
  resolved_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT sconf_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sconf_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE SET NULL (branch_id),
  CONSTRAINT sconf_op_fk FOREIGN KEY (organization_id, sync_operation_id)
    REFERENCES public.sync_operations(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT sconf_reason_chk CHECK (conflict_reason IN (
    'DUPLICATE_MEMBER', 'FIELD_CONFLICT', 'EXPIRED_DYNAMIC_QR', 'EXPIRED_SUBSCRIPTION',
    'SUBSCRIPTION_FROZEN', 'BRANCH_ACCESS_DENIED', 'INVALID_QR_SIGNATURE',
    'REPLAYED_QR_TOKEN', 'DUPLICATE_EVENT', 'SHIFT_NOT_OPEN', 'VERSION_MISMATCH',
    'SERVER_AUTHORITATIVE', 'PERMISSION_DENIED', 'MEMBER_NOT_FOUND', 'OTHER'
  )),
  CONSTRAINT sconf_res_status_chk CHECK (resolution_status IN (
    'OPEN', 'RESOLVED_SERVER', 'RESOLVED_LOCAL', 'RESOLVED_MERGED',
    'APPROVED', 'REJECTED', 'DISMISSED'
  )),
  CONSTRAINT sconf_local_obj_chk CHECK (jsonb_typeof(local_snapshot) = 'object'),
  CONSTRAINT sconf_server_obj_chk CHECK (jsonb_typeof(server_snapshot) = 'object'),
  CONSTRAINT sconf_base_obj_chk CHECK (jsonb_typeof(base_snapshot) = 'object')
);

CREATE INDEX IF NOT EXISTS idx_sync_conflicts_org_branch_status
  ON public.sync_conflicts (organization_id, branch_id, resolution_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_conflicts_op
  ON public.sync_conflicts (organization_id, sync_operation_id);

DROP TRIGGER IF EXISTS trg_sync_conflicts_updated_at ON public.sync_conflicts;
CREATE TRIGGER trg_sync_conflicts_updated_at
  BEFORE UPDATE ON public.sync_conflicts
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 4. public.sync_cursors ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_cursors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  device_id uuid,
  entity_type text NOT NULL,
  cursor_timestamp timestamptz NOT NULL,
  cursor_id text,
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT scur_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT scur_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE SET NULL (branch_id),
  CONSTRAINT scur_device_fk FOREIGN KEY (organization_id, device_id)
    REFERENCES public.sync_devices(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT scur_entity_chk CHECK (entity_type IN (
    'member', 'membership', 'plan', 'cash_shift', 'class_schedule',
    'class_session', 'facility', 'branch', 'settings'
  ))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_sync_cursors_scope
  ON public.sync_cursors (
    organization_id,
    user_id,
    COALESCE(device_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid),
    entity_type
  );

DROP TRIGGER IF EXISTS trg_sync_cursors_updated_at ON public.sync_cursors;
CREATE TRIGGER trg_sync_cursors_updated_at
  BEFORE UPDATE ON public.sync_cursors
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 5. public.offline_payment_intents -------------------------------------------
-- Strictly provisional offline payment submissions awaiting server verification.
-- NEVER mints invoices, receipt numbers, or activates subscriptions directly.
CREATE TABLE IF NOT EXISTS public.offline_payment_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid NOT NULL,
  member_id uuid,
  subscription_id uuid,
  payment_method text NOT NULL,
  amount_cents bigint NOT NULL,
  currency text NOT NULL DEFAULT 'EGP',
  cash_register_id uuid,
  cash_shift_id uuid,
  transfer_reference text,
  notes text,
  status text NOT NULL DEFAULT 'awaiting_verification',
  submitted_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  submitted_device_id uuid,
  client_captured_at timestamptz NOT NULL,
  server_received_at timestamptz NOT NULL DEFAULT now(),
  verified_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  rejection_reason text,
  promoted_payment_id uuid,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT opi_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT opi_org_idemp_key UNIQUE (organization_id, idempotency_key),
  CONSTRAINT opi_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT opi_member_fk FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE SET NULL (member_id),
  CONSTRAINT opi_sub_fk FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE SET NULL (subscription_id),
  CONSTRAINT opi_register_fk FOREIGN KEY (organization_id, cash_register_id)
    REFERENCES public.cash_registers(organization_id, id) ON DELETE SET NULL (cash_register_id),
  CONSTRAINT opi_shift_fk FOREIGN KEY (organization_id, cash_shift_id)
    REFERENCES public.cash_shifts(organization_id, id) ON DELETE SET NULL (cash_shift_id),
  CONSTRAINT opi_device_fk FOREIGN KEY (organization_id, submitted_device_id)
    REFERENCES public.sync_devices(organization_id, id) ON DELETE SET NULL (submitted_device_id),
  CONSTRAINT opi_promoted_pay_fk FOREIGN KEY (organization_id, promoted_payment_id)
    REFERENCES public.payments(organization_id, id) ON DELETE SET NULL (promoted_payment_id),
  CONSTRAINT opi_method_chk CHECK (payment_method IN ('cash', 'bank_transfer')),
  CONSTRAINT opi_amount_chk CHECK (amount_cents > 0),
  CONSTRAINT opi_currency_chk CHECK (char_length(currency) = 3 AND currency = upper(currency)),
  CONSTRAINT opi_status_chk CHECK (status IN ('awaiting_verification', 'verified', 'rejected', 'cancelled')),
  CONSTRAINT opi_sod_chk CHECK (verified_by IS NULL OR verified_by <> submitted_by OR status <> 'verified')
);

CREATE INDEX IF NOT EXISTS idx_offline_payment_intents_org_branch_status
  ON public.offline_payment_intents (organization_id, branch_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_offline_payment_intents_updated_at ON public.offline_payment_intents;
CREATE TRIGGER trg_offline_payment_intents_updated_at
  BEFORE UPDATE ON public.offline_payment_intents
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
