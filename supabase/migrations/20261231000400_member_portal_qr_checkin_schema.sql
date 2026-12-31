-- =============================================================================
-- Migration 20261231000400: Member Digital Portal & Device-Free Smart QR Check-in
-- Schema extensions:
--   1. Branch geofence & public display metadata (`branches`)
--   2. Self check-in verification policies (`access_policies`)
--   3. `member_self_check_in` / `member_self_check_out` entry/exit methods
--   4. New tables:
--      - `branch_qr_codes` (permanent printable static branch QR identifiers)
--      - `self_checkin_challenges` (single-use HMAC-backed challenge JTIs)
--      - `self_checkin_attempts` (append-only verification audit log; no raw GPS)
--      - `self_checkin_requests` (Balanced-mode GPS-fallback reception review queue)
--      - `member_portal_preferences` (member display & accessibility preferences)
-- =============================================================================

BEGIN;

-- 1. Extend `branches` with geofence & public display columns -----------------
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS latitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS longitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS geofence_radius_meters integer NOT NULL DEFAULT 150,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS public_description text,
  ADD COLUMN IF NOT EXISTS public_description_ar text;

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_latitude_chk,
  ADD CONSTRAINT branches_latitude_chk CHECK (
    latitude IS NULL OR (latitude >= -90 AND latitude <= 90)
  );

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_longitude_chk,
  ADD CONSTRAINT branches_longitude_chk CHECK (
    longitude IS NULL OR (longitude >= -180 AND longitude <= 180)
  );

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_geofence_radius_chk,
  ADD CONSTRAINT branches_geofence_radius_chk CHECK (
    geofence_radius_meters BETWEEN 25 AND 2000
  );

-- 2. Extend `access_policies` with self-check-in verification settings --------
ALTER TABLE public.access_policies
  ADD COLUMN IF NOT EXISTS self_checkin_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS self_checkin_verification_mode text NOT NULL DEFAULT 'balanced',
  ADD COLUMN IF NOT EXISTS self_checkin_challenge_ttl_seconds integer NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS self_checkin_max_gps_accuracy_m integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS self_checkin_cooldown_minutes integer NOT NULL DEFAULT 120,
  ADD COLUMN IF NOT EXISTS self_checkin_allow_checkout_toggle boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS self_checkin_pending_expiry_minutes integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS allowed_public_cidrs text[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_self_checkin_mode_chk,
  ADD CONSTRAINT acp_self_checkin_mode_chk CHECK (
    self_checkin_verification_mode IN ('frictionless', 'balanced', 'strict')
  );

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_self_checkin_challenge_ttl_chk,
  ADD CONSTRAINT acp_self_checkin_challenge_ttl_chk CHECK (
    self_checkin_challenge_ttl_seconds BETWEEN 30 AND 600
  );

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_self_checkin_accuracy_chk,
  ADD CONSTRAINT acp_self_checkin_accuracy_chk CHECK (
    self_checkin_max_gps_accuracy_m BETWEEN 20 AND 500
  );

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_self_checkin_cooldown_chk,
  ADD CONSTRAINT acp_self_checkin_cooldown_chk CHECK (
    self_checkin_cooldown_minutes BETWEEN 0 AND 1440
  );

ALTER TABLE public.access_policies
  DROP CONSTRAINT IF EXISTS acp_self_checkin_pending_expiry_chk,
  ADD CONSTRAINT acp_self_checkin_pending_expiry_chk CHECK (
    self_checkin_pending_expiry_minutes BETWEEN 5 AND 240
  );

-- 3. Extend attendance & access attempt method CHECK constraints --------------
ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_method_chk,
  ADD CONSTRAINT ar_method_chk CHECK (
    entry_method IN (
      'qr', 'barcode', 'rfid', 'nfc', 'manual_search', 'override', 'turnstile',
      'member_self_check_in'
    )
  );

ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS ar_checkout_method_chk,
  ADD CONSTRAINT ar_checkout_method_chk CHECK (
    check_out_method IS NULL OR check_out_method IN (
      'qr', 'manual', 'auto_close', 'correction', 'member_self_check_out'
    )
  );

ALTER TABLE public.membership_access_attempts
  DROP CONSTRAINT IF EXISTS maa_method_chk,
  ADD CONSTRAINT maa_method_chk CHECK (
    entry_method IN (
      'qr', 'barcode', 'rfid', 'nfc', 'manual_search', 'override', 'turnstile',
      'member_self_check_in'
    )
  );

-- 4. `branch_qr_codes` --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.branch_qr_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  branch_id uuid NOT NULL,
  public_code text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'active',
  label text,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  revoked_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revocation_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bqr_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT bqr_public_code_key UNIQUE (public_code),
  CONSTRAINT bqr_public_code_chk CHECK (
    public_code ~ '^br_[A-Za-z0-9_-]{9,61}$'
  ),
  CONSTRAINT bqr_version_chk CHECK (version >= 1),
  CONSTRAINT bqr_status_chk CHECK (status IN ('active', 'revoked')),
  CONSTRAINT bqr_revoked_chk CHECK (
    status <> 'revoked' OR revoked_at IS NOT NULL
  ),
  CONSTRAINT bqr_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_branch_qr_one_active
  ON public.branch_qr_codes (organization_id, branch_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_bqr_org_branch_created
  ON public.branch_qr_codes (organization_id, branch_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_branch_qr_codes_updated_at ON public.branch_qr_codes;
CREATE TRIGGER trg_branch_qr_codes_updated_at
  BEFORE UPDATE ON public.branch_qr_codes
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 5. `self_checkin_challenges` (single-use server-issued HMAC challenge JTIs) -
CREATE TABLE IF NOT EXISTS public.self_checkin_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  branch_qr_code_id uuid NOT NULL,
  jti_hash text NOT NULL,
  verification_mode text NOT NULL,
  client_ip inet,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scc_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT scc_jti_hash_key UNIQUE (jti_hash),
  CONSTRAINT scc_jti_hash_len_chk CHECK (char_length(jti_hash) = 64),
  CONSTRAINT scc_mode_chk CHECK (verification_mode IN ('frictionless', 'balanced', 'strict')),
  CONSTRAINT scc_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id),
  CONSTRAINT scc_member_fk FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT scc_qr_fk FOREIGN KEY (organization_id, branch_qr_code_id)
    REFERENCES public.branch_qr_codes(organization_id, id)
);

CREATE INDEX IF NOT EXISTS idx_scc_expires_at
  ON public.self_checkin_challenges (expires_at);

CREATE INDEX IF NOT EXISTS idx_scc_org_member_created
  ON public.self_checkin_challenges (organization_id, member_id, created_at DESC);

-- 6. `self_checkin_attempts` (append-only; stores distance/flags, NO raw GPS) -
CREATE TABLE IF NOT EXISTS public.self_checkin_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  challenge_id uuid,
  access_attempt_id uuid,
  branch_qr_code_id uuid,
  verification_method text NOT NULL,
  verification_result text NOT NULL,
  within_geofence boolean,
  distance_meters numeric(10,2),
  accuracy_meters numeric(10,2),
  risk_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  denial_reason_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sca_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT sca_method_chk CHECK (
    verification_method IN (
      'qr_challenge', 'qr_gps', 'qr_soft_fallback', 'reception_approved', 'wifi_ip_allowlist'
    )
  ),
  CONSTRAINT sca_result_chk CHECK (
    verification_result IN ('verified', 'soft_fallback', 'pending_review', 'rejected')
  ),
  CONSTRAINT sca_distance_chk CHECK (distance_meters IS NULL OR distance_meters >= 0),
  CONSTRAINT sca_accuracy_chk CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0),
  CONSTRAINT sca_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id),
  CONSTRAINT sca_member_fk FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id),
  CONSTRAINT sca_challenge_fk FOREIGN KEY (organization_id, challenge_id)
    REFERENCES public.self_checkin_challenges(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT sca_access_attempt_fk FOREIGN KEY (organization_id, access_attempt_id)
    REFERENCES public.membership_access_attempts(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT sca_qr_fk FOREIGN KEY (organization_id, branch_qr_code_id)
    REFERENCES public.branch_qr_codes(organization_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_sca_org_branch_created
  ON public.self_checkin_attempts (organization_id, branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sca_org_member_created
  ON public.self_checkin_attempts (organization_id, member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sca_org_result_created
  ON public.self_checkin_attempts (organization_id, verification_result, created_at DESC);

DROP TRIGGER IF EXISTS trg_self_checkin_attempts_immutable ON public.self_checkin_attempts;
CREATE TRIGGER trg_self_checkin_attempts_immutable
  BEFORE UPDATE OR DELETE ON public.self_checkin_attempts
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_log_mutation();

DROP TRIGGER IF EXISTS trg_self_checkin_attempts_no_truncate ON public.self_checkin_attempts;
CREATE TRIGGER trg_self_checkin_attempts_no_truncate
  BEFORE TRUNCATE ON public.self_checkin_attempts
  FOR EACH STATEMENT EXECUTE FUNCTION app_security.prevent_log_truncate();

-- 7. `self_checkin_requests` (GPS-fallback pending reception review queue) ----
CREATE TABLE IF NOT EXISTS public.self_checkin_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  branch_id uuid NOT NULL,
  member_id uuid NOT NULL,
  subscription_id uuid,
  challenge_id uuid,
  access_attempt_id uuid,
  attendance_record_id uuid,
  status text NOT NULL DEFAULT 'pending',
  reason_code text NOT NULL,
  reason_message text,
  distance_meters numeric(10,2),
  accuracy_meters numeric(10,2),
  risk_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at timestamptz NOT NULL,
  reviewed_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT screq_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT screq_status_chk CHECK (
    status IN ('pending', 'approved', 'rejected', 'expired', 'cancelled')
  ),
  CONSTRAINT screq_reviewed_chk CHECK (
    status NOT IN ('approved', 'rejected') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  CONSTRAINT screq_branch_fk FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id),
  CONSTRAINT screq_member_fk FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id),
  CONSTRAINT screq_sub_fk FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.membership_subscriptions(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT screq_challenge_fk FOREIGN KEY (organization_id, challenge_id)
    REFERENCES public.self_checkin_challenges(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT screq_access_attempt_fk FOREIGN KEY (organization_id, access_attempt_id)
    REFERENCES public.membership_access_attempts(organization_id, id) ON DELETE SET NULL,
  CONSTRAINT screq_attendance_fk FOREIGN KEY (organization_id, attendance_record_id)
    REFERENCES public.attendance_records(organization_id, id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_screq_pending_branch
  ON public.self_checkin_requests (organization_id, branch_id, created_at DESC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_screq_org_member_created
  ON public.self_checkin_requests (organization_id, member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_screq_pending_expires
  ON public.self_checkin_requests (expires_at)
  WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_self_checkin_requests_updated_at ON public.self_checkin_requests;
CREATE TRIGGER trg_self_checkin_requests_updated_at
  BEFORE UPDATE ON public.self_checkin_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

-- 8. `member_portal_preferences` ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.member_portal_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  member_id uuid NOT NULL,
  preferred_display_branch_id uuid,
  reduce_motion boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mpref_org_id_key UNIQUE (organization_id, id),
  CONSTRAINT mpref_org_member_key UNIQUE (organization_id, member_id),
  CONSTRAINT mpref_member_fk FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT mpref_display_branch_fk FOREIGN KEY (organization_id, preferred_display_branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE SET NULL
);

DROP TRIGGER IF EXISTS trg_member_portal_preferences_updated_at ON public.member_portal_preferences;
CREATE TRIGGER trg_member_portal_preferences_updated_at
  BEFORE UPDATE ON public.member_portal_preferences
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMIT;
