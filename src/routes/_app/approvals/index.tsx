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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
  useDocumentTitle("approvals.inbox.title");
  const { locale, t } = useI18n();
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
      toast.success(
        t("approvals.inbox.decidedToast", {
          status: formatStatusLabel(res.status, locale, "approvals.status"),
          executionStatus: formatStatusLabel(
            res.executionStatus,
            locale,
            "approvals.execution",
          ),
        }),
      );
      setActive(null);
      setComments("");
      await queryClient.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns = React.useMemo<ColumnDef<ApprovalRequestRow>[]>(
    () => [
      {
        accessorKey: "requestType",
        header: t("approvals.inbox.colAction"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.requestType}
          </span>
        ),
      },
      { accessorKey: "entityType", header: t("approvals.inbox.colEntity") },
      {
        accessorKey: "requestedByName",
        header: t("approvals.inbox.colRequestedBy"),
      },
      {
        accessorKey: "branchName",
        header: t("approvals.inbox.colBranch"),
        cell: ({ row }) =>
          row.original.branchName ?? t("approvals.inbox.orgWide"),
      },
      {
        id: "level",
        header: t("approvals.inbox.colLevel"),
        cell: ({ row }) => (
          <span dir="ltr">
            {formatLocaleNumber(row.original.currentLevel, locale)} /{" "}
            {formatLocaleNumber(row.original.requiredLevels, locale)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: t("approvals.inbox.colApproval"),
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === "approved"
                ? "default"
                : row.original.status === "rejected"
                  ? "destructive"
                  : "secondary"
            }
          >
            {formatStatusLabel(row.original.status, locale, "approvals.status")}
          </Badge>
        ),
      },
      {
        accessorKey: "executionStatus",
        header: t("approvals.inbox.colExecution"),
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.executionStatus === "executed"
                ? "default"
                : row.original.executionStatus === "execution_failed"
                  ? "destructive"
                  : "outline"
            }
          >
            {formatStatusLabel(
              row.original.executionStatus,
              locale,
              "approvals.execution",
            )}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: t("approvals.inbox.colActions"),
        cell: ({ row }) =>
          row.original.status === "pending" ||
          row.original.status === "in_review" ? (
            <div className="flex gap-1.5">
              <Button
                size="sm"
                onClick={() =>
                  setActive({ row: row.original, decision: "approve" })
                }
              >
                {t("approvals.inbox.approve")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setActive({ row: row.original, decision: "reject" })
                }
              >
                {t("approvals.inbox.reject")}
              </Button>
            </div>
          ) : null,
      },
    ],
    [locale, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("approvals.inbox.title")}
        description={t("approvals.inbox.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("approvals.inbox.empty")}
      />

      <Dialog open={Boolean(active)} onOpenChange={(o) => !o && setActive(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {active?.decision === "reject"
                ? t("approvals.inbox.rejectTitle")
                : t("approvals.inbox.approveTitle")}
            </DialogTitle>
            <DialogDescription>
              <span className="font-mono" dir="ltr">
                {active?.row.requestType}
              </span>{" "}
              — {active?.row.reason}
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
                {active?.decision === "reject"
                  ? t("approvals.inbox.commentsRequired")
                  : t("approvals.inbox.commentsOptional")}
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
              <Button
                type="button"
                variant="outline"
                onClick={() => setActive(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                variant={
                  active?.decision === "reject" ? "destructive" : "default"
                }
                disabled={decideMutation.isPending}
              >
                {decideMutation.isPending
                  ? t("approvals.inbox.submitting")
                  : active?.decision === "reject"
                    ? t("approvals.inbox.confirmReject")
                    : t("approvals.inbox.confirmApprove")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
