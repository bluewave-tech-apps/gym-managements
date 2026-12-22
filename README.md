# Gym Management SaaS

Multi-tenant, multi-branch Gym Management SaaS platform built with **TanStack Start** (SSR React 19), **Tailwind CSS v4**, **shadcn/ui**, **Prisma 7**, and **self-hosted Supabase** (PostgreSQL 17.6, GoTrue Auth, PostgREST, Storage, Supavisor).

> **Phase 1 Complete — Database Foundation & Identity Management.** Includes full multi-tenant database schema (25 RLS-protected tables), Supabase Auth + TOTP MFA + Mailpit SMTP, Hybrid RBAC with overrides and permission-aware navigation, maker-checker Approvals, immutable Audit & Security logs, and EN/AR RTL shell support.

## Quick start

Requires Node.js **>= 22.12**, **pnpm 10+**, and Docker (for `gym_backend/`).

```bash
pnpm install              # installs deps + generates Prisma 7 client
cp .env.example .env      # then run scripts/sync-supabase-env.ps1
pnpm supabase:check       # verifies Supabase gateway & storage
pnpm dev                  # http://localhost:3205
```

### Scripts

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Vite dev server (SSR, port `3205`) |
| `pnpm build` | Production build → `dist/client` + `dist/server/server.js` |
| `pnpm start` | Production server via `srvx` |
| `pnpm typecheck` | `tsc --noEmit` (strict) |
| `pnpm lint` / `lint:fix` | ESLint 10 flat config |
| `pnpm format` / `format:check` | Prettier (+ Tailwind plugin) |
| `pnpm test` | Vitest unit + component tests (`9` files, `33` tests) |
| `pnpm test:e2e` | Playwright smoke tests (redirects, login, status pages) |
| `pnpm db:generate` / `db:validate` | Prisma 7 client generation & validation |
| `pnpm supabase:check` | Probe Supabase gateway (auth health + storage list) |

### Local Services (`gym_backend/`)

- **Kong API Gateway:** `http://localhost:8005`
- **Supavisor Session Pooler (Prisma / DDL):** `127.0.0.1:5455` (`postgres.gym`)
- **Supavisor Transaction Pooler:** `127.0.0.1:6555` (`postgres.gym`)
- **Mailpit SMTP Web UI (dev email inspection):** `http://127.0.0.1:8025` (SMTP `:2500`, alias `supabase-mail`)

### Database Migrations

SQL-first ordered migrations live in `supabase/migrations/` (`0001`–`0015`) as the single DDL source of truth, followed by `pnpm exec prisma db pull` and `pnpm db:generate`.

- Re-run security/RLS isolation checks anytime (rolled back cleanly):
  `Get-Content -Raw scripts/verify-security-rls.sql | docker exec -i supabase-gym-db psql -U supabase_admin -d gym -v ON_ERROR_STOP=1`

### Environment Notes

- Root `.env` holds `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (server-only), and `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (client-safe).
- Run `powershell -ExecutionPolicy Bypass -File scripts/sync-supabase-env.ps1` after changing `gym_backend/.env`.
- Never commit `.env` or prefix server secrets with `VITE_`.
