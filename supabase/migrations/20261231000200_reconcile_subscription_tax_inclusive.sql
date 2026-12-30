-- Reconciliation migration: captures tax_inclusive columns and CHECK constraints
-- on membership_subscriptions and subscription_plan_snapshots matching live DB state.
-- Idempotent and safe to run on both fresh and existing databases.

ALTER TABLE public.membership_subscriptions
  ADD COLUMN IF NOT EXISTS tax_inclusive boolean NOT NULL DEFAULT false;

ALTER TABLE public.subscription_plan_snapshots
  ADD COLUMN IF NOT EXISTS tax_inclusive boolean NOT NULL DEFAULT false;

-- Safe backfill for any legacy tax-inclusive subscription rows where tax_inclusive
-- was still defaulted to false (never modifies rows that already satisfy the constraint).
UPDATE public.membership_subscriptions
SET tax_inclusive = true
WHERE tax_inclusive = false
  AND tax_amount > 0
  AND final_price = original_price - discount_amount;

UPDATE public.subscription_plan_snapshots sps
SET tax_inclusive = true
FROM public.membership_subscriptions ms
WHERE sps.subscription_id = ms.id
  AND sps.tax_inclusive = false
  AND ms.tax_inclusive = true
  AND sps.tax_amount > 0
  AND sps.final_amount = sps.base_price - sps.discount_amount;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.membership_subscriptions'::regclass
      AND conname = 'ms_final_price_chk'
      AND pg_get_constraintdef(oid) ILIKE '%tax_inclusive%'
  ) THEN
    ALTER TABLE public.membership_subscriptions
      DROP CONSTRAINT IF EXISTS ms_final_price_chk;
    ALTER TABLE public.membership_subscriptions
      ADD CONSTRAINT ms_final_price_chk CHECK (
        final_price >= 0
        AND (
          (tax_inclusive = true AND final_price = original_price - discount_amount)
          OR (tax_inclusive = false AND final_price = original_price - discount_amount + tax_amount)
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.subscription_plan_snapshots'::regclass
      AND conname = 'sps_final_amt_chk'
      AND pg_get_constraintdef(oid) ILIKE '%tax_inclusive%'
  ) THEN
    ALTER TABLE public.subscription_plan_snapshots
      DROP CONSTRAINT IF EXISTS sps_final_amt_chk;
    ALTER TABLE public.subscription_plan_snapshots
      ADD CONSTRAINT sps_final_amt_chk CHECK (
        final_amount >= 0
        AND (
          (tax_inclusive = true AND final_amount = base_price - discount_amount)
          OR (tax_inclusive = false AND final_amount = base_price - discount_amount + tax_amount)
        )
      );
  END IF;
END $$;
