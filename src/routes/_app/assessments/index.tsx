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
import { assessmentKeys } from "@/lib/query-keys";
import { listAssessmentsFn } from "@/server/functions/training-assessments";

export const Route = createFileRoute("/_app/assessments/")({
  head: () => ({ meta: [{ title: `Member Assessments · ${APP_NAME}` }] }),
  component: AssessmentsListPage,
});

function AssessmentsListPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("assessments.pageTitle");

  const [status, setStatus] = useState<"all" | "draft" | "submitted" | "approved" | "rejected">(
    "all",
  );
  const q = useQuery({
    queryKey: assessmentKeys.list({ status }),
    queryFn: () => listAssessmentsFn({ data: { status } }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="training_programs.assessments.view" screenCode="SCR-ASM-01">
      <div className="space-y-6">
        <PageHeader
          title={t("assessments.title")}
          description={t("assessments.subtitle")}
          actions={
            <PermissionGuard permission="training_programs.assessments.create">
              <Button asChild size="sm">
                <Link to="/assessments/new">
                  <Plus className="size-4" /> {t("assessments.action.new")}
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
              <SelectItem value="all">{t("assessments.status.all")}</SelectItem>
              <SelectItem value="draft">{t("assessments.status.draft")}</SelectItem>
              <SelectItem value="submitted">{t("assessments.status.submitted")}</SelectItem>
              <SelectItem value="approved">{t("assessments.status.approved")}</SelectItem>
              <SelectItem value="rejected">{t("assessments.status.rejected")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("assessments.empty")}
          columns={[
            {
              accessorKey: "assessmentNumber",
              header: t("assessments.table.number"),
              cell: ({ row }) => (
                <Link
                  to="/assessments/$assessmentId"
                  params={{ assessmentId: row.original.id }}
                  dir="ltr"
                  className="font-medium hover:underline"
                >
                  {row.original.assessmentNumber}
                </Link>
              ),
            },
            { accessorKey: "memberName", header: t("assessments.table.member") },
            { accessorKey: "branchName", header: t("assessments.table.branch") },
            {
              accessorKey: "fitnessLevel",
              header: t("assessments.table.level"),
              cell: ({ row }) => (
                <span>
                  {formatStatusLabel(row.original.fitnessLevel, locale, "assessments.level")}
                </span>
              ),
            },
            {
              accessorKey: "primaryGoal",
              header: t("assessments.table.primaryGoal"),
              cell: ({ row }) => row.original.primaryGoal ?? "—",
            },
            {
              accessorKey: "assessmentDate",
              header: t("assessments.table.date"),
              cell: ({ row }) => (
                <span dir="ltr">{formatLocaleDate(row.original.assessmentDate, locale)}</span>
              ),
            },
            {
              accessorKey: "status",
              header: t("assessments.table.status"),
              cell: ({ row }) => (
                <div className="flex items-center gap-1.5">
                  <Badge variant={row.original.status === "approved" ? "default" : "outline"}>
                    {formatStatusLabel(row.original.status, locale, "assessments.status")}
                  </Badge>
                  {row.original.isExpired ? (
                    <Badge variant="destructive" className="text-[10px]">
                      {t("assessments.badge.expired")}
                    </Badge>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
