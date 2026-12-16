# Integrations

External systems plug in here, behind small typed interfaces owned by the
server layer.

## Supabase (wired — self-hosted stack in `gym_backend/`)

`@supabase/supabase-js` is installed and configured against the self-hosted
stack in `gym_backend/` (Docker Compose project `supabase-gym`):

- **Browser client** — `src/integrations/supabase/browser.ts`
  (`getSupabaseBrowserClient()`): publishable/anon-equivalent key from
  `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY`. Returns `null` when
  unconfigured. Low-privilege: any table it touches needs RLS policies.
- **Server client** — `src/server/supabase/client.ts`
  (`getServerSupabaseClient()`): secret key (`SUPABASE_SECRET_KEY`,
  `sb_secret_...`) with legacy service-role fallback
  (`SUPABASE_SERVICE_ROLE_KEY`), from `SUPABASE_URL`. Server-only; bypasses
  RLS, so it stays behind server functions and our RBAC middleware.
- **Health probe** — `src/server/supabase/health.ts`, surfaced as
  `supabase: { configured, reachable }` in `getHealth()`.

Copy values from `gym_backend/.env` (`SUPABASE_PUBLIC_URL`,
`SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SERVICE_ROLE_KEY`) with
`powershell -File scripts/sync-supabase-env.ps1`, then:

```bash
docker compose -f gym_backend/docker-compose.yml up -d   # start the stack
npm run supabase:check                                   # verify connectivity
```

Prisma still owns the application database schema (later phase); when that
phase starts, point `DATABASE_URL` at the Supabase Postgres (session pooler
port `POOLER_PROXY_PORT_SESSION` in `gym_backend/.env`) instead of a local
Postgres. Supabase Auth is not yet wired into `src/server/auth/session.ts` —
that seam remains the single integration point for login/session handling.

Other planned integrations and their seams:

- **File storage** (`STORAGE_DRIVER`, `STORAGE_BUCKET` env): local driver for
  development; S3-compatible driver in production. Server-side only; clients
  receive signed URLs, never credentials.
- **Realtime** (attendance board, notifications): SSE/WebSocket transport
  behind a publish interface; TanStack Query refetch/invalidation on the
  client. TODO: evaluate alongside TanStack DB when it reaches stable.
- **Payments** (subscriptions/invoices): provider adapter interface
  (checkout, webhooks with signature verification, idempotency keys).
  Webhook handlers must verify signatures and re-check amounts server-side.
- **Email**: transactional mail adapter (invitations, receipts, expiry
  reminders) behind a queue-friendly interface.

Rule: adapters live server-side (`src/server/` or here with server-only
imports), configuration is validated in `src/server/env.ts`, and no adapter
credentials ever reach the browser.
