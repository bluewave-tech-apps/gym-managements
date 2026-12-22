import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import {
  getPlanDetailsFn,
  listBenefitTypesFn,
  listPlansFn,
} from "@/server/functions/membership-plans";

export const benefitTypesQueryOptions = queryOptions({
  queryKey: membershipKeys.plans.benefitTypes(),
  queryFn: () => listBenefitTypesFn({ data: {} }),
  staleTime: 60_000,
});

export function plansListQueryOptions(params: {
  status?: "draft" | "active" | "inactive" | "archived";
  branchId?: string | null;
  query?: string;
  page?: number;
  pageSize?: number;
} = {}) {
  return queryOptions({
    queryKey: membershipKeys.plans.list(params),
    queryFn: () =>
      listPlansFn({
        data: {
          status: params.status,
          branchId: params.branchId ?? null,
          query: params.query || undefined,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 25,
        },
      }),
    staleTime: 30_000,
  });
}

export function planDetailsQueryOptions(planId: string) {
  return queryOptions({
    queryKey: membershipKeys.plans.detail(planId),
    queryFn: () => getPlanDetailsFn({ data: { planId } }),
    enabled: Boolean(planId),
  });
}
