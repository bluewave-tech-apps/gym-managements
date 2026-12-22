# Quickstart & Verification Guide: Membership Lifecycle Engine

## Prerequisites
- Node.js >= 22.12, `pnpm 10.26+`, Docker running `gym_backend/` (`supabase-gym-db` healthy).
- Environment synced via `powershell -ExecutionPolicy Bypass -File scripts/sync-supabase-env.ps1`.
- Verify gateway: `pnpm supabase:check`.

## Applying Migrations & Syncing Prisma 7 (after Phase 1+ SQL migrations exist)
```powershell
# Apply ordered SQL migrations (0016-0025) to local Postgres
Get-ChildItem supabase/migrations/20261222001[6-9]*.sql, supabase/migrations/20261222002*.sql |
  Sort-Object Name |
  ForEach-Object { Get-Content -Raw $_.FullName | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1 }

# Pull schema into Prisma & regenerate client
pnpm exec prisma db pull
pnpm db:generate
pnpm db:validate
```

## Security, RLS & Idempotency Verification
```powershell
# Re-run SQL RLS isolation suite (rolled back cleanly)
Get-Content -Raw scripts/verify-security-rls.sql |
  docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1

# Confirm migrations are idempotent (re-run seed 0024 twice)
Get-Content -Raw supabase/migrations/20261222002400_seed_membership_rbac_and_catalog.sql |
  docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1
```

## Automated Test & Quality Gates
```powershell
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test           # Vitest unit + integration + RBAC authorization suites
pnpm build          # Production SSR + client bundle check (zero server-secret leakage)
pnpm test:e2e       # Playwright end-to-end lifecycle smoke tests
```

## End-to-End Acceptance Walkthrough
1. Sign in as **Org Owner / Admin** → verify startup loads permissions once and sidebar displays authorized Membership Lifecycle sections.
2. Configure **Membership Plan** (1-Month Gold, 14 freeze days, max 2 freezes, daily visit limit = 1, Branch A + B).
3. Sign in as **Receptionist (Branch A)** → register walk-in member (no Auth login required) → confirm unique member code & QR credential issued; attempt duplicate phone → blocked/warned.
4. Create **Subscription** via 6-step wizard → verify `pending_payment` status and immutable snapshots; edit plan price → confirm subscription price unchanged.
5. Attempt **partial payment** → rejected; record **InstaPay full payment** → stays `pending` until verified; sign in as **Accountant** → verify payment → subscription atomically transitions to `active` (or `scheduled` for future start date).
6. Sign in as **Attendance Staff (Branch A)** → scan QR → `Access Allowed` + attendance session opened; re-scan → duplicate open session prevented; check out.
7. Test **Branch B restriction**, **forged QR**, **freeze extension**, **early renewal** (`prev.end_date + 1`), and **`pg_cron` tick** (`Scheduled → Active`, `Active → Expired`, deduplicated notifications).
8. Verify **Trainer** cannot open `/payments` or view pricing fields; **Receptionist** cannot issue refunds or view Branch B payments.
