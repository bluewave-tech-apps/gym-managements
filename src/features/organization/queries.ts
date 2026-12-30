import { queryOptions } from "@tanstack/react-query";
import { organizationKeys } from "@/lib/query-keys";
import {
  getOrganizationCurrencyChangeImpactFn,
  getOrganizationDetailsFn,
} from "@/server/functions/organization";

export const ORGANIZATION_SETTINGS_STALE_TIME_MS = 5 * 60_000;
export const ORGANIZATION_SETTINGS_GC_TIME_MS = 10 * 60_000;

export function organizationDetailsQueryOptions(orgId?: string | null) {
  return queryOptions({
    queryKey: organizationKeys.details(orgId),
    queryFn: () => getOrganizationDetailsFn({ data: {} }),
    staleTime: ORGANIZATION_SETTINGS_STALE_TIME_MS,
    gcTime: ORGANIZATION_SETTINGS_GC_TIME_MS,
  });
}

export function organizationCurrencyImpactQueryOptions(
  orgId?: string | null,
  enabled = false,
) {
  return queryOptions({
    queryKey: organizationKeys.currencyImpact(orgId),
    queryFn: () => getOrganizationCurrencyChangeImpactFn({ data: {} }),
    enabled,
    staleTime: 10_000,
  });
}
