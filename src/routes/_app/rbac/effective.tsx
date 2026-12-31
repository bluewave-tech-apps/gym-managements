import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuthorization } from "@/hooks/use-permission";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getEffectivePermissionsTraceFn, listAssignableUsersFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/effective")({
  head: () => ({ meta: [{ title: `Effective Permissions · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="permissions.view">
      <EffectivePermissionsPage />
    </ProtectedRoute>
  ),
});

interface TraceRow {
  code: string;
  isSensitive: boolean;
  allowed: boolean;
  source: string;
  reason: string;
}

function EffectivePermissionsPage() {
  useDocumentTitle("rbac.effective.title");
  const { locale, t } = useI18n();
  const auth = useAuthorization();
  const [userId, setUserId] = React.useState("");
  const [branchId, setBranchId] = React.useState("__org__");
  const [submitted, setSubmitted] = React.useState<{
    userId: string;
    branchId: string | null;
  } | null>(null);

  const usersQuery = useQuery({
    queryKey: ["rbac", "assignable-users"],
    queryFn: () => listAssignableUsersFn({ data: {} }),
  });

  const query = useQuery({
    queryKey: ["rbac", "effective", submitted],
    queryFn: () =>
      getEffectivePermissionsTraceFn({
        data: { userId: submitted!.userId, branchId: submitted!.branchId },
      }),
    enabled: Boolean(submitted),
  });

  const columns = React.useMemo<ColumnDef<TraceRow>[]>(
    () => [
      {
        accessorKey: "code",
        header: t("rbac.effective.colPermission"),
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs" dir="ltr">
              {row.original.code}
            </span>
            {row.original.isSensitive ? (
              <Badge variant="outline" className="text-[10px]">
                {t("rbac.permissions.sensitive")}
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "allowed",
        header: t("rbac.effective.colDecision"),
        cell: ({ row }) => (
          <Badge variant={row.original.allowed ? "default" : "destructive"}>
            {row.original.allowed ? t("rbac.effective.allow") : t("rbac.effective.deny")}
          </Badge>
        ),
      },
      {
        accessorKey: "source",
        header: t("rbac.effective.colSource"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.source}
          </span>
        ),
      },
      { accessorKey: "reason", header: t("rbac.effective.colExplanation") },
    ],
    [t],
  );

  const handleInspect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setSubmitted({
      userId,
      branchId: branchId === "__org__" ? null : branchId,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("rbac.effective.viewerTitle")}
        description={t("rbac.effective.subtitle")}
      />
      <form
        onSubmit={handleInspect}
        className="flex flex-wrap items-end gap-3 rounded-md border p-4"
      >
        <div className="min-w-72 flex-1 space-y-1.5">
          <Label>{locale === "ar" ? "المستخدم" : "User"}</Label>
          <Select value={userId} onValueChange={setUserId}>
            <SelectTrigger>
              <SelectValue placeholder={locale === "ar" ? "اختر مستخدماً للفحص" : "Select a user to inspect"} />
            </SelectTrigger>
            <SelectContent>
              {(usersQuery.data ?? []).map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.fullName} — {u.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-60 flex-1 space-y-1.5">
          <Label>{locale === "ar" ? "نطاق الفرع" : "Branch Scope"}</Label>
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__org__">{t("rbac.overrides.scopeOrg")}</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" disabled={!userId}>
          {t("rbac.effective.inspectButton")}
        </Button>
      </form>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <DataTable
          columns={columns}
          data={query.data ?? []}
          isLoading={query.isFetching}
          emptyMessage={t("rbac.effective.empty")}
        />
      )}
    </div>
  );
}
