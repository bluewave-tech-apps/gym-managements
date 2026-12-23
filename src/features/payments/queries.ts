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
  status?:
    | "pending"
    | "awaiting_verification"
    | "completed"
    | "failed"
    | "rejected"
    | "refunded"
    | "cancelled";
  paymentMethodId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: "payment_date" | "amount" | "payment_number" | "status";
  sortDir?: "asc" | "desc";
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
          paymentMethodId: params.paymentMethodId,
          search: params.search || undefined,
          dateFrom: params.dateFrom || undefined,
          dateTo: params.dateTo || undefined,
          sortBy: params.sortBy ?? "payment_date",
          sortDir: params.sortDir ?? "desc",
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
