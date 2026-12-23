import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Archive, ArrowLeft, Check, Lock, PlusCircle, Rocket, Send, X } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PlanAuditPanel } from "@/features/membership-plans/components/plan-audit-panel";
import {
  PlanBuilderForm,
  type PlanBuilderFormValues,
} from "@/features/membership-plans/components/plan-builder-form";
import { PlanVersionsPanel } from "@/features/membership-plans/components/plan-versions-panel";
import {
  benefitTypesQueryOptions,
  currenciesQueryOptions,
  customerTypesQueryOptions,
  planDetailsQueryOptions,
} from "@/features/membership-plans/queries";
import { useAuthorization } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  archivePlanFn,
  createPlanVersionFn,
  decidePlanApprovalFn,
  publishPlanVersionFn,
  submitPlanVersionForApprovalFn,
  unpublishPlanVersionFn,
  updatePlanDraftFn,
} from "@/server/functions/membership-plans";

export const Route = createFileRoute("/_app/membership-plans/$planId")({
  head: () => ({ meta: [{ title: `Plan Builder · ${APP_NAME}` }] }),
  component: PlanDetailPage,
});

function PlanDetailPage() {
  const { planId } = Route.useParams();
  const auth = useAuthorization();
  const queryClient = useQueryClient();
  const [selectedVersionId, setSelectedVersionId] = React.useState<string | undefined>(undefined);

  const planQuery = useQuery(planDetailsQueryOptions(planId, selectedVersionId));
  const currenciesQuery = useQuery(currenciesQueryOptions);
  const customerTypesQuery = useQuery(customerTypesQueryOptions);
  const benefitsQuery = useQuery(benefitTypesQueryOptions);

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.all() });
  };

  const updateMutation = useMutation({
    mutationFn: updatePlanDraftFn,
    onSuccess: async () => {
      toast.success("Draft version updated");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const newVersionMutation = useMutation({
    mutationFn: createPlanVersionFn,
    onSuccess: async (res) => {
      toast.success("New draft version created");
      setSelectedVersionId(res.versionId);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const submitApprovalMutation = useMutation({
    mutationFn: submitPlanVersionForApprovalFn,
    onSuccess: async () => {
      toast.success("Submitted for approval");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const decideMutation = useMutation({
    mutationFn: decidePlanApprovalFn,
    onSuccess: async (res) => {
      toast.success(`Version ${res.status}`);
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const publishMutation = useMutation({
    mutationFn: publishPlanVersionFn,
    onSuccess: async () => {
      toast.success("Plan version published!");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const unpublishMutation = useMutation({
    mutationFn: unpublishPlanVersionFn,
    onSuccess: async () => {
      toast.success("Plan unpublished (historical versions preserved)");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const archiveMutation = useMutation({
    mutationFn: archivePlanFn,
    onSuccess: async () => {
      toast.success("Plan archived (historical versions preserved)");
      await invalidate();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (
    planQuery.isPending ||
    currenciesQuery.isPending ||
    customerTypesQuery.isPending ||
    benefitsQuery.isPending
  ) {
    return <Skeleton className="h-96 w-full" />;
  }
  if (planQuery.isError) {
    return <ErrorState error={planQuery.error} onRetry={() => void planQuery.refetch()} />;
  }

  const plan = planQuery.data;
  const ver = plan.selectedVersion;
  const pendingReq = ver.approvalRequests.find((r) => r.status === "pending");

  const initialValues: PlanBuilderFormValues = {
    planCode: plan.planCode,
    planType: plan.planType,
    name: ver.nameSnapshot,
    description: ver.descriptionSnapshot,
    durationValue: ver.durationValue,
    durationUnit: ver.durationUnit,
    startDatePolicy: ver.startDatePolicy,
    allowCustomDuration: ver.allowCustomDuration,
    branchAvailabilityMode: ver.branchAvailabilityMode,
    customerEligibilityMode: ver.customerEligibilityMode,
    changeSummary: ver.changeSummary,
    prices: ver.prices.map((p) => ({
      currencyId: p.currencyId,
      amount: p.amount,
      originalAmount: p.originalAmount,
      minAllowedPrice: p.minAllowedPrice,
      defaultDiscountAmount: p.defaultDiscountAmount,
      taxRatePercent: p.taxRatePercent,
      taxInclusive: p.taxInclusive,
      isActive: p.isActive,
    })),
    entitlements: ver.entitlements.map((e) => ({
      benefitTypeId: e.benefitTypeId,
      isEnabled: e.isEnabled,
      isOptional: e.isOptional,
      isUnlimited: e.isUnlimited,
      quantity: e.quantity,
      limitType: e.limitType,
      resetPolicy: e.resetPolicy,
      resetAnchor: e.resetAnchor,
      carryForwardPolicy: e.carryForwardPolicy,
      carryForwardLimit: e.carryForwardLimit,
      freezeBehavior: e.freezeBehavior,
    })),
    freezePolicy: ver.freezePolicy,
    guestPassPolicy: {
      isEnabled: ver.guestPassPolicy.isEnabled,
      isUnlimited: ver.guestPassPolicy.isUnlimited,
      quantity: ver.guestPassPolicy.quantity,
      resetPolicy: ver.guestPassPolicy.resetPolicy,
      maxPerGuestPerMonth: ver.guestPassPolicy.maxPerGuestPerMonth,
      sameBranchOnly: ver.guestPassPolicy.sameBranchOnly,
      requiresApproval: ver.guestPassPolicy.requiresApproval,
    },
    classPolicy: {
      ...ver.classPolicy,
      notes: ver.classPolicy.notes ?? "",
    },
    branches: ver.branches.map((b) => ({
      branchId: b.branchId,
      accessRule: b.accessRule,
      canSell: b.canSell,
      canAccess: b.canAccess,
    })),
    customerTypeIds: ver.customerTypeIds,
    restrictions: {
      minAge: ver.restrictions.minAge,
      maxAge: ver.restrictions.maxAge,
      genderRestriction: ver.restrictions.genderRestriction,
      maxActiveSubscriptionsPerMember: ver.restrictions.maxActiveSubscriptionsPerMember,
      maxTotalSales: ver.restrictions.maxTotalSales,
      newMembersOnly: ver.restrictions.newMembersOnly,
      allowRenewal: ver.restrictions.allowRenewal,
      allowUpgrade: ver.restrictions.allowUpgrade,
      allowDowngrade: ver.restrictions.allowDowngrade,
    },
    salesChannels: ver.salesChannels.map((c) => ({
      channelCode: c.channelCode,
      isEnabled: c.isEnabled,
    })),
  };

  return (
    <ProtectedRoute permission="membership_plans.view" screenCode="SCR-PLN-03">
      <div className="space-y-6 max-w-5xl">
        <PageHeader
          title={`${ver.nameSnapshot} (v${ver.versionNumber})`}
          description={`${plan.planCode} · ${ver.durationValue} ${ver.durationUnit} · ${
            plan.requireMembershipPlanApproval ? "Approval required before publish" : "Direct publish enabled"
          }`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={ver.status === "published" ? "default" : "secondary"} className="capitalize">
                v{ver.versionNumber}: {ver.status.replace(/_/g, " ")}
              </Badge>
              {!ver.isEditable && (
                <PermissionGuard permission="membership_plans.create_version">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={newVersionMutation.isPending}
                    onClick={() =>
                      newVersionMutation.mutate({
                        data: { planId: plan.id, sourceVersionId: ver.id },
                      })
                    }
                  >
                    <PlusCircle className="size-4" aria-hidden="true" />
                    New Draft
                  </Button>
                </PermissionGuard>
              )}
              {(ver.status === "draft" || ver.status === "rejected") && (
                <PermissionGuard permission="membership_plans.submit_for_approval">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={submitApprovalMutation.isPending}
                    onClick={() =>
                      submitApprovalMutation.mutate({ data: { versionId: ver.id } })
                    }
                  >
                    <Send className="size-4" aria-hidden="true" />
                    Submit Approval
                  </Button>
                </PermissionGuard>
              )}
              {pendingReq && (
                <>
                  <PermissionGuard permission="membership_plans.approve">
                    <Button
                      size="sm"
                      disabled={decideMutation.isPending}
                      onClick={() =>
                        decideMutation.mutate({
                          data: { requestId: pendingReq.id, decision: "approved" },
                        })
                      }
                    >
                      <Check className="size-4" aria-hidden="true" />
                      Approve
                    </Button>
                  </PermissionGuard>
                  <PermissionGuard permission="membership_plans.reject">
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={decideMutation.isPending}
                      onClick={() =>
                        decideMutation.mutate({
                          data: { requestId: pendingReq.id, decision: "rejected" },
                        })
                      }
                    >
                      <X className="size-4" aria-hidden="true" />
                      Reject
                    </Button>
                  </PermissionGuard>
                </>
              )}
              {(ver.status === "approved" ||
                (ver.status === "draft" && !plan.requireMembershipPlanApproval)) && (
                <PermissionGuard permission="membership_plans.publish">
                  <Button
                    size="sm"
                    disabled={publishMutation.isPending}
                    onClick={() => publishMutation.mutate({ data: { versionId: ver.id } })}
                  >
                    <Rocket className="size-4" aria-hidden="true" />
                    Publish
                  </Button>
                </PermissionGuard>
              )}
              {plan.status === "active" && plan.currentPublishedVersionId && (
                <PermissionGuard permission="membership_plans.unpublish">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={unpublishMutation.isPending}
                    onClick={() => unpublishMutation.mutate({ data: { planId: plan.id } })}
                  >
                    Unpublish
                  </Button>
                </PermissionGuard>
              )}
              {plan.status !== "archived" && (
                <PermissionGuard permission="membership_plans.archive">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={archiveMutation.isPending}
                    onClick={() => archiveMutation.mutate({ data: { planId: plan.id } })}
                  >
                    <Archive className="size-4" aria-hidden="true" />
                    Archive
                  </Button>
                </PermissionGuard>
              )}
              <Button asChild variant="outline" size="sm">
                <Link to="/membership-plans">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Plans
                </Link>
              </Button>
            </div>
          }
        />

        {!ver.isEditable && (
          <div className="flex items-center gap-2 rounded-md border bg-muted/50 px-4 py-3 text-sm">
            <Lock className="size-4 text-muted-foreground shrink-0" />
            <span>
              Version <strong>v{ver.versionNumber}</strong> is <strong>{ver.status.replace(/_/g, " ")}</strong> and locked from direct edits. Click <strong>New Draft</strong> to make changes without affecting existing subscriptions.
            </span>
          </div>
        )}

        <Tabs defaultValue="builder" className="space-y-4">
          <TabsList>
            <TabsTrigger value="builder">Plan Builder</TabsTrigger>
            <TabsTrigger value="versions">Versions ({plan.versions.length})</TabsTrigger>
            <TabsTrigger value="audit">Audit &amp; History</TabsTrigger>
          </TabsList>

          <TabsContent value="builder">
            <PlanBuilderForm
              mode="edit"
              readOnly={!ver.isEditable}
              initialValues={initialValues}
              currencies={currenciesQuery.data ?? []}
              customerTypes={customerTypesQuery.data ?? []}
              benefitTypes={benefitsQuery.data ?? []}
              branches={auth.accessibleBranches}
              isPending={updateMutation.isPending}
              onSubmit={(values) =>
                updateMutation.mutate({
                  data: {
                    planId: plan.id,
                    versionId: ver.id,
                    planType: values.planType,
                    name: values.name,
                    description: values.description || null,
                    durationValue: values.durationValue,
                    durationUnit: values.durationUnit,
                    startDatePolicy: values.startDatePolicy,
                    allowCustomDuration: values.allowCustomDuration,
                    branchAvailabilityMode: values.branchAvailabilityMode,
                    customerEligibilityMode: values.customerEligibilityMode,
                    classConsumptionMode: values.classPolicy.consumptionMode,
                    changeSummary: values.changeSummary || null,
                    prices: values.prices,
                    entitlements: values.entitlements,
                    freezePolicy: values.freezePolicy,
                    guestPassPolicy: values.guestPassPolicy,
                    classPolicy: {
                      ...values.classPolicy,
                      notes: values.classPolicy.notes || null,
                    },
                    branches: values.branches,
                    customerTypeIds: values.customerTypeIds,
                    restrictions: values.restrictions,
                    salesChannels: values.salesChannels,
                  },
                })
              }
            />
          </TabsContent>

          <TabsContent value="versions">
            <PlanVersionsPanel
              planId={plan.id}
              versions={plan.versions}
              selectedVersionId={ver.id}
              onSelectVersion={(id) => setSelectedVersionId(id)}
              onCreateDraftVersion={(sourceVersionId) =>
                newVersionMutation.mutate({
                  data: { planId: plan.id, sourceVersionId },
                })
              }
              isCreating={newVersionMutation.isPending}
            />
          </TabsContent>

          <TabsContent value="audit">
            <PermissionGuard
              permission="membership_plans.view_audit"
              fallback={
                <p className="text-sm text-muted-foreground">
                  You do not have permission (`membership_plans.view_audit`) to view audit logs.
                </p>
              }
            >
              <PlanAuditPanel planId={plan.id} />
            </PermissionGuard>
          </TabsContent>
        </Tabs>
      </div>
    </ProtectedRoute>
  );
}
