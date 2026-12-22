import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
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
import { getErrorMessage } from "@/lib/errors";
import {
  decideApprovalRequestFn,
  listApprovalRequestsFn,
  type ApprovalRequestRow,
} from "@/server/functions/approvals";

export const Route = createFileRoute("/_app/approvals/")({
  head: () => ({ meta: [{ title: `Approval Inbox · ${APP_NAME}` }] }),
  component: ApprovalsInboxPage,
});

function ApprovalsInboxPage() {
  const queryClient = useQueryClient();
  const [active, setActive] = React.useState<{
    row: ApprovalRequestRow;
    decision: "approve" | "reject";
  } | null>(null);
  const [comments, setComments] = React.useState("");

  const query = useQuery({
    queryKey: ["approvals", "list"],
    queryFn: () => listApprovalRequestsFn({ data: { page: 1, pageSize: 50 } }),
  });

  const decideMutation = useMutation({
    mutationFn: decideApprovalRequestFn,
    onSuccess: async (res) => {
      toast.success(`Request ${res.status} (execution: ${res.executionStatus})`);
      setActive(null);
      setComments("");
      await queryClient.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<ApprovalRequestRow>[] = [
    { accessorKey: "requestType", header: "Action", cell: ({ row }) => <span className="font-mono text-xs">{row.original.requestType}</span> },
    { accessorKey: "entityType", header: "Entity" },
    { accessorKey: "requestedByName", header: "Requested By" },
    { accessorKey: "branchName", header: "Branch", cell: ({ row }) => row.original.branchName ?? "Org-wide" },
    { id: "level", header: "Level", cell: ({ row }) => `${row.original.currentLevel} / ${row.original.requiredLevels}` },
    {
      accessorKey: "status",
      header: "Approval",
      cell: ({ row }) => <Badge variant={row.original.status === "approved" ? "default" : row.original.status === "rejected" ? "destructive" : "secondary"} className="capitalize">{row.original.status.replace("_", " ")}</Badge>,
    },
    {
      accessorKey: "executionStatus",
      header: "Execution",
      cell: ({ row }) => <Badge variant={row.original.executionStatus === "executed" ? "default" : row.original.executionStatus === "execution_failed" ? "destructive" : "outline"} className="capitalize">{row.original.executionStatus.replace("_", " ")}</Badge>,
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) =>
        row.original.status === "pending" || row.original.status === "in_review" ? (
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => setActive({ row: row.original, decision: "approve" })}>
              Approve
            </Button>
            <Button size="sm" variant="outline" onClick={() => setActive({ row: row.original, decision: "reject" })}>
              Reject
            </Button>
          </div>
        ) : null,
    },
  ];

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Approval Inbox" description="Maker-checker requests with decoupled approval and execution status." />
      <DataTable columns={columns} data={query.data ?? []} isLoading={query.isPending} emptyMessage="No approval requests found." />

      <Dialog open={Boolean(active)} onOpenChange={(o) => !o && setActive(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="capitalize">{active?.decision} request</DialogTitle>
            <DialogDescription>
              {active?.row.requestType} — {active?.row.reason}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!active) return;
              decideMutation.mutate({
                data: {
                  requestId: active.row.id,
                  decision: active.decision,
                  comments: comments || undefined,
                },
              });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="apr-comment">
                Comments {active?.decision === "reject" ? "(required)" : "(optional)"}
              </Label>
              <Input
                id="apr-comment"
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                required={active?.decision === "reject"}
                minLength={active?.decision === "reject" ? 3 : undefined}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setActive(null)}>Cancel</Button>
              <Button
                type="submit"
                variant={active?.decision === "reject" ? "destructive" : "default"}
                disabled={decideMutation.isPending}
              >
                {decideMutation.isPending ? "Submitting…" : active?.decision === "reject" ? "Confirm reject" : "Confirm approve"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
