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
import { formatLocaleNumber } from "@/lib/i18n-utils";
import { listApprovalPoliciesFn } from "@/server/functions/approvals";

export const Route = createFileRoute("/_app/approvals/policies")({
  head: () => ({ meta: [{ title: `Approval Policies · ${APP_NAME}` }] }),
  component: ApprovalPoliciesPage,
});

interface PolicyRow {
  id: string;
  actionCode: string;
  requiredRoleName: string | null;
  requiredPermissionCode: string | null;
  approvalLevels: number;
  isActive: boolean;
}

function ApprovalPoliciesPage() {
  useDocumentTitle("approvals.policies.title");
  const { locale, t } = useI18n();
  const query = useQuery({
    queryKey: ["approvals", "policies"],
    queryFn: () => listApprovalPoliciesFn({ data: {} }),
  });

  const columns = React.useMemo<ColumnDef<PolicyRow>[]>(
    () => [
      {
        accessorKey: "actionCode",
        header: t("approvals.policies.colActionCode"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.actionCode}
          </span>
        ),
      },
      {
        accessorKey: "requiredRoleName",
        header: t("approvals.policies.colRequiredRole"),
        cell: ({ row }) => row.original.requiredRoleName ?? "—",
      },
      {
        accessorKey: "requiredPermissionCode",
        header: t("approvals.policies.colRequiredPermission"),
        cell: ({ row }) =>
          row.original.requiredPermissionCode ? (
            <span className="font-mono text-xs" dir="ltr">
              {row.original.requiredPermissionCode}
            </span>
          ) : (
            "—"
          ),
      },
      {
        accessorKey: "approvalLevels",
        header: t("approvals.policies.colLevels"),
        cell: ({ row }) =>
          formatLocaleNumber(row.original.approvalLevels, locale),
      },
      {
        accessorKey: "isActive",
        header: t("approvals.policies.colStatus"),
        cell: ({ row }) => (
          <Badge variant={row.original.isActive ? "default" : "secondary"}>
            {row.original.isActive
              ? t("common.active")
              : t("common.inactive")}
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
        title={t("approvals.policies.title")}
        description={t("approvals.policies.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("approvals.policies.empty")}
      />
    </div>
  );
}
