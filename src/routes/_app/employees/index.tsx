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
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { listEmployeesFn, type EmployeeRow } from "@/server/functions/employees";

export const Route = createFileRoute("/_app/employees/")({
  head: () => ({ meta: [{ title: `Employees · ${APP_NAME}` }] }),
  component: EmployeesPage,
});

function EmployeesPage() {
  useDocumentTitle("employees.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["employees", "list"],
    queryFn: () => listEmployeesFn({ data: { page: 1, pageSize: 50 } }),
  });

  const columns = React.useMemo<ColumnDef<EmployeeRow>[]>(
    () => [
      {
        accessorKey: "employeeNumber",
        header: t("employees.colNumber"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.employeeNumber}
          </span>
        ),
      },
      { accessorKey: "fullName", header: t("employees.colName") },
      { accessorKey: "jobTitle", header: t("employees.colJobTitle") },
      {
        accessorKey: "primaryBranchName",
        header: t("employees.colPrimaryBranch"),
        cell: ({ row }) => row.original.primaryBranchName ?? "—",
      },
      {
        accessorKey: "branchCount",
        header: t("employees.colBranches"),
        cell: ({ row }) => formatLocaleNumber(row.original.branchCount, locale),
      },
      {
        accessorKey: "status",
        header: t("employees.colStatus"),
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === "active" ? "default" : "secondary"}
          >
            {formatStatusLabel(row.original.status, locale, "employees.status")}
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
        title={t("employees.title")}
        description={t("employees.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("employees.empty")}
      />
    </div>
  );
}
