# Training Programs — Test Plan

1. **Unit Tests (Vitest — `src/server/training-programs/__tests__/`):**
   - `dates.test.ts`: inclusive `planned_end_date`, `scheduled` vs `active`, `no_expiry`/NULL validity, session date calculation.
   - `validation.test.ts`: flexible prescription validation, publish validation, `buildFieldDiff`.
   - `conflicts.test.ts`: multi-active-program overlapping days, duration, opposing goals, weekly frequency.
   - `permissions.test.ts`: dual-catalog alias fallback, explicit `override_deny` blocking, `assignmentsCreate` never aliased to `customize`.
   - `lifecycle.test.ts`: invalid pause/resume/complete/cancel transitions, extension date & cap validation.
   - `workouts.test.ts`: flexible cardio/duration logging, RPE range, dynamic missed-workout derivation.
2. **Database & RLS Tests (`scripts/verify-training-programs-rls.sql`):** 13 rolled-back SQL assertions covering cross-org isolation, publish locks, immutability, primary trainer uniqueness, open pause uniqueness, audit immutability, and write privilege revocation on `authenticated`.
3. **Concurrency Tests (`scripts/test-training-programs-concurrency.mjs`):** Multi-connection PostgreSQL race tests verifying single active primary trainer and duplicate idempotency key rejection.
4. **E2E Smoke Tests (`tests/e2e/training-programs.spec.ts`):** Unauthenticated redirects on all 17 new Training Programs routes.
5. **Quality Gates:** `pnpm typecheck`, `pnpm exec eslint ...`, `pnpm test`, and `pnpm build`.
