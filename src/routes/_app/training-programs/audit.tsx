import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Input } from "@/components/ui/input";
import { programKeys } from "@/lib/query-keys";
import { listTrainingAuditLogsFn } from "@/server/functions/training-settings";

export const Route = createFileRoute("/_app/training-programs/audit")({
  head: () => ({ meta: [{ title: `Training Audit Logs · ${APP_NAME}` }] }),
  component: TrainingAuditLogsPage,
});

function TrainingAuditLogsPage() {
  const [actionFilter, setActionFilter] = useState("");
  const q = useQuery({
    queryKey: programKeys.audit({ action: actionFilter }),
    queryFn: () => listTrainingAuditLogsFn({ data: { action: actionFilter.trim() || undefined } }),
  });

  return (
    <ProtectedRoute permission="training_programs.audit.view" screenCode="SCR-PRG-10">
      <div className="space-y-6">
        <PageHeader
          title="Training Programs Audit Logs"
          description="Immutable append-only history of program publishing, assignments, snapshot customizations, trainer changes, and lifecycle actions."
        />
        <Input
          className="max-w-sm"
          placeholder="Filter by action (e.g. snapshot, pause, extended)..."
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        />
        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No training audit logs found."
          columns={[
            {
              accessorKey: "createdAt",
              header: "Timestamp",
              cell: ({ row }) => (
                <span className="text-xs">
                  {row.original.createdAt.slice(0, 19).replace("T", " ")}
                </span>
              ),
            },
            { accessorKey: "action", header: "Action" },
            { accessorKey: "entityType", header: "Entity" },
            { accessorKey: "changedByName", header: "Actor" },
            {
              accessorKey: "reason",
              header: "Reason",
              cell: ({ row }) => row.original.reason ?? "—",
            },
            {
              id: "diff",
              header: "Changes",
              cell: ({ row }) => (
                <pre className="bg-muted max-w-xs overflow-auto rounded p-1.5 text-[10px]">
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
