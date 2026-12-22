-- =============================================================================
-- Migration 0021: Notification Definitions & Deduplicated Notification Queue
-- Rollback: DROP TABLE IF EXISTS public.notifications,
--   public.notification_definitions CASCADE;
-- =============================================================================

BEGIN;

CREATE TABLE public.notification_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  channel text NOT NULL DEFAULT 'in_app',
  subject_template text,
  body_template text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT nd_code_fmt_chk CHECK (code ~ '^[a-z][a-z0-9_.]{2,63}$'),
  CONSTRAINT nd_channel_chk CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp', 'push'))
);

CREATE TRIGGER trg_notification_definitions_updated_at
  BEFORE UPDATE ON public.notification_definitions
  FOR EACH ROW EXECUTE FUNCTION app_security.set_updated_at();

COMMENT ON TABLE public.notification_definitions IS 'Reusable lifecycle notification templates and default delivery channels.';

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  branch_id uuid,
  definition_code text NOT NULL REFERENCES public.notification_definitions(code) ON DELETE RESTRICT,
  member_id uuid,
  recipient_user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  recipient_contact text,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  channel text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT notif_org_dedupe_key UNIQUE (organization_id, dedupe_key),
  CONSTRAINT notif_branch_fk
    FOREIGN KEY (organization_id, branch_id)
    REFERENCES public.branches(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT notif_member_fk
    FOREIGN KEY (organization_id, member_id)
    REFERENCES public.members(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT notif_channel_chk CHECK (channel IN ('in_app', 'email', 'sms', 'whatsapp', 'push')),
  CONSTRAINT notif_status_chk CHECK (status IN ('queued', 'sent', 'failed', 'cancelled')),
  CONSTRAINT notif_payload_obj_chk CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX idx_notifications_org_status_created
  ON public.notifications (organization_id, status, created_at DESC);

CREATE INDEX idx_notifications_org_member
  ON public.notifications (organization_id, member_id, created_at DESC)
  WHERE member_id IS NOT NULL;

COMMENT ON TABLE public.notifications IS 'Deduplicated lifecycle notification queue/log. UNIQUE(organization_id, dedupe_key) prevents duplicates on cron retries.';

COMMIT;
