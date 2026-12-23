import { queryOptions } from "@tanstack/react-query";
import { membershipKeys } from "@/lib/query-keys";
import {
  comparePlanVersionsFn,
  getMembershipPlanSettingsFn,
  getPlanDetailsFn,
  listBenefitTypesFn,
  listCurrenciesFn,
  listCustomerTypesFn,
  listEntitlementCategoriesFn,
  listPlanAuditTrailFn,
  listPlansFn,
} from "@/server/functions/membership-plans";

export const currenciesQueryOptions = queryOptions({
  queryKey: [...membershipKeys.plans.all(), "currencies"] as const,
  queryFn: () => listCurrenciesFn({ data: {} }),
  staleTime: 300_000,
});

export const customerTypesQueryOptions = queryOptions({
  queryKey: [...membershipKeys.plans.all(), "customer-types"] as const,
  queryFn: () => listCustomerTypesFn({ data: {} }),
  staleTime: 60_000,
});

export const entitlementCategoriesQueryOptions = queryOptions({
  queryKey: [...membershipKeys.plans.all(), "entitlement-categories"] as const,
  queryFn: () => listEntitlementCategoriesFn({ data: {} }),
  staleTime: 60_000,
});

export const planSettingsQueryOptions = queryOptions({
  queryKey: [...membershipKeys.plans.all(), "settings"] as const,
  queryFn: () => getMembershipPlanSettingsFn({ data: {} }),
  staleTime: 30_000,
});

export const benefitTypesQueryOptions = queryOptions({
  queryKey: membershipKeys.plans.benefitTypes(),
  queryFn: () => listBenefitTypesFn({ data: {} }),
  staleTime: 60_000,
});

export function plansListQueryOptions(
  params: {
    status?: "draft" | "active" | "inactive" | "archived";
    planType?:
      | "standard"
      | "trial"
      | "student"
      | "corporate"
      | "family"
      | "pt_package"
      | "class_pack"
      | "day_pass";
    query?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  return queryOptions({
    queryKey: membershipKeys.plans.list(params),
    queryFn: () =>
      listPlansFn({
        data: {
          status: params.status,
          planType: params.planType,
          query: params.query || undefined,
          page: params.page ?? 1,
          pageSize: params.pageSize ?? 25,
        },
      }),
    staleTime: 30_000,
  });
}

export function planDetailsQueryOptions(planId: string, versionId?: string) {
  return queryOptions({
    queryKey: [...membershipKeys.plans.detail(planId), versionId ?? "latest"] as const,
    queryFn: () => getPlanDetailsFn({ data: { planId, versionId } }),
    enabled: Boolean(planId),
  });
}

export function planAuditTrailQueryOptions(planId: string) {
  return queryOptions({
    queryKey: [...membershipKeys.plans.detail(planId), "audit"] as const,
    queryFn: () => listPlanAuditTrailFn({ data: { planId } }),
    enabled: Boolean(planId),
  });
}

export function comparePlanVersionsQueryOptions(
  planId: string,
  leftVersionId?: string,
  rightVersionId?: string,
) {
  return queryOptions({
    queryKey: [...membershipKeys.plans.detail(planId), "compare", leftVersionId, rightVersionId] as const,
    queryFn: () =>
      comparePlanVersionsFn({
        data: { planId, leftVersionId: leftVersionId!, rightVersionId: rightVersionId! },
      }),
    enabled: Boolean(planId && leftVersionId && rightVersionId && leftVersionId !== rightVersionId),
  });
}
