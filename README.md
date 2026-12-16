# Gym Management

Multi-branch gym management system built as a modular monolith on
**TanStack Start** (SSR React) + Vite + Tailwind CSS v4 + shadcn/ui,
with Prisma ORM configured for PostgreSQL.

> **Foundation phase.** Project initialization, architecture, shared
> infrastructure, security foundations and a dashboard shell only.
> No database tables/models/migrations, no business workflows, and no
> real authentication yet — those are explicitly later phases. Dashboard
> and members data are deterministic mocks behind real server functions.

## Quick start

Requires Node.js **>= 22.12**.

```bash
npm install          # installs deps + generates the Prisma client (postinstall)
cp .env.example .env # local defaults already suitable for dev
npm run dev          # http://localhost:3000
```

On Windows PowerShell, if `npm.ps1` misbehaves, use `npm.cmd` (e.g. `npm.cmd run dev`).

### Scripts

| Script                              | Purpose                                                        |
| ----------------------------------- | -------------------------------------------------------------- |
| `npm run dev`                       | Vite dev server (SSR, port 3000)                               |
| `npm run build`                     | Production build → `dist/client` + `dist/server/server.js`     |
| `npm run start`                     | Production server via srvx (`NODE_ENV=production`, `PORT` env) |
| `npm run typecheck`                 | `tsc --noEmit` (strict)                                        |
| `npm run lint` / `lint:fix`         | ESLint (flat config)                                           |
| `npm run format` / `format:check`   | Prettier (+ Tailwind class sorting)                            |
| `npm run test`                      | Vitest unit + component tests                                  |
| `npm run test:coverage`             | Vitest with v8 coverage                                        |
| `npm run test:e2e`                  | Playwright smoke tests (starts dev server)                     |
| `npm run db:generate`               | Regenerate Prisma client (no models yet)                       |
| `npm run db:validate` / `db:format` | Prisma schema checks                                           |
| `npm run db:studio`                 | Prisma Studio (needs a real database + schema; later phase)    |
| `npm run supabase:check`            | Probe the `gym_backend/` Supabase gateway (auth health + storage list) |

First-time E2E browsers: `npm exec -- playwright install chromium`.

## Environment

Copy `.env.example` to `.env`. Never commit `.env`; never prefix a secret
with `VITE_` (only `VITE_*` reaches the browser).

| Variable                            | Scope       | Notes                                                     |
| ----------------------------------- | ----------- | --------------------------------------------------------- |
| `NODE_ENV`                          | server      | `development` locally; `production` must set real secrets |
| `VITE_APP_NAME`                     | client      | Display name                                              |
| `DATABASE_URL`                      | server-only | PostgreSQL URL (Prisma CLI + client adapter)              |
| `AUTH_SECRET`                       | server-only | Required in production (≥32 chars)                        |
| `AUTH_DEV_MODE`                     | server-only | Local dev session; **forbidden in production** (enforced) |
| `SUPABASE_URL` + `SUPABASE_SECRET_KEY` | server-only | Self-hosted Supabase (`gym_backend/`); secret key bypasses RLS — never expose. Optional; URL + key must be set together |
| `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` | client | Browser Supabase client (anon-equivalent; RLS still applies) |
| `STORAGE_DRIVER` / `STORAGE_BUCKET` | server-only | Storage readiness                                         |
| `LOG_LEVEL`                         | server-only | `debug`/`info`/`warn`/`error`                             |

## Architecture

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for layers, module map,
request lifecycle and decision log, and [`docs/SECURITY.md`](docs/SECURITY.md)
for implemented controls and hardening follow-ups. Short version:

- `src/routes` — file routes, loaders, search validation, `_app` layout.
- `src/features/<domain>` — pages/components/forms/tables/query factories per business module.
- `src/server/functions` — validated, permission-checked server functions (the only path to data).
- `src/server` — env, Prisma client, auth/RBAC, logging, security middleware.
- `src/components` — shadcn/ui primitives (`ui/`), shared components (`shared/`), shell (`layout/`).
- `src/lib`, `src/config`, `src/types`, `src/hooks`, `src/stores` — shared foundations.

TanStack responsibilities: **Start** (SSR/routing/server functions),
**Query** (server state), **Form** (forms + Zod Standard Schema),
**Table v8** (data tables), **Store** (ephemeral UI state only),
**Router SSR-Query integration** (per-request QueryClient + dehydration).
**TanStack DB is intentionally not installed** — its latest release is an
RC (`1.0.0-rc.1.8`) and it overlaps Query for this app; re-evaluate when stable.

## Stack & pinned versions

Resolved from the npm registry at scaffold time (Dec 2026):

- TanStack Start 1.170.x, Router 1.171.x, Query 5.108.x, Form 1.33.x, Table **8.21.x** (v9 API rework deferred), Store 0.11.x
- React 19.3, Vite 8.4, TypeScript **5.9.x** (typescript-eslint caps TS <6.1)
- Tailwind CSS 4.3 (`@tailwindcss/vite`), shadcn/ui (new-york, Radix), Lucide
- Zod **3.25.x** (TanStack adapters peer-require v3; Standard Schema native — no deprecated form adapter)
- Prisma **7.10.1** (CLI `latest` currently points at an 8.0.0 RC — pinned deliberately), `@prisma/adapter-pg`, PostgreSQL target
- Vitest 5, Playwright 1.66, ESLint 10, Prettier 3

## What works today

- SSR dashboard shell: collapsible sidebar, mobile sheet nav, header with
  breadcrumbs, branch switcher (mock), theme toggle (light/dark/system),
  user menu, dev-mode indicator. Disabled "Soon" nav items for future modules.
- Dashboard page fed by a permission-checked server function (mock aggregates).
- Members preview demonstrating the production list pattern: validated URL
  search params → loader prefetch → server-side filter/sort/paginate.
- Settings demonstrating TanStack Form + shared Zod schema + server-side
  field-error mapping (try `taken@gym.local`), plus a live health probe.
- `/login` placeholder that honestly reports the deferred auth phase.
- Security headers + CSRF middleware on every request; structured logging.

## Verification (foundation)

- `npm run typecheck` — strict TS, clean.
- `npm run lint` — clean.
- `npm run test` — 28 unit/component tests passed.
- `npm run test:e2e` — 5 Playwright smoke tests passed.
- `npm run build` + `npm run start` — production server verified (SSR 200s, security headers).

## Next phases (recommended order)

1. **Database schema** — Prisma models (company/branches, employees/roles/permissions, members, plans/subscriptions, payments/invoices, attendance, trainers/classes), migrations, seed, and replacing mock server functions with scoped Prisma queries.
2. **Authentication** — provider integration behind `src/server/auth/session.ts`, enable `_app` redirect, session cookie lifecycle.
3. **Core modules** — branches → employees/RBAC admin → members → subscriptions/payments → attendance → trainers/classes → reports.
4. **Integrations** — file storage, email, payments webhooks, realtime; nonce CSP hardening.
