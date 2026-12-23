-- =============================================================================
-- Migration 20261227001000: Convert partial unique index on
--   financial_transactions(organization_id, idempotency_key) to a full UNIQUE
--   constraint so ON CONFLICT (organization_id, idempotency_key) matches cleanly.
--   (PostgreSQL treats NULL values as distinct in standard UNIQUE constraints.)
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS public.uq_financial_transactions_idempotency;

ALTER TABLE public.financial_transactions
  DROP CONSTRAINT IF EXISTS ft_org_idempotency_key;

ALTER TABLE public.financial_transactions
  ADD CONSTRAINT ft_org_idempotency_key UNIQUE (organization_id, idempotency_key);

COMMIT;
