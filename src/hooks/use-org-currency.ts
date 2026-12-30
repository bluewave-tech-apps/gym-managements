import { useQuery } from "@tanstack/react-query";
import { sessionQueryOptions } from "@/features/auth/queries";
import { useOrganizationStore } from "@/stores/organization-store";

/**
 * Returns the active organization's configured ISO-4217 currency code.
 * Reads from the Zustand organization store for instant reactive updates,
 * with a fallback to `sessionQueryOptions` prior to client hydration (SSR).
 */
export function useOrgCurrency(): { currencyCode: string | undefined; isLoaded: boolean } {
  const storeCurrency = useOrganizationStore((s) => s.currencyCode);
  const storeHydrated = useOrganizationStore((s) => s.isHydrated);
  const { data: session, isLoading } = useQuery({
    ...sessionQueryOptions,
    enabled: !storeHydrated,
  });

  if (storeHydrated) {
    return {
      currencyCode: storeCurrency ?? undefined,
      isLoaded: true,
    };
  }

  const activeMembership = session?.memberships.find(
    (m) => m.organizationId === session.activeOrganizationId,
  );
  return {
    currencyCode: activeMembership?.currencyCode,
    isLoaded: !isLoading && Boolean(session),
  };
}
