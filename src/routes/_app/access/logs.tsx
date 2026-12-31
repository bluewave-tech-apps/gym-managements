import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft, LogIn, LogOut } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getLocalizedDenialMessage } from "@/features/attendance/denial-reasons";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";
import { membershipKeys } from "@/lib/query-keys";
import { listAccessAttemptsFn } from "@/server/functions/access";

export const Route = createFileRoute("/_app/access/logs")({
  head: () => ({ meta: [{ title: `Access Scan Logs · ${APP_NAME}` }] }),
  component: AccessLogsPage,
});

interface AttemptRow {
  id: string;
  branchName: string;
  memberName: string | null;
  memberNumber: string | null;
  entryMethod: string;
  action: "check_in" | "check_out" | "validate_only" | null;
  accessResult: string;
  decision: string | null;
  denialReasonCode: string | null;
  denialReasonMessage: string | null;
  denialReasonMessageAr: string | null;
  deviceName: string | null;
  requestId: string | null;
  evaluatedAt: string;
}

function AccessLogsPage() {
  useDocumentTitle("access.logs.title");
  const auth = useAuthorization();
  const { locale, t } = useI18n();
  const [branchId, setBranchId] = React.useState("all");
  const [resultFilter, setResultFilter] = React.useState("all");
  const [dateFrom, setDateFrom] = React.useState("");
  const [dateTo, setDateTo] = React.useState("");

  const q = useQuery({
    queryKey: membershipKeys.access.attempts({ branchId, resultFilter, dateFrom, dateTo }),
    queryFn: () =>
      listAccessAttemptsFn({
        data: {
          branchId: branchId === "all" ? null : branchId,
          accessResult: resultFilter === "all" ? undefined : (resultFilter as "allowed" | "denied"),
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          page: 1,
          pageSize: 50,
        },
      }),
  });

  const columns: ColumnDef<AttemptRow>[] = [
    {
      accessorKey: "evaluatedAt",
      header: t("access.logs.timestamp"),
      cell: ({ row }) => formatLocaleDateTime(row.original.evaluatedAt, locale),
    },
    {
      accessorKey: "memberName",
      header: t("common.member"),
      cell: ({ row }) =>
        row.original.memberName ? (
          <span>
            {row.original.memberName}{" "}
            <span dir="ltr" className="inline-block font-mono text-xs text-muted-foreground">
              ({row.original.memberNumber})
            </span>
          </span>
        ) : (
          t("access.logs.unknownMember")
        ),
    },
    { accessorKey: "branchName", header: t("common.branch") },
    {
      accessorKey: "entryMethod",
      header: t("access.logs.method"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {t(
            `access.enum.entryMethod.${row.original.entryMethod}`,
            row.original.entryMethod.replace(/_/g, " "),
          )}
        </Badge>
      ),
    },
    {
      accessorKey: "action",
      header: t("access.logs.action"),
      cell: ({ row }) => {
        const action = row.original.action;
        if (!action) return "—";
        if (action === "check_in") {
          return (
            <Badge
              variant="outline"
              className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            >
              <LogIn className="size-3" aria-hidden="true" />
              {t("access.enum.action.check_in")}
            </Badge>
          );
        }
        if (action === "check_out") {
          return (
            <Badge
              variant="outline"
              className="gap-1 border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
            >
              <LogOut className="size-3" aria-hidden="true" />
              {t("access.enum.action.check_out")}
            </Badge>
          );
        }
        return (
          <Badge variant="outline" className="text-muted-foreground">
            {t("access.enum.action.validate_only")}
          </Badge>
        );
      },
    },
    {
      accessorKey: "deviceName",
      header: t("access.logs.device"),
      cell: ({ row }) => row.original.deviceName ?? "—",
    },
    {
      accessorKey: "accessResult",
      header: t("access.logs.decision"),
      cell: ({ row }) => {
        const key = (row.original.decision ?? row.original.accessResult).toLowerCase();
        return (
          <Badge variant={row.original.accessResult === "allowed" ? "default" : "destructive"}>
            {t(`access.enum.decision.${key}`, key.replace(/_/g, " "))}
          </Badge>
        );
      },
    },
    {
      accessorKey: "denialReasonCode",
      header: t("access.logs.reasonCode"),
      cell: ({ row }) => {
        const code = row.original.denialReasonCode;
        if (!code) return "—";
        return (
          <span dir="ltr" className="inline-block font-mono text-xs">
            {code}
          </span>
        );
      },
    },
    {
      accessorKey: "denialReasonMessage",
      header: t("common.reason"),
      cell: ({ row }) => {
        if (locale === "ar") {
          return (
            row.original.denialReasonMessageAr ??
            getLocalizedDenialMessage(
              row.original.denialReasonCode,
              "ar",
              row.original.denialReasonMessage,
            ) ??
            "—"
          );
        }
        return (
          getLocalizedDenialMessage(
            row.original.denialReasonCode,
            "en",
            row.original.denialReasonMessage,
          ) ?? "—"
        );
      },
    },
  ];

  return (
    <ProtectedRoute permission="membership_access.view_logs" screenCode="SCR-ACC-04">
      <div className="space-y-6">
        <PageHeader
          title={t("access.logs.title")}
          description={t("access.logs.subtitle")}
          actions={
            <Button variant="outline" size="sm" asChild>
              <Link to="/access">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {t("common.back")}
              </Link>
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder={t("common.allBranches")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.allBranches")}</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={resultFilter} onValueChange={setResultFilter}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.all")}</SelectItem>
              <SelectItem value="allowed">{t("access.logs.allowed")}</SelectItem>
              <SelectItem value="denied">{t("access.logs.denied")}</SelectItem>
            </SelectContent>
          </Select>
          <Input
            type="date"
            dir="ltr"
            aria-label={t("access.logs.dateFromAria")}
            className="w-40"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <Input
            type="date"
            dir="ltr"
            aria-label={t("access.logs.dateToAria")}
            className="w-40"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>

        <DataTable
          columns={columns}
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("access.logs.empty")}
        />
      </div>
    </ProtectedRoute>
  );
}
