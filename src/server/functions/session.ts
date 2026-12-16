import { createServerFn } from "@tanstack/react-start";
import { getSession } from "@/server/auth/session";
import type { ClientSession } from "@/types/auth";

/**
 * Client-safe session snapshot for the app shell (nav visibility, dev-mode
 * badge). This is a UX affordance only — authorization always re-resolves
 * the session server-side inside each protected server function.
 */
export const getClientSession = createServerFn().handler(async (): Promise<ClientSession> => {
  return getSession();
});
