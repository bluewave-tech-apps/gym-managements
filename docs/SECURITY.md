# Security foundations

Implemented in this foundation phase (OWASP-oriented). The authentication
provider itself is deferred; the boundaries below are where it plugs in.

## Implemented

| Control                                                                                                                                 | Where                                                                     |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Strict server-side input validation (Zod, unknown fields rejected)                                                                      | `src/server/functions/*`, schemas in features                             |
| Authorization middleware per server function (401/403, safe messages)                                                                   | `src/server/auth/middleware.ts`                                           |
| RBAC catalog: multi-role union, explicit grant/deny (deny wins), `*` wildcard, company/branch/self data scopes                          | `src/server/auth/permissions.ts`                                          |
| CSRF protection for server-function RPC (same-origin)                                                                                   | `src/start.ts` (`createCsrfMiddleware`)                                   |
| Security headers on every request: CSP, `nosniff`, frame denial, referrer policy, permissions policy, COOP, HSTS (prod), `x-request-id` | `src/server/middleware/security-headers.ts`, `src/server/lib/security.ts` |
| Secure session-cookie defaults (httpOnly, SameSite=Lax, Secure in prod)                                                                 | `src/server/lib/security.ts`                                              |
| Environment validation, fail-fast in production; `AUTH_DEV_MODE` forbidden in prod; secrets never client-exposed                        | `src/server/env.ts`, `src/config/env.ts`                                  |
| Sanitized errors: unknown failures collapse to a generic message; stacks only in server logs                                            | `src/lib/errors.ts`, `src/server/lib/errors.ts`                           |
| Structured logging without secrets                                                                                                      | `src/server/lib/logger.ts`                                                |
| Mass-assignment protection: handlers pick validated fields explicitly; `.strict()` schemas                                              | e.g. `src/server/functions/profile.ts`                                    |
| Parameterized queries only (Prisma) — no string-built SQL, ever                                                                         | `src/server/db/client.ts` (database phase)                                |
| Rate-limit interface + in-memory token bucket (swap for Redis multi-instance)                                                           | `src/server/lib/rate-limit.ts`                                            |

## Deferred / follow-ups (auth + hardening phases)

1. **Identity provider integration** in `src/server/auth/session.ts` (`verifySessionToken` seam): issue/verify session cookie, load user+roles+overrides+scope, resolve permissions. Enable the `_app` redirect to `/login`.
2. **Nonce-based CSP** (drop `script-src 'unsafe-inline'`) via a custom server entry once the provider phase touches `src/server.ts`.
3. **Shared rate limiting** (Redis) + per-route limits (login, mutations) and dirty-IP handling behind a proxy.
4. **CORS policy** for any future API routes (same-origin by default today; no CORS headers emitted).
5. **Audit log** of permission denials and sensitive mutations (`audit.read` permission already catalogued).
6. **Token/password flows** (reset, invitation), email verification — provider-dependent.
7. **File upload validation** when storage lands (type/size sniffing, signed URLs, AV scan hook).

## Rules for contributors

- Hiding UI is never authorization. Every protected server function lists its required permission via middleware.
- Never trust client-supplied ids, scopes, roles, or prices — resolve them from the session/DB on the server.
- Never spread raw input into a record (`{ ...input }` into Prisma writes); pick fields from the validated schema.
- Never log or return secrets, tokens, connection strings, or stack traces to clients.
- New env vars: server-only in `src/server/env.ts` (Zod), client-safe only with `VITE_` prefix in `src/config/env.ts`, documented in `.env.example`.
