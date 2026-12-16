import { createMiddleware } from "@tanstack/react-start";
import { AppError } from "@/lib/errors";
import { createLogger } from "@/server/lib/logger";
import { getSession } from "@/server/auth/session";
import { hasPermission } from "@/server/auth/permissions";
import type { Permission, SessionUser } from "@/types/auth";

const logger = createLogger("auth.middleware");

export interface AuthenticatedContext {
  session: { user: SessionUser };
}

/**
 * Server-function middleware: require an authenticated session.
 *
 * Usage:
 * ```ts
 * export const listMembers = createServerFn()
 *   .middleware([requireAuth])
 *   .handler(async ({ context }) => { ... context.session.user ... })
 * ```
 * Authorization failures throw `AppError`s with safe messages; details are
 * logged server-side only.
 */
export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const session = await getSession();
  if (!session.user) {
    logger.debug("rejected unauthenticated server function call");
    throw AppError.unauthorized();
  }
  const context: AuthenticatedContext = { session: { user: session.user } };
  return next({ context });
});

/**
 * Server-function middleware factory: require authentication AND a
 * specific permission (action-level authorization).
 *
 * This is the enforcement point for the whole application: every protected
 * server function must list the permission it requires. UI hiding is never
 * a substitute.
 */
export function requirePermission(permission: Permission) {
  return createMiddleware({ type: "function" }).server(async ({ next }) => {
    const session = await getSession();
    if (!session.user) {
      throw AppError.unauthorized();
    }
    if (!hasPermission(session.user, permission)) {
      logger.warn("permission denied", {
        userId: session.user.id,
        requiredPermission: permission,
      });
      throw AppError.forbidden();
    }
    const context: AuthenticatedContext = { session: { user: session.user } };
    return next({ context });
  });
}
