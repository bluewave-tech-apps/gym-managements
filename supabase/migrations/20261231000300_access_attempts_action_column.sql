-- Add nullable action column to record whether each access attempt was a
-- check_in, check_out, or validate_only operation. Historical rows remain NULL
-- and are inferred gracefully by listAccessAttemptsFn.

ALTER TABLE public.membership_access_attempts
  ADD COLUMN IF NOT EXISTS action text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'maa_action_check'
      AND conrelid = 'public.membership_access_attempts'::regclass
  ) THEN
    ALTER TABLE public.membership_access_attempts
      ADD CONSTRAINT maa_action_check
      CHECK (action IS NULL OR action IN ('check_in', 'check_out', 'validate_only'));
  END IF;
END $$;

COMMENT ON COLUMN public.membership_access_attempts.action IS
  'Intended or performed attendance action for this scan attempt: check_in, check_out, or validate_only.';
