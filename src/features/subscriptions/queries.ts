import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import { getSubscriptionBranchAccessFn } from "@/server/functions/branch-access";
import {
  getCancellationRequestFn,
  listCancellationRequestsFn,
} from "@/server/functions/cancellations";
import {
  getEntitlementUsageLedgerFn,
  listSubscriptionEntitlementsFn,
} from "@/server/functions/entitlements";
import { getFreezeDetailsFn, listFreezeRequestsFn } from "@/server/functions/freezes";
import { listGuestPassesFn } from "@/server/functions/guest-passes";
import {
  getSubscriptionDetailsFn,
  getSubscriptionsDashboardFn,
  listSubscriptionsFn,
} from "@/server/functions/subscriptions";

export function subscriptionsListQueryOptions(
  params: {
    branchId?: string | null;
    memberId?: string;
    planId?: string;
    status?:
      | "draft"
      | "pending_approval"
      | "pending_payment"
      | "scheduled"
      | "active"
      | "frozen"
      | "expired"
      | "cancelled"
      | "suspended";
    expiringWithinDays?: number;
    page?: number;
    pageSize?: number;
  } = {},
) {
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

export function subscriptionsDashboardQueryOptions(branchId?: string | null) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.dashboard(branchId),
    queryFn: () => getSubscriptionsDashboardFn({ data: { branchId: branchId ?? null } }),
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

export function subscriptionEntitlementsQueryOptions(subscriptionId: string) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.entitlements(subscriptionId),
    queryFn: () => listSubscriptionEntitlementsFn({ data: { subscriptionId } }),
    enabled: Boolean(subscriptionId),
  });
}

export function entitlementUsageQueryOptions(
  subscriptionId: string,
  params: {
    entitlementId?: string;
    operationType?: "grant" | "reserve" | "consume" | "release" | "adjustment" | "reversal" | "expire";
    page?: number;
    pageSize?: number;
  } = {},
) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.usage(subscriptionId, params),
    queryFn: () =>
      getEntitlementUsageLedgerFn({
        data: {
          subscriptionId,
          entitlementId: params.entitlementId,
          operationType: params.operationType,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 25,
        },
      }),
    enabled: Boolean(subscriptionId),
  });
}

export function subscriptionBranchAccessQueryOptions(subscriptionId: string) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.branchAccess(subscriptionId),
    queryFn: () => getSubscriptionBranchAccessFn({ data: { subscriptionId } }),
    enabled: Boolean(subscriptionId),
  });
}

export function freezeRequestsQueryOptions(
  params: {
    branchId?: string | null;
    subscriptionId?: string;
    status?: "pending" | "approved" | "rejected" | "active" | "completed" | "cancelled";
    page?: number;
    pageSize?: number;
  } = {},
) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.freezes(params),
    queryFn: () => listFreezeRequestsFn({ data: { ...params, page: params.page ?? 1, pageSize: params.pageSize ?? 25 } }),
    staleTime: 15_000,
  });
}

export function freezeDetailsQueryOptions(freezeId: string) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.freezeDetail(freezeId),
    queryFn: () => getFreezeDetailsFn({ data: { freezeId } }),
    enabled: Boolean(freezeId),
  });
}

export function guestPassesQueryOptions(
  params: {
    subscriptionId?: string;
    status?: "issued" | "used" | "expired" | "revoked";
    page?: number;
    pageSize?: number;
  } = {},
) {
  return queryOptions({
    queryKey: params.subscriptionId
      ? membershipKeys.subscriptions.guestPasses(params.subscriptionId)
      : membershipKeys.subscriptions.allGuestPasses(params),
    queryFn: () => listGuestPassesFn({ data: { ...params, page: params.page ?? 1, pageSize: params.pageSize ?? 25 } }),
    staleTime: 15_000,
  });
}

export function cancellationRequestsQueryOptions(
  params: {
    branchId?: string | null;
    subscriptionId?: string;
    status?:
      | "requested"
      | "under_review"
      | "rejected"
      | "approved"
      | "refund_pending"
      | "cancellation_pending"
      | "completed";
    page?: number;
    pageSize?: number;
  } = {},
) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.cancellations(params),
    queryFn: () =>
      listCancellationRequestsFn({ data: { ...params, page: params.page ?? 1, pageSize: params.pageSize ?? 25 } }),
    staleTime: 15_000,
  });
}

export function cancellationDetailsQueryOptions(cancellationId: string) {
  return queryOptions({
    queryKey: membershipKeys.subscriptions.cancellationDetail(cancellationId),
    queryFn: () => getCancellationRequestFn({ data: { cancellationId } }),
    enabled: Boolean(cancellationId),
  });
}
