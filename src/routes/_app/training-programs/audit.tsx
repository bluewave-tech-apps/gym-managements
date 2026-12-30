import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Input } from "@/components/ui/input";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";
import { programKeys } from "@/lib/query-keys";
import { listTrainingAuditLogsFn } from "@/server/functions/training-settings";

export const Route = createFileRoute("/_app/training-programs/audit")({
  head: () => ({ meta: [{ title: `Training Audit Logs · ${APP_NAME}` }] }),
  component: TrainingAuditLogsPage,
});

function TrainingAuditLogsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.audit.pageTitle");

  const [actionFilter, setActionFilter] = useState("");
  const q = useQuery({
    queryKey: programKeys.audit({ action: actionFilter }),
    queryFn: () => listTrainingAuditLogsFn({ data: { action: actionFilter.trim() || undefined } }),
  });

  return (
    <ProtectedRoute permission="training_programs.audit.view" screenCode="SCR-PRG-10">
      <div className="space-y-6">
        <PageHeader
          title={t("training.audit.title")}
          description={t("training.audit.description")}
        />
        <Input
          className="max-w-sm"
          placeholder={t("training.audit.filterPlaceholder")}
          aria-label={t("training.audit.filterAria")}
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        />
        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("training.audit.empty")}
          columns={[
            {
              accessorKey: "createdAt",
              header: t("training.audit.col.timestamp"),
              cell: ({ row }) => (
                <span dir="ltr" className="text-xs">
                  {formatLocaleDateTime(row.original.createdAt, locale)}
                </span>
              ),
            },
            {
              accessorKey: "action",
              header: t("training.audit.col.action"),
              cell: ({ row }) => (
                <span dir="ltr" className="font-mono text-xs">
                  {row.original.action}
                </span>
              ),
            },
            {
              accessorKey: "entityType",
              header: t("training.audit.col.entity"),
              cell: ({ row }) => (
                <span dir="ltr" className="font-mono text-xs">
                  {row.original.entityType}
                </span>
              ),
            },
            { accessorKey: "changedByName", header: t("training.audit.col.actor") },
            {
              accessorKey: "reason",
              header: t("training.audit.col.reason"),
              cell: ({ row }) => row.original.reason ?? "—",
            },
            {
              id: "diff",
              header: t("training.audit.col.changes"),
              cell: ({ row }) => (
                <pre dir="ltr" className="bg-muted max-w-xs overflow-auto rounded p-1.5 text-start text-[10px]">
                  {JSON.stringify(
                    { old: row.original.oldValues, new: row.original.newValues },
                    null,
                    0,
                  ).slice(0, 220)}
                </pre>
              ),
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
