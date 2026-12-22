import { createMiddleware } from "@tanstack/react-start";
import { requireActiveSession, requireAuthenticatedSession } from "@/server/auth/authorization";

/** Requires a verified Supabase session (allows suspended/MFA-pending flows). */
export const sessionMiddleware = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const session = await requireAuthenticatedSession();
  return next({ context: { session } });
});

/** Requires an active user account that has satisfied MFA policy. */
export const activeAuthMiddleware = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    const session = await requireActiveSession();
    return next({ context: { session } });
  },
);
