import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft } from "lucide-react";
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
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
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
      header: "Timestamp",
      cell: ({ row }) => new Date(row.original.evaluatedAt).toLocaleString(),
    },
    {
      accessorKey: "memberName",
      header: "Member",
      cell: ({ row }) =>
        row.original.memberName ? `${row.original.memberName} (${row.original.memberNumber})` : "Unknown / Forged",
    },
    { accessorKey: "branchName", header: "Branch" },
    {
      accessorKey: "entryMethod",
      header: "Method",
      cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.entryMethod.replace("_", " ")}</Badge>,
    },
    { accessorKey: "deviceName", header: "Device", cell: ({ row }) => row.original.deviceName ?? "—" },
    {
      accessorKey: "accessResult",
      header: "Decision",
      cell: ({ row }) => (
        <Badge variant={row.original.accessResult === "allowed" ? "default" : "destructive"} className="capitalize">
          {(row.original.decision ?? row.original.accessResult).replace(/_/g, " ").toLowerCase()}
        </Badge>
      ),
    },
    {
      accessorKey: "denialReasonCode",
      header: "Reason Code",
      cell: ({ row }) => row.original.denialReasonCode ? <span className="font-mono text-xs">{row.original.denialReasonCode}</span> : "—",
    },
    {
      accessorKey: "denialReasonMessage",
      header: t("common.reason"),
      cell: ({ row }) =>
        (locale === "ar"
          ? row.original.denialReasonMessageAr ?? row.original.denialReasonMessage
          : row.original.denialReasonMessage) ?? "—",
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
              <Link to="/access"><ArrowLeft className="size-4 rtl:rotate-180" />{t("common.back")}</Link>
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger className="w-48"><SelectValue placeholder={t("common.allBranches")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.allBranches")}</SelectItem>
              {auth.accessibleBranches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={resultFilter} onValueChange={setResultFilter}>
            <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.all")}</SelectItem>
              <SelectItem value="allowed">{t("access.logs.allowed")}</SelectItem>
              <SelectItem value="denied">{t("access.logs.denied")}</SelectItem>
            </SelectContent>
          </Select>
          <Input type="date" className="w-40" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <Input type="date" className="w-40" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>

        <DataTable
          columns={columns}
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No scan attempts match your filters."
        />
      </div>
    </ProtectedRoute>
  );
}
