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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import {
  listPermissionOverridesFn,
  revokePermissionOverrideFn,
} from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/overrides")({
  head: () => ({ meta: [{ title: `Permission Overrides · ${APP_NAME}` }] }),
  component: PermissionOverridesPage,
});

interface OverrideRow {
  id: string;
  userName: string;
  userEmail: string;
  permissionCode: string;
  effect: string;
  scopeType: string;
  branchName: string | null;
  reason: string;
  expiresAt: string | null;
}

function PermissionOverridesPage() {
  useDocumentTitle("rbac.overrides.title");
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["rbac", "overrides"],
    queryFn: () => listPermissionOverridesFn({ data: {} }),
  });

  const revoke = useMutation({
    mutationFn: revokePermissionOverrideFn,
    onSuccess: async () => {
      toast.success(t("rbac.overrides.revokedToast"));
      await queryClient.invalidateQueries({ queryKey: ["rbac", "overrides"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const columns = React.useMemo<ColumnDef<OverrideRow>[]>(
    () => [
      { accessorKey: "userName", header: t("rbac.overrides.colUser") },
      {
        accessorKey: "permissionCode",
        header: t("rbac.overrides.colPermission"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.permissionCode}
          </span>
        ),
      },
      {
        accessorKey: "effect",
        header: t("rbac.overrides.colEffect"),
        cell: ({ row }) => (
          <Badge
            variant={row.original.effect === "deny" ? "destructive" : "default"}
          >
            {formatStatusLabel(row.original.effect, locale, "rbac.overrides.effect")}
          </Badge>
        ),
      },
      {
        accessorKey: "scopeType",
        header: t("rbac.overrides.colScope"),
        cell: ({ row }) => row.original.branchName ?? t("rbac.overrides.scopeOrg"),
      },
      { accessorKey: "reason", header: t("rbac.overrides.colReason") },
      {
        id: "actions",
        header: t("rbac.overrides.colActions"),
        cell: ({ row }) => (
          <Button
            size="sm"
            variant="outline"
            disabled={revoke.isPending}
            onClick={() =>
              revoke.mutate({ data: { assignmentId: row.original.id } })
            }
          >
            {t("rbac.overrides.revoke")}
          </Button>
        ),
      },
    ],
    [locale, revoke, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("rbac.overrides.title")}
        description={t("rbac.overrides.subtitle")}
      />
      <DataTable
        columns={columns}
        data={query.data ?? []}
        isLoading={query.isPending}
        emptyMessage={t("rbac.overrides.empty")}
      />
    </div>
  );
}
