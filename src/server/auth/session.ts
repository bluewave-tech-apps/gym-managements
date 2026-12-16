import { createServerOnlyFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { getServerEnv } from "@/server/env";
import { createLogger } from "@/server/lib/logger";
import { SESSION_COOKIE_NAME } from "@/server/lib/security";
import { permissionsForRoles } from "@/server/auth/permissions";
import type { ClientSession, SessionUser } from "@/types/auth";

const logger = createLogger("auth.session");

/**
 * SERVER-ONLY session resolution (auth integration boundary).
 *
 * The full authentication provider is intentionally NOT implemented in the
 * foundation phase. This module defines the single place where a session
 * will be resolved once a provider is wired in:
 *
 * 1. Read the session cookie.
 * 2. Verify it against the provider (signature/expiry/revocation).
 * 3. Load the user, roles, explicit overrides and data scope from the DB.
 * 4. Resolve effective permissions via `permissionsForRoles` + overrides.
 *
 * Development mode (`AUTH_DEV_MODE=true`, forbidden in production by the
 * env schema) resolves an anonymous super-admin session so screens and
 * server functions can be exercised before auth exists. It must never be
 * reachable in production.
 */
const TOKEN_PLACEHOLDER = "__foundation_no_provider__";

function createDevSessionUser(): SessionUser {
  return {
    id: "dev-user",
    email: "dev@gym.local",
    fullName: "Dev Admin",
    roles: ["super_admin"],
    permissions: permissionsForRoles(["super_admin"]),
    overrides: [],
    scope: { kind: "company" },
    branchId: null,
  };
}

/**
 * TODO(auth phase): verify the session token with the chosen provider
 * (e.g. signed cookie/JWT or opaque token lookup) and map it to a
 * `SessionUser`. Returns null when there is no valid session.
 */
function verifySessionToken(_token: string): SessionUser | null {
  void _token;
  void TOKEN_PLACEHOLDER;
  return null;
}

export const getSession = createServerOnlyFn(async (): Promise<ClientSession> => {
  const env = getServerEnv();

  if (env.AUTH_DEV_MODE) {
    logger.debug("resolved development session (AUTH_DEV_MODE)");
    return { user: createDevSessionUser(), isDevMode: true };
  }

  const token = getCookie(SESSION_COOKIE_NAME);
  if (!token) {
    return { user: null, isDevMode: false };
  }

  const user = verifySessionToken(token);
  return { user, isDevMode: false };
});
