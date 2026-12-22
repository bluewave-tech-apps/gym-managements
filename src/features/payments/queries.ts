import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import {
  getPaymentDetailsFn,
  listPaymentMethodsFn,
  listPaymentsFn,
} from "@/server/functions/payments";

export const paymentMethodsQueryOptions = queryOptions({
  queryKey: membershipKeys.payments.methods(),
  queryFn: () => listPaymentMethodsFn({ data: {} }),
  staleTime: 60_000,
});

export function paymentsListQueryOptions(params: {
  branchId?: string | null;
  memberId?: string;
  subscriptionId?: string;
  status?: "pending" | "completed" | "failed" | "refunded" | "cancelled";
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: membershipKeys.payments.list(params),
    queryFn: () =>
      listPaymentsFn({
        data: {
          branchId: params.branchId ?? null,
          memberId: params.memberId,
          subscriptionId: params.subscriptionId,
          status: params.status,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 25,
        },
      }),
    staleTime: 15_000,
  });
}

export function paymentDetailsQueryOptions(paymentId: string) {
  return queryOptions({
    queryKey: membershipKeys.payments.detail(paymentId),
    queryFn: () => getPaymentDetailsFn({ data: { paymentId } }),
    enabled: Boolean(paymentId),
  });
}
