import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, formatLocaleNumber } from "@/lib/i18n-utils";
import {
  getAuditLogDetailFn,
  listAuditLogsFn,
  type AuditLogRow,
} from "@/server/functions/audit";

export const Route = createFileRoute("/_app/audit/")({
  head: () => ({ meta: [{ title: `Audit Log Explorer · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="audit.view">
      <AuditLogsPage />
    </ProtectedRoute>
  ),
});

function AuditLogsPage() {
  useDocumentTitle("audit.logs.title");
  const { locale, t } = useI18n();
  const [actionFilter, setActionFilter] = React.useState("");
  const [entityFilter, setEntityFilter] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const query = useQuery({
    queryKey: ["audit", "list", page, actionFilter, entityFilter],
    queryFn: () =>
      listAuditLogsFn({
        data: {
          page,
          pageSize: 25,
          permissionOnly: false,
          ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
          ...(entityFilter.trim() ? { entityType: entityFilter.trim() } : {}),
        },
      }),
  });

  const detailQuery = useQuery({
    queryKey: ["audit", "detail", selectedId],
    queryFn: () => getAuditLogDetailFn({ data: { auditLogId: selectedId! } }),
    enabled: Boolean(selectedId),
  });

  const columns = React.useMemo<ColumnDef<AuditLogRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: t("audit.logs.colTimestamp"),
        cell: ({ row }) => formatLocaleDateTime(row.original.createdAt, locale),
      },
      { accessorKey: "actorName", header: t("audit.logs.colActor") },
      {
        accessorKey: "action",
        header: t("audit.logs.colAction"),
        cell: ({ row }) => (
          <span className="font-mono text-xs" dir="ltr">
            {row.original.action}
          </span>
        ),
      },
      { accessorKey: "entityType", header: t("audit.logs.colEntity") },
      {
        accessorKey: "changeCount",
        header: t("audit.logs.colDiffs"),
        cell: ({ row }) => formatLocaleNumber(row.original.changeCount, locale),
      },
      {
        accessorKey: "source",
        header: t("audit.logs.colSource"),
        cell: ({ row }) => <Badge variant="outline">{row.original.source}</Badge>,
      },
      {
        id: "inspect",
        header: "",
        cell: ({ row }) => (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={locale === "ar" ? "عرض التفاصيل" : "Inspect"}
            onClick={() => setSelectedId(row.original.id)}
          >
            <Eye className="size-4" />
          </Button>
        ),
      },
    ],
    [locale, t],
  );

  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

  const pagination = query.data?.pagination;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("audit.logs.title")}
        description={t("audit.logs.subtitle")}
      />
      <div className="flex flex-wrap gap-3">
        <Input
          className="max-w-xs"
          placeholder={locale === "ar" ? "تصفية حسب الإجراء..." : "Filter by action (e.g. employee.)"}
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
        />
        <Input
          className="max-w-xs"
          placeholder={locale === "ar" ? "تصفية حسب الكيان..." : "Filter by entity (e.g. employee)"}
          value={entityFilter}
          onChange={(e) => {
            setEntityFilter(e.target.value);
            setPage(1);
          }}
        />
      </div>
      <DataTable
        columns={columns}
        data={query.data?.items ?? []}
        isLoading={query.isPending}
        emptyMessage={t("audit.logs.empty")}
      />
      {pagination && pagination.totalPages > 1 ? (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {locale === "ar"
              ? `صفحة ${pagination.page} من ${pagination.totalPages}`
              : `Page ${pagination.page} of ${pagination.totalPages}`}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!pagination.hasPreviousPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {locale === "ar" ? "السابق" : "Previous"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!pagination.hasNextPage}
              onClick={() => setPage((p) => p + 1)}
            >
              {locale === "ar" ? "التالي" : "Next"}
            </Button>
          </div>
        </div>
      ) : null}

      <Sheet open={Boolean(selectedId)} onOpenChange={(o) => !o && setSelectedId(null)}>
        <SheetContent className="sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{locale === "ar" ? "تفاصيل سجل التدقيق" : "Audit Event Details"}</SheetTitle>
            <SheetDescription>
              {detailQuery.data?.action ? (
                <span className="font-mono text-xs" dir="ltr">
                  {detailQuery.data.action}
                </span>
              ) : null}
            </SheetDescription>
          </SheetHeader>
          {detailQuery.data ? (
            <div className="mt-4 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                <div className="text-muted-foreground">{t("audit.logs.colActor")}</div>
                <div className="font-medium">{detailQuery.data.app_users?.full_name ?? "System"}</div>
                <div className="text-muted-foreground">{t("audit.logs.colEntity")}</div>
                <div className="font-mono text-xs" dir="ltr">
                  {detailQuery.data.entity_type}
                </div>
                <div className="text-muted-foreground">{t("audit.logs.colTimestamp")}</div>
                <div>{formatLocaleDateTime(detailQuery.data.created_at, locale)}</div>
                <div className="text-muted-foreground">{t("audit.logs.colSource")}</div>
                <div>{detailQuery.data.source}</div>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold">
                  {locale === "ar" ? "تغييرات الحقول" : "Field Changes"}
                </h4>
                {detailQuery.data.audit_log_changes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {locale === "ar" ? "لا توجد فروقات مسجلة." : "No field-level diffs recorded."}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detailQuery.data.audit_log_changes.map((c) => (
                      <div key={c.id} className="rounded-md border p-2.5 text-xs">
                        <div className="mb-1 font-mono font-semibold" dir="ltr">
                          {c.field_name}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded bg-destructive/10 p-1.5 font-mono break-all" dir="ltr">
                            {c.old_value === null
                              ? "—"
                              : typeof c.old_value === "object"
                                ? JSON.stringify(c.old_value)
                                : String(c.old_value)}
                          </div>
                          <div className="rounded bg-emerald-500/10 p-1.5 font-mono break-all" dir="ltr">
                            {c.new_value === null
                              ? "—"
                              : typeof c.new_value === "object"
                                ? JSON.stringify(c.new_value)
                                : String(c.new_value)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
