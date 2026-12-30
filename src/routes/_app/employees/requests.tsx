import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel } from "@/lib/i18n-utils";
import { listRegistrationRequestsFn } from "@/server/functions/employees";

export const Route = createFileRoute("/_app/employees/requests")({
  head: () => ({ meta: [{ title: `Registration Requests · ${APP_NAME}` }] }),
  component: RegistrationRequestsPage,
});

interface ReqRow {
  id: string;
  applicantName: string;
  applicantEmail: string;
  requestedJobTitle: string;
  requestedBranchName: string | null;
  status: string;
  createdAt: string;
}

function RegistrationRequestsPage() {
  useDocumentTitle("employees.requests.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["registration-requests", "list"],
    queryFn: () => listRegistrationRequestsFn({ data: {} }),
  });

  const columns = React.useMemo<ColumnDef<ReqRow>[]>(
    () => [
      { accessorKey: "applicantName", header: t("employees.requests.colApplicant") },
      {
        accessorKey: "applicantEmail",
        header: t("employees.requests.colEmail"),
        cell: ({ row }) => <span dir="ltr">{row.original.applicantEmail}</span>,
      },
      {
        accessorKey: "requestedJobTitle",
        header: t("employees.requests.colRequestedRole"),
      },
      {
        accessorKey: "requestedBranchName",
        header: t("employees.requests.colBranch"),
        cell: ({ row }) => row.original.requestedBranchName ?? "—",
      },
      {
        accessorKey: "status",
        header: t("employees.requests.colStatus"),
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === "pending" ? "secondary" : "outline"
            }
          >
            {formatStatusLabel(
              row.original.status,
              locale,
              "employees.requestStatus",
            )}
          </Badge>
        ),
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
        title={t("employees.requests.title")}
        description={t("employees.requests.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("employees.requests.empty")}
      />
    </div>
  );
}
