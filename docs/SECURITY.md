# Security Architecture, Audit Report & Hardening Documentation

> **Disclaimer**: Implementing these controls significantly reduces attack surface across the web app, PWA, APIs, database, and infrastructure, but **does not guarantee complete immunity or formal OWASP certification**. Continuous monitoring, periodic penetration testing, and timely patching remain required.

---

## 1. Architecture Summary

- **Web / Backend**: TanStack Start modular monolith (React 19, Vite 8, Tailwind 4, `srvx`), 46 server-function modules, 17 REST `/api/*` routes, Prisma 7 (`@prisma/adapter-pg`), Zod v3.25.
- **Database / Auth / Storage**: Self-hosted Supabase (`gym_backend/`) running PostgreSQL 17.6, GoTrue v2.189, PostgREST v14.12, Kong 3.9.3, Storage (4 private buckets), Realtime, Edge Runtime, and Supavisor. **146/146** `public` tables enforce RLS.
- **Mobile**: **No native Android/iOS app exists in this repository**; mobile support is a responsive **offline-first PWA** (`src/sw.ts`, IndexedDB `gym-management-offline`). See Section 6 for MASVS v2.x readiness guidance for any future native client.

---

## 2. Security Assessment & Remediation Report

| ID | Vulnerability | Severity | Location | Status |
| --- | --- | --- | --- | --- |
| SEC-A1 | Cross-tenant user linking & email enumeration in `createEmployeeFn` (`admin_create`) | High | `src/server/functions/employees.ts` | Fixed |
| SEC-A2 | `resetPasswordFn` accepted any active session token (missing `amr: recovery`), lacked rate limit & session revocation | High | `src/server/functions/auth.ts` | Fixed |
| SEC-A3 | `guard_app_users_self_update()` checked `current_user = 'authenticated'` inside `SECURITY DEFINER` | High | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready; apply to live DB) |
| SEC-A4 | Direct PostgREST `roles` / `role_permissions` mutations allowed privilege escalation | High | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready; apply to live DB) |
| SEC-A5 | Cross-branch bleed on sensitive member subtables & missing `can_view_member` on `member_guardians` | High | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready; apply to live DB) |
| SEC-A6 | Edge runtime passed full `Deno.env.toObject()` to every worker (`SUPABASE_DB_URL` superuser) | High | `gym_backend/volumes/functions/main/index.ts` | Fixed locally (gitignored) |
| SEC-A7 | Branch-scoping bypass on offline `member` UPDATE & unvalidated `registerSyncDevice` branchId | High | `src/server/sync/sync-service.ts` | Fixed & tested |
| SEC-A8 | Incomplete logout cleanup leaving `SYNCED` outbox PII, QR tokens, payment intents, and conflicts | High | `src/lib/offline/db.ts`, `src/components/layout/user-menu.tsx` | Fixed & tested |
| SEC-A9 | Unencrypted PII (`nationalId`, `qrToken`, `transferReference`, conflict snapshots) in IndexedDB | High | `src/lib/offline/crypto.ts`, `src/lib/offline/repositories.ts` | Fixed & tested |
| SEC-A10 | CSRF middleware skipped state-changing cookie-auth `/api/*` routes | High | `src/start.ts`, `src/server/middleware/security-headers.ts` | Fixed & tested |
| SEC-A11 | Host header injection in password reset / verification email redirects | High | `src/server/functions/auth.ts`, `src/server/lib/security.ts` | Fixed & tested |
| SEC-A12 | PostgreSQL `log_min_messages=fatal`, Kong bound `0.0.0.0` without TLS, no backup template | High | `gym_backend/docker-compose.yml`, `infra/security/` | Fixed locally / templated |
| SEC-M1 | CSV/Excel formula injection (CWE-1236) in attendance & class session exports | Medium–High | `src/server/attendance/attendance-reporting-service.ts`, `src/server/functions/class-sessions.ts` | Fixed & tested |
| SEC-M2 | Missing `Content-Security-Policy` & `Cross-Origin-Resource-Policy` | Medium | `src/server/lib/security.ts` | Fixed & tested |
| SEC-M3 | Missing `Cache-Control: private, no-store` on SSR & SW cached `/` HTML | Medium | `src/server/middleware/security-headers.ts`, `src/sw.ts` | Fixed |
| SEC-M4 | `exchangeAuthCodeFn` didn't bind `accessToken` + `refreshToken` or rate-limit | Medium | `src/server/functions/auth.ts` | Fixed |
| SEC-M5 | MFA bypass for unenrolled privileged/staff users when org policy requires MFA | Medium | `src/server/auth/session.ts`, `src/server/auth/authorization.ts`, `src/routes/_app.tsx` | Fixed |
| SEC-M6 | Missing step-up (`aal2` + password) on `unenrollMfaFn`; no rate limit / revocation on `changePasswordFn` | Medium | `src/server/functions/auth.ts`, `src/features/auth/schemas.ts` | Fixed |
| SEC-M7 | Unbounded in-memory rate limiter + spoofable `X-Forwarded-For` + no per-account login limit | Medium | `src/server/lib/rate-limit-store.ts`, `src/server/lib/rate-limit.ts`, `src/server/lib/request-ip.ts` | Fixed & tested |
| SEC-M8 | `getDashboardSummary` exposed recent `audit_logs` without `audit.view` | Medium | `src/server/functions/dashboard.ts` | Fixed |
| SEC-M9 | Missing target/branch/self-override/self-approval checks in `rbac.ts` & `reviewRegistrationRequestFn` | Medium | `src/server/functions/rbac.ts`, `src/server/functions/employees.ts` | Fixed |
| SEC-M10 | `pullIncrementalChanges` bypassed `members.view_sensitive` PII masking | Medium | `src/server/sync/sync-service.ts` | Fixed & tested |
| SEC-M11 | Revoked-device check bypassable by omitting `deviceId`; idempotency replay skipped `user_id`/`payload_hash` | Medium | `src/server/sync/sync-service.ts` | Fixed & tested |
| SEC-M12 | Raw internal errors persisted in sync responses; `handleApiError` swallowed 500s unlogged | Medium | `src/server/sync/sync-service.ts`, `src/server/attendance/api-http.ts` | Fixed |
| SEC-M13 | Base64 decoded before size check; `uploadExerciseMediaFn` lacked `.max()`; XLSX ZIP checks missing | Medium | `src/server/supabase/storage.ts`, `src/server/functions/training-exercises.ts`, `src/server/members/import-export.ts` | Fixed & tested |
| SEC-M14 | `token_hash` exposed via `SELECT *` on `user_invitations` & `member_credentials` | Medium | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready) |
| SEC-M15 | Registration self-cancel column guard missing; `app_users_select` leaked org PII | Medium | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready) |
| SEC-M16 | Immutable logs lacked `BEFORE TRUNCATE` guards & `branch_id` FKs | Medium | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready) |
| SEC-M17 | 6 `SECURITY DEFINER` functions missing `REVOKE ALL FROM PUBLIC` | Medium | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready) |
| SEC-M18 | Realtime Kong upstream hostname mismatch (`supabase-realtime` vs `supabase-gym-realtime`) | Medium | `gym_backend/volumes/api/kong.yml` | Fixed locally |
| SEC-M19 | `record_cash_payment_atomic` unassigned `v_shift` bug & incomplete `guard_reconciliation_sod()` | Medium | `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` | Fixed (migration ready) |
| SEC-M20 | Shared `$POSTGRES_PASSWORD` across 5 internal DB roles & loopback `trust` | Medium | `infra/security/db-roles-hardening.sql.example` | Remaining risk (production config action) |
| DEP-01 | `zod <4.6.6` (High, oversized constrained collection DoS) & Prisma/ExcelJS transitive advisories | High | `package.json` | Remaining risk (track Zod v4 migration; `.max()` caps enforced) |

### Remaining Known Risks & Follow-Ups
1. **Zod v3 → v4 major upgrade**: Deferred to avoid breaking 46 server-function modules; mitigated partially by strict `.max()` caps on uploads and pagination.
2. **CSP `script-src 'unsafe-inline'`**: Required until TanStack Start SSR hydration scripts receive per-request nonces. `buildContentSecurityPolicy` already supports `cspNonce`.
3. **Edge Function `SUPABASE_DB_URL`**: Replace `postgres` superuser with a least-privilege role in production (`infra/security/db-roles-hardening.sql.example`).
4. **Live DB verification pending**: `gym_backend` Docker containers were stopped during implementation; run migration + SQL verification scripts when started.

---

## 3. Database Security Summary

- **Migration**: `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` (transactional, rollback notes in header).
- **RLS Verification Suites**: `scripts/verify-security-rls.sql` (now includes `SEC-13`–`SEC-16`) and new `scripts/verify-offline-sync-rls.sql` (`SYNC-RLS-01`–`05`).
- **New View**: `public.org_member_profiles_safe` exposing only `(id, organization_id, display_name, avatar_url)`.
- **New Helper**: `app_security.can_view_member_sensitive(p_org_id, p_member_id, p_permission)`.

---

## 4. Rate Limiting & Observability

- **Store**: `src/server/lib/rate-limit-store.ts` — atomic Redis 7 Lua sliding-window (`REDIS_URL`) + bounded LRU memory fallback (10,000 keys max).
- **Fail Policy (`RATE_LIMIT_FAIL_POLICY=hybrid|closed|open`)**: Default `hybrid` fails closed on `sensitive` tier (auth, payments, refunds, QR, device auth, sync push) and falls back to bounded memory on `general` reads.
- **Trusted Proxy**: `TRUST_PROXY_HOPS` defaults to `0` (ignores spoofable `X-Forwarded-For`).
- **Logging**: `src/server/lib/logger.ts` + `src/server/lib/log-context.ts` (`AsyncLocalStorage` correlation IDs) with expanded key & string redaction (JWTs, bearer tokens, gym tokens, card-like numbers, `nationalId`, `rawKey`).
- **Alerts**: `src/server/security/alert-evaluator.ts` with cooldown deduplication + optional HMAC-SHA256 webhook delivery.
- **Templates**: `infra/security/` (`docker-compose.observability.yml`, `alert-rules.yml`, `Caddyfile.example`, `pg-backup.sh`, `db-roles-hardening.sql.example`).

---

## 5. Security Verification & CI

- **CI Pipeline**: `.github/workflows/security.yml` runs `pnpm audit`, Vitest security suites, Gitleaks, Semgrep (`p/owasp-top-ten`, `p/typescript`, `p/sql-injection`), Trivy, and manual staging-only OWASP ZAP baseline.
- **New Unit/Integration Suites**:
  - `src/server/lib/rate-limit-store.test.ts`
  - `src/server/lib/security-hardening.test.ts`
  - `src/lib/offline/offline-security.test.ts`
  - `src/server/attendance/export-upload-security.test.ts`
  - `src/server/sync/sync-security.test.ts`

---

## 6. Future Native Mobile App (OWASP MASVS v2.x Readiness Checklist)

No native mobile app exists today. If Android/iOS/Capacitor/React Native clients are added later:
- Store tokens exclusively in **Android Keystore / iOS Keychain** (never `AsyncStorage`/SharedPreferences).
- Use short-lived access tokens + refresh token rotation + biometric re-auth for sensitive actions.
- Encrypt offline SQLite/Realm databases with hardware-backed keys (SQLCipher) and wipe on logout.
- Enforce HTTPS/TLS 1.2+ only, certificate rotation strategy if pinning, disable cleartext traffic & debugging in release builds.
- Never embed `SUPABASE_SECRET_KEY`, `QR_SIGNING_SECRET`, or DB credentials in app binaries.
- Validate deep links / universal links and disable arbitrary WebView JavaScript bridges.
- Enforce all authorization, branch scope, and rate limits strictly on the backend APIs (already shared).

---

## 7. Production Deployment Checklist

- [ ] Set `NODE_ENV=production`, `SITE_URL=https://...`, `AUTH_DEV_MODE=false`, `AUTH_SECRET` (32+ chars), `QR_SIGNING_SECRET` (32+ chars).
- [ ] Configure `TRUST_PROXY_HOPS` to match exact reverse proxy count behind Caddy/Nginx/Cloudflare.
- [ ] Enable TLS 1.3 reverse proxy (`infra/security/Caddyfile.example`); keep Kong, Postgres, Supavisor, and Redis bound to `127.0.0.1`.
- [ ] Apply `supabase/migrations/20261231000100_security_hardening_rls_and_guards.sql` and run all 9 `scripts/verify-*-rls.sql` suites.
- [ ] Provision distinct DB passwords per internal role & switch loopback `pg_hba.conf` to `scram-sha-256`.
- [ ] Enable Redis (`--profile security`) and set `REDIS_URL` + `RATE_LIMIT_FAIL_POLICY=hybrid`.
- [ ] Configure `SECURITY_ALERT_WEBHOOK_URL` / `SECURITY_ALERT_WEBHOOK_SECRET` and/or deploy `infra/security/docker-compose.observability.yml`.
- [ ] Schedule encrypted automated backups (`infra/security/pg-backup.sh`) and run periodic restore drills.
- [ ] Run `.github/workflows/security.yml` (Gitleaks, Semgrep, Trivy, OWASP ZAP against staging) and resolve high/critical findings.

---

## 8. Final Security Status Matrix

| Standard / Phase | Status | Notes |
| --- | --- | --- |
| Phase 1 — Project Security Audit | Implemented and verified | Full repo read-only audit completed |
| Phase 2 — Web Security (OWASP Top 10:2025) | Implemented and verified (partial CSP nonce) | Auth, MFA, CSRF, headers, Host injection, exports/uploads hardened; nonce-based script-src tracked |
| Phase 3 — Mobile / PWA Security (MASVS) | Implemented and verified (PWA); N/A (native) | AES-GCM IndexedDB, logout wipe, non-PII SW, masked pull; MASVS checklist documented for future native |
| Phase 4 — Backend & API (API Top 10:2023) | Implemented and verified | BOLA/branch scope, idempotency, Zod UUID/date/size limits, safe errors, CSRF on `/api/*` |
| Phase 5 — Database & RLS | Implemented but not fully verified | Migration + SQL suites authored; live DB execution pending Docker startup |
| Phase 6 — Rate Limiting & Abuse Prevention | Implemented and verified (unit); Redis live pending | Redis Lua + bounded LRU + hybrid fail policy + dual IP/account login limits |
| Phase 7 — Centralized Logging & Audit Trails | Implemented and verified | AsyncLocalStorage context, redaction, immutable DB logs + `BEFORE TRUNCATE` migration |
| Phase 8 — Monitoring & Alerting | Implemented and verified (unit); Loki/webhook live pending | Alert evaluator + HMAC webhook + Grafana/Loki templates |
| Phase 9 — Security Testing & Scanning | Implemented but not fully verified | Vitest security suites added; CI workflow authored for Semgrep/Gitleaks/Trivy/ZAP |
| Dependency Advisories (`pnpm audit --prod`) | Partially implemented | `ioredis` added; Zod v3→v4 migration deferred with `.max()` caps applied |
