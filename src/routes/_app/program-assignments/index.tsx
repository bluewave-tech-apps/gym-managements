import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDate, formatStatusLabel } from "@/lib/i18n-utils";
import { assignmentKeys } from "@/lib/query-keys";
import { listProgramAssignmentsFn } from "@/server/functions/training-assignments";

export const Route = createFileRoute("/_app/program-assignments/")({
  head: () => ({ meta: [{ title: `Program Assignments · ${APP_NAME}` }] }),
  component: ProgramAssignmentsListPage,
});

function ProgramAssignmentsListPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("assignments.pageTitle");

  const [status, setStatus] = useState<
    "all" | "scheduled" | "active" | "paused" | "completed" | "cancelled"
  >("all");

  const q = useQuery({
    queryKey: assignmentKeys.list({ status }),
    queryFn: () => listProgramAssignmentsFn({ data: { status } }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.assignments.view" screenCode="SCR-ASN-01">
      <div className="space-y-6">
        <PageHeader
          title={t("assignments.title")}
          description={t("assignments.subtitle")}
          actions={
            <PermissionGuard permission="training_programs.assignments.create">
              <Button asChild size="sm">
                <Link to="/program-assignments/new">
                  <Plus className="size-4" /> {t("assignments.action.assign")}
                </Link>
              </Button>
            </PermissionGuard>
          }
        />

        <div className="flex justify-end">
          <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
            <SelectTrigger className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("assignments.status.all")}</SelectItem>
              <SelectItem value="active">{t("assignments.status.active")}</SelectItem>
              <SelectItem value="scheduled">{t("assignments.status.scheduled")}</SelectItem>
              <SelectItem value="paused">{t("assignments.status.paused")}</SelectItem>
              <SelectItem value="completed">{t("assignments.status.completed")}</SelectItem>
              <SelectItem value="cancelled">{t("assignments.status.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("assignments.empty")}
          columns={[
            {
              accessorKey: "assignmentNumber",
              header: t("assignments.table.assignmentNumber"),
              cell: ({ row }) => (
                <Link
                  to="/program-assignments/$assignmentId"
                  params={{ assignmentId: row.original.id }}
                  dir="ltr"
                  className="font-medium hover:underline"
                >
                  {row.original.assignmentNumber}
                </Link>
              ),
            },
            { accessorKey: "memberName", header: t("assignments.table.member") },
            {
              accessorKey: "programName",
              header: t("assignments.table.program"),
              cell: ({ row }) => (
                <div>
                  <div>{row.original.programName}</div>
                  <div className="text-muted-foreground text-xs">
                    {t("assignments.sourceVersion", { version: row.original.sourceVersionNumber })}
                    {row.original.isCustomized ? ` · ${t("assignments.customized")}` : ""}
                  </div>
                </div>
              ),
            },
            { accessorKey: "branchName", header: t("assignments.table.branch") },
            { accessorKey: "primaryTrainerName", header: t("assignments.table.primaryTrainer") },
            {
              id: "dates",
              header: t("assignments.table.dates"),
              cell: ({ row }) => (
                <span className="text-xs" dir="ltr">
                  {formatLocaleDate(row.original.startDate, locale)} →{" "}
                  {formatLocaleDate(row.original.plannedEndDate, locale)}
                </span>
              ),
            },
            {
              accessorKey: "status",
              header: t("assignments.table.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "default" : "outline"}>
                  {formatStatusLabel(row.original.status, locale, "assignments.status")}
                </Badge>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
