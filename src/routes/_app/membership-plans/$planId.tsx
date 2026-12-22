import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PlanForm } from "@/features/membership-plans/components/plan-form";
import {
  benefitTypesQueryOptions,
  planDetailsQueryOptions,
} from "@/features/membership-plans/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { setPlanStatusFn, updatePlanFn } from "@/server/functions/membership-plans";

export const Route = createFileRoute("/_app/membership-plans/$planId")({
  head: () => ({ meta: [{ title: `Plan Details · ${APP_NAME}` }] }),
  component: PlanDetailPage,
});

function PlanDetailPage() {
  const { planId } = Route.useParams();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const planQuery = useQuery(planDetailsQueryOptions(planId));
  const benefitsQuery = useQuery(benefitTypesQueryOptions);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.all() });
  };

  const updateMutation = useMutation({
    mutationFn: updatePlanFn,
    onSuccess: async () => {
      toast.success("Plan updated (existing subscriptions unaffected)");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const statusMutation = useMutation({
    mutationFn: setPlanStatusFn,
    onSuccess: async () => {
      toast.success("Plan status updated");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (planQuery.isPending || benefitsQuery.isPending) return <Skeleton className="h-64 w-full" />;
  if (planQuery.isError) {
    return <ErrorState error={planQuery.error} onRetry={() => void planQuery.refetch()} />;
  }

  const plan = planQuery.data;

  return (
    <ProtectedRoute permission="membership_plans.view" screenCode="SCR-PLN-03">
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title={plan.name}
          description={`${plan.planCode} · ${plan.durationValue} ${plan.durationUnit} · ${plan.basePrice.toFixed(2)} ${plan.currencyCode}`}
          actions={
            <div className="flex items-center gap-2">
              <Badge variant={plan.status === "active" ? "default" : "secondary"} className="capitalize">
                {plan.status}
              </Badge>
              <PermissionGuard permission="membership_plans.delete">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={statusMutation.isPending}
                  onClick={() =>
                    statusMutation.mutate({
                      data: {
                        planId: plan.id,
                        status: plan.status === "active" ? "inactive" : "active",
                      },
                    })
                  }
                >
                  {plan.status === "active" ? "Deactivate" : "Activate"}
                </Button>
              </PermissionGuard>
              <Button asChild variant="outline" size="sm">
                <Link to="/membership-plans">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Plans
                </Link>
              </Button>
            </div>
          }
        />

        <PlanForm
          mode="edit"
          benefitTypes={benefitsQuery.data ?? []}
          branches={auth.accessibleBranches}
          initialValues={{
            planCode: plan.planCode,
            name: plan.name,
            description: plan.description ?? "",
            basePrice: plan.basePrice,
            minAllowedPrice: plan.minAllowedPrice,
            defaultDiscountAmount: plan.defaultDiscountAmount,
            currencyCode: plan.currencyCode,
            taxRatePercent: plan.taxRatePercent,
            durationValue: plan.durationValue,
            durationUnit: plan.durationUnit,
            startDatePolicy: plan.startDatePolicy,
            allowCustomDuration: plan.allowCustomDuration,
            branchAvailabilityMode: plan.branchAvailabilityMode,
            benefits: plan.benefits.map((b) => ({
              benefitTypeId: b.benefitTypeId,
              isEnabled: b.isEnabled,
              configValue: b.configValue,
            })),
            branches: plan.branches.map((br) => ({
              branchId: br.branchId,
              canSell: br.canSell,
              canAccess: br.canAccess,
            })),
          }}
          isPending={updateMutation.isPending}
          onSubmit={(values) =>
            updateMutation.mutate({
              data: { planId: plan.id, ...values, description: values.description || null },
            })
          }
        />
      </div>
    </ProtectedRoute>
  );
}
