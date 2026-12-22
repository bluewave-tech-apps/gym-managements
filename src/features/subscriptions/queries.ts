import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import {
  getSubscriptionDetailsFn,
  listSubscriptionsFn,
} from "@/server/functions/subscriptions";

export function subscriptionsListQueryOptions(params: {
  branchId?: string | null;
  memberId?: string;
  planId?: string;
  status?: "pending_payment" | "scheduled" | "active" | "frozen" | "expired" | "cancelled" | "suspended";
  expiringWithinDays?: number;
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.list(params),
    queryFn: () =>
      listSubscriptionsFn({
        data: {
          branchId: params.branchId ?? null,
          memberId: params.memberId,
          planId: params.planId,
          status: params.status,
          expiringWithinDays: params.expiringWithinDays,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 25,
        },
      }),
    staleTime: 15_000,
  });
}

export function subscriptionDetailsQueryOptions(subscriptionId: string) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.detail(subscriptionId),
    queryFn: () => getSubscriptionDetailsFn({ data: { subscriptionId } }),
    enabled: Boolean(subscriptionId),
  });
}
