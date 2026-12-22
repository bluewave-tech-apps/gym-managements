import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PlanForm } from "@/features/membership-plans/components/plan-form";
import { benefitTypesQueryOptions } from "@/features/membership-plans/queries";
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
  const benefitsQuery = useQuery(benefitTypesQueryOptions);

  const createMutation = useMutation({
    mutationFn: createPlanFn,
    onSuccess: async (res) => {
      toast.success("Membership plan created");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.all() });
      await navigate({ to: "/membership-plans/$planId", params: { planId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  return (
    <ProtectedRoute permission="membership_plans.create" screenCode="SCR-PLN-02">
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title="Create Membership Plan"
          description="Define pricing, duration, branch availability, and dynamic benefits."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/membership-plans">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back to Plans
              </Link>
            </Button>
          }
        />

        {benefitsQuery.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <PlanForm
            mode="create"
            benefitTypes={benefitsQuery.data ?? []}
            branches={auth.accessibleBranches}
            isPending={createMutation.isPending}
            onSubmit={(values) =>
              createMutation.mutate({
                data: { ...values, description: values.description || null },
              })
            }
            onCancel={() => void navigate({ to: "/membership-plans" })}
          />
        )}
      </div>
    </ProtectedRoute>
  );
}
