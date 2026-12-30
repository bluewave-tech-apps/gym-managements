import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { APP_NAME } from "@/config/app";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getEffectivePermissionsTraceFn } from "@/server/functions/rbac";

export const Route = createFileRoute("/_app/rbac/effective")({
  head: () => ({ meta: [{ title: `Effective Permissions · ${APP_NAME}` }] }),
  component: EffectivePermissionsPage,
});

interface TraceRow {
  code: string;
  isSensitive: boolean;
  allowed: boolean;
  source: string;
  reason: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function EffectivePermissionsPage() {
  useDocumentTitle("rbac.effective.title");
  const { t } = useI18n();
  const [userIdInput, setUserIdInput] = React.useState("");
  const [branchIdInput, setBranchIdInput] = React.useState("");
  const [validationError, setValidationError] = React.useState<string | null>(null);
  const [submitted, setSubmitted] = React.useState<{
    userId: string;
    branchId: string | null;
  } | null>(null);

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
          <span className="font-mono text-xs" dir="ltr">
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "allowed",
        header: t("rbac.effective.colDecision"),
        cell: ({ row }) => (
          <Badge variant={row.original.allowed ? "default" : "destructive"}>
            {row.original.allowed
              ? t("rbac.effective.allow")
              : t("rbac.effective.deny")}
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
    if (!UUID_RE.test(userIdInput.trim())) {
      setValidationError(t("rbac.effective.invalidUuid"));
      return;
    }
    setValidationError(null);
    setSubmitted({
      userId: userIdInput.trim(),
      branchId: UUID_RE.test(branchIdInput.trim()) ? branchIdInput.trim() : null,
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
          <Label htmlFor="eff-user">{t("rbac.effective.userIdLabel")}</Label>
          <Input
            id="eff-user"
            dir="ltr"
            placeholder="00000000-0000-0000-0000-000000000000"
            value={userIdInput}
            onChange={(e) => {
              setUserIdInput(e.target.value);
              if (validationError) setValidationError(null);
            }}
            required
          />
          {validationError ? (
            <p className="text-xs text-destructive">{validationError}</p>
          ) : null}
        </div>
        <div className="min-w-72 flex-1 space-y-1.5">
          <Label htmlFor="eff-branch">{t("rbac.effective.branchIdLabel")}</Label>
          <Input
            id="eff-branch"
            dir="ltr"
            placeholder={t("rbac.effective.branchIdPlaceholder")}
            value={branchIdInput}
            onChange={(e) => setBranchIdInput(e.target.value)}
          />
        </div>
        <Button type="submit">{t("rbac.effective.inspectButton")}</Button>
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
