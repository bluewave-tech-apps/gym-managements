import { useQuery } from "@tanstack/react-query";
import { clientSessionQueryOptions } from "@/features/auth/queries";
import { hasPermission as hasPermissionServer } from "@/server/auth/permissions";
import type { ClientSession } from "@/types/auth";

const ANONYMOUS_SESSION: ClientSession = { user: null, isDevMode: false };

/**
 * Current client session from TanStack Query.
 *
 * Read via Query (not a mutable store) so server-rendered markup and the
 * first client render always agree: the root loader prefetches this query
 * and SSR dehydrates it. A store mutated by an ancestor's effect during
 * selective hydration caused exactly that class of mismatch — don't
 * reintroduce it for SSR-rendered session state.
 *
 * This remains a UX convenience only; the server re-resolves and enforces
 * authorization on every protected server function.
 */
export function useClientSession(): ClientSession {
  const query = useQuery(clientSessionQueryOptions);
  return query.data ?? ANONYMOUS_SESSION;
}

/**
 * UX-level permission check for rendering (hide/disable affordances).
 * Returns true when there is no user yet (dev/anonymous) so the foundation
 * shell stays fully navigable; the server still enforces real permissions.
 */
export function useHasPermission(permission: string): boolean {
  const { user } = useClientSession();
  if (!user) return true;
  // Same pure logic the server enforces (deny > grant > role, "*" wildcard).
  // permissions.ts is I/O-free, so importing it client-side is safe.
  return hasPermissionServer(user, permission);
}
