# Security Architecture & Controls

## Implemented Controls

| Control | Implementation |
| --- | --- |
| Multi-tenant DB Isolation | Composite `(organization_id, id)` FKs + RLS enabled on all `25` `public` tables |
| Non-recursive RLS Helpers | `app_security.*` (`SECURITY DEFINER`, `SET search_path = ''`, revoked from `PUBLIC`/`anon`) |
| Column-level Self-Update Guards | Triggers block `authenticated` users from mutating `app_users.{email,status,status_reason}` or protected `members` columns |
| Zero Password Storage in App Schema | Auth credentials & MFA secrets stay strictly in Supabase-managed `auth.*` |
| Backend 9-Step RBAC Precedence | `src/server/auth/authorization.ts` mirrors `app_security.has_permission_for_user` (deny wins across scopes; grant never bypasses suspension/isolation) |
| Anti-Privilege-Escalation | `src/server/auth/context.ts` blocks unheld permission delegation, cross-org custom roles, platform role tenant grants, self-elevation, and editing `is_system=true` roles |
| Secure Invitation Tokens | 256-bit CSPRNG token emailed only; SHA-256 `token_hash` stored; atomic single-use acceptance + verified email match |
| Maker-Checker Approvals | Backend + DB trigger block self-approval; canonical SHA-256 snapshot check separates `status='approved'` from `execution_status` |
| Immutable Audit & Security Logs | `BEFORE UPDATE OR DELETE` trigger raises `42501`; centralized recursive secret redaction in `src/server/lib/logger.ts` and `src/server/lib/audit.ts` |
| HTTP & Session Hardening | HTTP-only/SameSite=Lax/Secure(prod) cookies, CSRF middleware (`src/start.ts`), OWASP headers + `x-request-id`, rate limiting (`src/server/lib/rate-limit.ts`), open-redirect sanitizer |
| Zero Service-Role Exposure | `src/server/supabase/admin.ts` guarded against browser imports; verified clean in `dist/client/assets` |

## Automated Security Verification

- **SQL/RLS Suite:** `scripts/verify-security-rls.sql` (tests `SEC-01` through `SEC-08b`, rolled back cleanly).
- **Schema Assertions:** `supabase/migrations/20261222001500_verify_schema_and_rls.sql`.
- **Unit Tests:** `src/server/auth/authorization.test.ts`, `src/server/auth/rbac-guards.test.ts`, `src/server/approvals/engine.test.ts`, `src/server/lib/security.test.ts`.

## Membership Lifecycle Security Controls

| Control | Implementation |
| --- | --- |
| Opaque Zero-PII QR Credentials | CSPRNG `gml_<base64url>` token returned once; only SHA-256 `token_hash` stored in `member_credentials`. Immediate revocation & `forged_qr_attempt` security events. |
| Full-Payment-Only & Immutability | DB triggers `trg_payments_full_amount`, `trg_subs_payment_gate`, `trg_payments_immutable`, `trg_payment_refunds_amount_guard`, and `trg_payment_refunds_immutable`. |
| Append-Only Operational Trails | `BEFORE UPDATE OR DELETE` immutability triggers on `subscription_benefit_snapshots`, `subscription_status_history`, `membership_access_attempts`; delete blocked on `attendance_records`. |
| Duplicate Session Prevention | Partial unique index `uq_attendance_open_session` prevents multiple open check-ins for the same member. |
| Camera Policy | `permissions-policy` narrowed to `camera=(self)` for QR scanner support only. |
| Rate Limiting | Token-bucket limits added for `qrValidate`, `paymentRecord`, and `memberSearch`. |
| SQL Verification Suite | Extended `scripts/verify-security-rls.sql` with `SEC-09`–`SEC-12` (partial payment block, unpaid activation block, payment immutability, tenant isolation, cron idempotency). |
