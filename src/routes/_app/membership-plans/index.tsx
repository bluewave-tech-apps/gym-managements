import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Copy, Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { planSettingsQueryOptions, plansListQueryOptions } from "@/features/membership-plans/queries";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  duplicatePlanFn,
  type PlanSummaryRow,
  updatePlanApprovalSettingFn,
} from "@/server/functions/membership-plans";

export const Route = createFileRoute("/_app/membership-plans/")({
  head: () => ({ meta: [{ title: `Membership Plans · ${APP_NAME}` }] }),
  component: MembershipPlansPage,
});

function MembershipPlansPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [dupTarget, setDupTarget] = React.useState<PlanSummaryRow | null>(null);
  const [dupCode, setDupCode] = React.useState("");
  const [dupName, setDupName] = React.useState("");

  const query = useQuery(plansListQueryOptions({ page: 1, pageSize: 50 }));
  const settingsQuery = useQuery(planSettingsQueryOptions);

  const toggleApprovalMutation = useMutation({
    mutationFn: updatePlanApprovalSettingFn,
    onSuccess: async (res) => {
      toast.success(
        res.requireMembershipPlanApproval
          ? "Plan approval workflow enabled"
          : "Plan approval workflow disabled (pending requests unaffected)",
      );
      await queryClient.invalidateQueries({ queryKey: [...membershipKeys.plans.all(), "settings"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const duplicateMutation = useMutation({
    mutationFn: duplicatePlanFn,
    onSuccess: async (res) => {
      toast.success("Plan duplicated into new draft");
      setDupTarget(null);
      await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.all() });
      await navigate({ to: "/membership-plans/$planId", params: { planId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<PlanSummaryRow>[] = [
    {
      accessorKey: "planCode",
      header: "Code",
      cell: ({ row }) => (
        <Link
          to="/membership-plans/$planId"
          params={{ planId: row.original.id }}
          className="font-mono text-xs font-medium text-primary hover:underline"
        >
          {row.original.planCode}
        </Link>
      ),
    },
    {
      accessorKey: "name",
      header: "Plan Name",
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <Link
            to="/membership-plans/$planId"
            params={{ planId: row.original.id }}
            className="font-medium hover:underline"
          >
            {row.original.name}
          </Link>
          <div className="text-xs text-muted-foreground capitalize">
            {row.original.planType.replace(/_/g, " ")}
          </div>
        </div>
      ),
    },
    {
      id: "versions",
      header: "Versions",
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {row.original.publishedVersionNumber != null ? (
            <Badge variant="default">Pub v{row.original.publishedVersionNumber}</Badge>
          ) : (
            <Badge variant="outline">Unpublished</Badge>
          )}
          {row.original.hasPendingApproval && (
            <Badge variant="secondary">Pending Approval</Badge>
          )}
          {row.original.latestVersionNumber !== row.original.publishedVersionNumber &&
            row.original.latestVersionNumber != null && (
              <Badge variant="outline">
                v{row.original.latestVersionNumber} {row.original.latestVersionStatus}
              </Badge>
            )}
        </div>
      ),
    },
    { accessorKey: "durationLabel", header: "Duration" },
    { accessorKey: "priceLabel", header: "Price" },
    { accessorKey: "entitlementsCount", header: "Entitlements" },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <PermissionGuard permission="membership_plans.duplicate">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDupTarget(row.original);
              setDupCode(`${row.original.planCode}-COPY`);
              setDupName(`${row.original.name} (Copy)`);
            }}
          >
            <Copy className="size-4" aria-hidden="true" />
          </Button>
        </PermissionGuard>
      ),
    },
  ];

  return (
    <ProtectedRoute permission="membership_plans.view" screenCode="SCR-PLN-01">
      <div className="space-y-6">
        <PageHeader
          title="Membership Plans"
          description="Versioned plan builder with immutable snapshots, dynamic entitlements, policies, and approval workflow."
          actions={
            <div className="flex flex-wrap items-center gap-3">
              <PermissionGuard permission="settings.update">
                <div className="flex items-center gap-2 rounded-md border px-3 py-1.5">
                  <Label htmlFor="requirePlanApproval" className="text-xs whitespace-nowrap">
                    Require Approval
                  </Label>
                  <Switch
                    id="requirePlanApproval"
                    disabled={toggleApprovalMutation.isPending || settingsQuery.isPending}
                    checked={settingsQuery.data?.requireMembershipPlanApproval ?? false}
                    onCheckedChange={(checked) =>
                      toggleApprovalMutation.mutate({
                        data: { requireMembershipPlanApproval: checked },
                      })
                    }
                  />
                </div>
              </PermissionGuard>
              <PermissionGuard permission="membership_plans.create">
                <Button asChild size="sm">
                  <Link to="/membership-plans/new">
                    <Plus className="size-4" aria-hidden="true" />
                    New Plan
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        {query.isError ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <DataTable
            columns={columns}
            data={query.data?.items ?? []}
            isLoading={query.isPending}
            searchPlaceholder="Search plans by name or code..."
          />
        )}

        <Dialog open={Boolean(dupTarget)} onOpenChange={(o) => !o && setDupTarget(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Duplicate Membership Plan</DialogTitle>
              <DialogDescription>
                Clone {dupTarget?.name} into a new draft plan (v1).
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1">
                <Label>New Plan Code</Label>
                <Input
                  value={dupCode}
                  onChange={(e) => setDupCode(e.target.value.toUpperCase())}
                />
              </div>
              <div className="space-y-1">
                <Label>New Plan Name</Label>
                <Input value={dupName} onChange={(e) => setDupName(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDupTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={duplicateMutation.isPending || !dupCode || !dupName}
                onClick={() =>
                  dupTarget &&
                  duplicateMutation.mutate({
                    data: {
                      sourcePlanId: dupTarget.id,
                      newPlanCode: dupCode,
                      newName: dupName,
                    },
                  })
                }
              >
                Duplicate Plan
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
