import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  makeDefaultPlanValues,
  PlanBuilderForm,
} from "@/features/membership-plans/components/plan-builder-form";
import {
  benefitTypesQueryOptions,
  currenciesQueryOptions,
  customerTypesQueryOptions,
} from "@/features/membership-plans/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { createPlanFn } from "@/server/functions/membership-plans";

export const Route = createFileRoute("/_app/membership-plans/new")({
  head: () => ({ meta: [{ title: `Create Plan · ${APP_NAME}` }] }),
  component: NewPlanPage,
});

function NewPlanPage() {
  const auth = useAuthorization();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const currenciesQuery = useQuery(currenciesQueryOptions);
  const customerTypesQuery = useQuery(customerTypesQueryOptions);
  const benefitsQuery = useQuery(benefitTypesQueryOptions);

  const createMutation = useMutation({
    mutationFn: createPlanFn,
    onSuccess: async (res) => {
      toast.success("Membership plan draft (v1) created");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.all() });
      await navigate({ to: "/membership-plans/$planId", params: { planId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const isLoading =
    currenciesQuery.isPending || customerTypesQuery.isPending || benefitsQuery.isPending;

  return (
    <ProtectedRoute permission="membership_plans.create" screenCode="SCR-PLN-02">
      <div className="space-y-6 max-w-5xl">
        <PageHeader
          title="Create Membership Plan"
          description="Configure pricing, entitlements, freeze/guest/class policies, branch access, eligibility, and channels."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/membership-plans">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Plans
              </Link>
            </Button>
          }
        />

        {isLoading ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <PlanBuilderForm
            mode="create"
            initialValues={makeDefaultPlanValues(currenciesQuery.data ?? [])}
            currencies={currenciesQuery.data ?? []}
            customerTypes={customerTypesQuery.data ?? []}
            benefitTypes={benefitsQuery.data ?? []}
            branches={auth.accessibleBranches}
            isPending={createMutation.isPending}
            onSubmit={(values) =>
              createMutation.mutate({
                data: {
                  ...values,
                  description: values.description || null,
                  changeSummary: values.changeSummary || null,
                  classConsumptionMode: values.classPolicy.consumptionMode,
                  classPolicy: {
                    ...values.classPolicy,
                    notes: values.classPolicy.notes || null,
                  },
                },
              })
            }
            onCancel={() => void navigate({ to: "/membership-plans" })}
          />
        )}
      </div>
    </ProtectedRoute>
  );
}
