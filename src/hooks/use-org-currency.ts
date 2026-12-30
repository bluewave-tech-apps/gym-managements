import { useQuery } from "@tanstack/react-query";
import { sessionQueryOptions } from "@/features/auth/queries";

/**
 * Returns the active organization's configured ISO-4217 currency code from session context.
 */
export function useOrgCurrency(): { currencyCode: string | undefined; isLoaded: boolean } {
  const { data: session, isLoading } = useQuery(sessionQueryOptions);
  const activeMembership = session?.memberships.find(
    (m) => m.organizationId === session.activeOrganizationId,
  );
  return {
    currencyCode: activeMembership?.currencyCode,
    isLoaded: !isLoading && Boolean(session),
  };
}
