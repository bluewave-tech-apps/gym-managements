import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { sessionQueryOptions } from "@/features/auth/queries";
import {
  ReviewRequestDialog,
  type RegistrationRequestItem,
} from "@/features/employees/components/review-request-dialog";
import { employeeKeys, registrationRequestsQueryOptions } from "@/features/employees/queries";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/employees/requests")({
  head: () => ({ meta: [{ title: `Registration Requests · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="employees.requests.review">
      <RegistrationRequestsPage />
    </ProtectedRoute>
  ),
});

interface ReqRow extends RegistrationRequestItem {
  notes: string | null;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
}

function RegistrationRequestsPage() {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const sessionQuery = useQuery(sessionQueryOptions);
  const [statusTab, setStatusTab] = React.useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [reviewState, setReviewState] = React.useState<{
    request: RegistrationRequestItem;
    mode: "approve" | "reject";
  } | null>(null);

  const query = useQuery(
    registrationRequestsQueryOptions(statusTab === "all" ? undefined : statusTab),
  );

  const currentUserId = sessionQuery.data?.userId;

  const columns = React.useMemo<ColumnDef<ReqRow>[]>(
    () => [
      { accessorKey: "applicantName", header: t("emp.wizard.fullName") },
      {
        accessorKey: "applicantEmail",
        header: t("emp.wizard.email"),
        cell: ({ row }) => (
          <span className="text-xs" dir="ltr">
            {row.original.applicantEmail}
          </span>
        ),
      },
      { accessorKey: "requestedJobTitle", header: t("emp.wizard.jobTitle") },
      {
        accessorKey: "requestedBranchName",
        header: t("emp.wizard.primaryBranch"),
        cell: ({ row }) => row.original.requestedBranchName ?? "—",
      },
      {
        accessorKey: "status",
        header: t("emp.colStatus"),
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
            {row.original.status}
          </Badge>
        ),
      },
      {
        accessorKey: "createdAt",
        header: t("emp.colCreated"),
        cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale),
      },
      {
        id: "actions",
        header: t("emp.colActions"),
        cell: ({ row }) => {
          if (row.original.status !== "pending") return null;
          const isSelf = row.original.applicantUserId === currentUserId;
          if (isSelf) {
            return (
              <span className="text-xs text-muted-foreground">
                {locale === "ar" ? "يُمنع الاعتماد الذاتي" : "Self-review blocked"}
              </span>
            );
          }
          return (
            <div className="flex gap-1">
              <Button
                size="sm"
                onClick={() => setReviewState({ request: row.original, mode: "approve" })}
              >
                {t("emp.requests.approve")}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setReviewState({ request: row.original, mode: "reject" })}
              >
                {t("emp.requests.reject")}
              </Button>
            </div>
          );
        },
      },
    ],
    [currentUserId, locale, t],
  );

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("emp.requests.title")}
        description={t("emp.requests.subtitle")}
      />
      <Tabs value={statusTab} onValueChange={(v) => setStatusTab(v as typeof statusTab)}>
        <TabsList>
          <TabsTrigger value="pending">{t("emp.inv.pending")}</TabsTrigger>
          <TabsTrigger value="approved">{t("emp.approval.approved")}</TabsTrigger>
          <TabsTrigger value="rejected">{t("emp.approval.rejected")}</TabsTrigger>
          <TabsTrigger value="all">All</TabsTrigger>
        </TabsList>
      </Tabs>
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("emp.empty")}
      />
      <ReviewRequestDialog
        request={reviewState?.request ?? null}
        mode={reviewState?.mode ?? "approve"}
        onClose={() => setReviewState(null)}
        onSuccess={() => void queryClient.invalidateQueries({ queryKey: employeeKeys.all })}
      />
    </div>
  );
}
