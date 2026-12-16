# Gym Management — Architecture

Modular monolith on TanStack Start (SSR React) + Vite + PostgreSQL (Prisma ORM v7, configured — no schema yet).

## Layers and boundaries

```
Routes (src/routes)          Thin: loaders (prefetch), search validation, page composition
  ↓
Features (src/features)      Business modules: pages, components, forms, tables, query factories
  ↓ server functions         src/server/functions/* — validated input, permission middleware
  ↓
Server infrastructure        src/server/{env,db,auth,lib,middleware} — Prisma, sessions, RBAC, logging
  ↓
PostgreSQL (later phase)     Prisma models/migrations intentionally absent in this foundation
```

Dependency rules:

1. **UI never touches the DB.** Components call server functions via TanStack Query factories (`features/*/queries.ts`).
2. **Server-only code lives in `src/server/`** and is guarded (`createServerOnlyFn`, a `window` check in `env.ts`). Client code must never import it — except the pure RBAC logic in `server/auth/permissions.ts` (I/O-free, shared for identical client UX checks; the server still enforces).
3. **Features own their slice** and may import shared `components/`, `lib/`, `config/`, `types/`. Features do not import each other's internals; cross-feature data flows through server functions.
4. **Shared validation:** one Zod schema per use case, imported by both the form (Standard Schema) and the server function (`.validator()`), plus `zodValidator` for route search params.

## Module map (current)

| Area                  | Location                                 | Responsibility                                                                                |
| --------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| Routing               | `src/routes/`                            | File routes, root loader (session prefetch), `_app` layout (auth boundary), search schemas    |
| Dashboard             | `src/features/dashboard/`                | Overview page + stat cards (mock aggregates via server function)                              |
| Members (preview)     | `src/features/members/`                  | Server-side paginated/filtered/sorted table over mock data                                    |
| Settings              | `src/features/settings/`                 | TanStack Form + shared Zod schema + server field-error mapping demo                           |
| Auth (readiness)      | `src/features/auth/`, `src/server/auth/` | Session query/hooks; server session resolution, RBAC catalog, middleware                      |
| Shared UI             | `src/components/ui/`                     | shadcn/ui primitives (Radix)                                                                  |
| Shared app components | `src/components/shared/`                 | PageHeader, DataTable, Empty/Error states, ConfirmDialog                                      |
| Layout                | `src/components/layout/`                 | AppShell (sidebar/header/breadcrumbs/theme)                                                   |
| Server functions      | `src/server/functions/`                  | Health, dashboard, members list, profile update, client session                               |
| Server infra          | `src/server/lib/`, `db/`, `middleware/`  | Logger, errors, security headers/CSP, rate-limit interface, Prisma client, request middleware |

Planned domain modules (sidebar placeholders, no routes yet): branches, subscriptions, payments/invoices, attendance, trainers/classes, employees, reports. Each will land as `src/features/<domain>/` + `src/server/functions/<domain>.ts` (+ Prisma models in the database phase).

## Shared infrastructure conventions

- **Server state → TanStack Query.** One QueryClient per router instance (`src/router.tsx`, SSR-isolated), created by `src/lib/query-client.ts`. Keys via `src/lib/query-keys.ts` factories; each feature exposes `queryOptions` factories. Loaders `ensureQueryData` with the _same_ options the page reads.
- **Client state → TanStack Store** (`src/stores/ui-store.ts`): sidebar/menu UI state only. Never mirror server data into a store — session state is read through Query for SSR/hydration consistency (a mutable session store races React's selective hydration; see `features/auth/hooks.ts`).
- **Forms → TanStack Form** with Zod schemas as Standard Schema validators. Server field errors (`AppError.fieldErrors`) map back under fields.
- **Tables → TanStack Table v8** via the shared `DataTable` (client mode default; manual server mode for paginated lists) with URL-synced state.
- **Errors → `AppError`** (`src/lib/errors.ts`): stable codes, safe messages, `fieldErrors`. Unknown errors are collapsed to a generic message at the server boundary (`src/server/lib/errors.ts`); stacks live only in server logs.
- **Logging:** structured JSON logger (`src/server/lib/logger.ts`), scope per module, `LOG_LEVEL` controlled. Never log secrets/tokens/bodies.
- **Env:** client config (`src/config/env.ts`, `VITE_*` only) vs server config (`src/server/env.ts`, Zod-validated, fail-fast in production, dev-mode guardrails). Prisma CLI reads `DATABASE_URL` in `prisma.config.ts` only.

## Request lifecycle

1. Request → global request middleware (`src/start.ts`): security headers + request id, then CSRF check for server functions.
2. SSR render: root loader prefetches session; route loaders prefetch page data (`ensureQueryData`); Query dehydration streams to the client.
3. Server function call (client navigation/RPC): Zod validation → auth/permission middleware → handler (Prisma later) → typed result or safe `AppError`.

## Key decisions (see README for versions)

- Prisma pinned to **7.10.1**: registry `latest` currently points at an 8.0.0 RC while `@prisma/client` latest is 7.10.1 stable.
- Zod pinned to **^3.25.76**: TanStack adapters peer-require Zod v3; v3.25 implements Standard Schema, so Form/seach/server validation work natively and the deprecated `@tanstack/zod-form-adapter` is not used.
- TypeScript pinned to **^5.9.3**: `typescript-eslint` peer caps at `<6.1.0`; avoids TS 6/7 toolchain risk in the foundation.
- TanStack Table pinned to **v8.21.3**: v9 is a ground-up API rework without mature examples; v8 is the documented, shadcn-aligned API. The shared `DataTable` confines the future v9 migration to one file.
- **TanStack DB not installed**: latest is `1.0.0-rc.1.8` (release candidate) and overlaps TanStack Query for this app's read patterns. Re-evaluate when stable, for offline/sync-heavy screens (e.g. attendance kiosk).
- Production serving via **srvx** (`srvx --prod -s ../client dist/server/server.js`) per current Start hosting docs; the Vite plugin emits a fetch entry, not Nitro `.output`.
- `npm run build` wraps Vite with `cross-env NODE_ENV=production`: `@vitejs/plugin-react` v6 selects the dev JSX transform (`jsxDEV`) from the build process's `NODE_ENV`, so a plain `vite build` in a clean shell silently emits a bundle that crashes under React's production runtime (`jsxDEV is not a function`). Verified by grepping build output for `jsxDEV`.
- Radix **ScrollArea not used in the shell**: it measures scrollbars client-side and breaks SSR hydration matching; a styled scrollable div is used instead. The primitive remains available in `components/ui/scroll-area.tsx`.

## Security model (summary)

Server-side enforcement everywhere: strict Zod input (unknown fields rejected), permission middleware per server function, data-scope helpers for branch/company reads, CSRF middleware on server-function RPC, OWASP headers incl. CSP, httpOnly/lax session cookie defaults, sanitized error responses, structured logs without secrets. Details and follow-ups: `docs/SECURITY.md`.
