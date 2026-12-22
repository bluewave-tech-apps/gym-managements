import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Plus } from "lucide-react";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { plansListQueryOptions } from "@/features/membership-plans/queries";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { createBenefitTypeFn, type PlanSummaryRow } from "@/server/functions/membership-plans";

export const Route = createFileRoute("/_app/membership-plans/")({
  head: () => ({ meta: [{ title: `Membership Plans · ${APP_NAME}` }] }),
  component: MembershipPlansPage,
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
      <Link
        to="/membership-plans/$planId"
        params={{ planId: row.original.id }}
        className="font-medium hover:underline"
      >
        {row.original.name}
      </Link>
    ),
  },
  {
    id: "duration",
    header: "Duration",
    cell: ({ row }) => `${row.original.durationValue} ${row.original.durationUnit}`,
  },
  {
    id: "price",
    header: "Price",
    cell: ({ row }) => `${row.original.basePrice} ${row.original.currencyCode}`,
  },
  {
    accessorKey: "branchAvailabilityMode",
    header: "Branches",
    cell: ({ row }) =>
      row.original.branchAvailabilityMode === "selected_branches"
        ? `${row.original.branchesCount} selected`
        : row.original.branchAvailabilityMode.replace(/_/g, " "),
  },
  {
    accessorKey: "benefitsCount",
    header: "Benefits",
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">
        {row.original.status}
      </Badge>
    ),
  },
];

function MembershipPlansPage() {
  const queryClient = useQueryClient();
  const [benefitDialogOpen, setBenefitDialogOpen] = React.useState(false);
  const [btCode, setBtCode] = React.useState("");
  const [btName, setBtName] = React.useState("");
  const [btType, setBtType] = React.useState<"boolean" | "integer" | "decimal" | "text">("boolean");
  const [btUnit, setBtUnit] = React.useState("");

  const query = useQuery(plansListQueryOptions({ page: 1, pageSize: 50 }));

  const createBenefitMutation = useMutation({
    mutationFn: createBenefitTypeFn,
    onSuccess: async () => {
      toast.success("Custom benefit type added");
      setBenefitDialogOpen(false);
      setBtCode("");
      setBtName("");
      setBtUnit("");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.plans.benefitTypes() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="membership_plans.view" screenCode="SCR-PLN-01">
      <div className="space-y-6">
        <PageHeader
          title="Membership Plans"
          description="Configure plans, pricing guardrails, durations, branch availability, and extensible benefit types."
          actions={
            <PermissionGuard permission="membership_plans.create">
              <div className="flex items-center gap-2">
                <Dialog open={benefitDialogOpen} onOpenChange={setBenefitDialogOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline" size="sm">
                      New Benefit Type
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Add Custom Benefit Type</DialogTitle>
                      <DialogDescription>
                        Available immediately inside all membership plan forms.
                      </DialogDescription>
                    </DialogHeader>
                    <form
                      className="space-y-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        createBenefitMutation.mutate({
                          data: {
                            code: btCode.trim().toLowerCase(),
                            name: btName.trim(),
                            valueType: btType,
                            unitLabel: btUnit.trim() || null,
                          },
                        });
                      }}
                    >
                      <div className="space-y-1.5">
                        <Label htmlFor="bt-code">Code</Label>
                        <Input
                          id="bt-code"
                          placeholder="sauna_access"
                          value={btCode}
                          onChange={(e) => setBtCode(e.target.value.toLowerCase())}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="bt-name">Name</Label>
                        <Input
                          id="bt-name"
                          placeholder="Sauna Access"
                          value={btName}
                          onChange={(e) => setBtName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Value Type</Label>
                        <Select value={btType} onValueChange={(v) => setBtType(v as typeof btType)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="boolean">Yes / No (Boolean)</SelectItem>
                            <SelectItem value="integer">Whole Number (Integer)</SelectItem>
                            <SelectItem value="decimal">Decimal</SelectItem>
                            <SelectItem value="text">Text</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="bt-unit">Unit Label (optional)</Label>
                        <Input
                          id="bt-unit"
                          placeholder="sessions, passes, days"
                          value={btUnit}
                          onChange={(e) => setBtUnit(e.target.value)}
                        />
                      </div>
                      <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setBenefitDialogOpen(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" disabled={createBenefitMutation.isPending}>
                          {createBenefitMutation.isPending ? "Creating…" : "Create"}
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
                <Button asChild size="sm">
                  <Link to="/membership-plans/new">
                    <Plus className="size-4" aria-hidden="true" />
                    New Plan
                  </Link>
                </Button>
              </div>
            </PermissionGuard>
          }
        />

        <DataTable
          columns={columns}
          data={query.data?.items ?? []}
          isLoading={query.isPending}
          emptyMessage="No membership plans configured yet."
        />
      </div>
    </ProtectedRoute>
  );
}
