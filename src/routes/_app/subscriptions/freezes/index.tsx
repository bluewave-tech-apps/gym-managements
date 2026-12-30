import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { freezeRequestsQueryOptions } from "@/features/subscriptions/queries";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/subscriptions/freezes/")({
  head: () => ({ meta: [{ title: `Freeze Requests · ${APP_NAME}` }] }),
  component: FreezeRequestsPage,
});

interface FreezeRow {
  id: string;
  subscriptionId: string;
  subscriptionNumber: string;
  memberName: string;
  branchName: string;
  startDate: string;
  endDate: string;
  plannedDays: number;
  status: string;
}

const columns: ColumnDef<FreezeRow>[] = [
  {
    accessorKey: "subscriptionNumber",
    header: "Subscription",
    cell: ({ row }) => (
      <Link
        to="/subscriptions/freezes/$freezeId"
        params={{ freezeId: row.original.id }}
        className="font-mono text-xs font-medium text-primary hover:underline"
      >
        {row.original.subscriptionNumber}
      </Link>
    ),
  },
  { accessorKey: "memberName", header: "Member" },
  { accessorKey: "branchName", header: "Branch" },
  { id: "window", header: "Dates", cell: ({ row }) => `${row.original.startDate} → ${row.original.endDate}` },
  { accessorKey: "plannedDays", header: "Days" },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.status}</Badge>,
  },
];

function FreezeRequestsPage() {
  const { t } = useI18n();
  const [status, setStatus] = React.useState("all");
  const query = useQuery(
    freezeRequestsQueryOptions({
      status: status === "all" ? undefined : (status as "pending"),
      page: 1,
      pageSize: 50,
    }),
  );

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="freezes.view" screenCode="SCR-FRZ-01">
      <div className="space-y-6">
        <PageHeader
          title={t("subscriptions.freezes.title")}
          description={t("subscriptions.freezes.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/subscriptions"><ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t("subscriptions.title")}</Link>
            </Button>
          }
        />
        <div className="flex items-center gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48"><SelectValue placeholder={t("subscriptions.status.all")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("subscriptions.status.all")}</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage={t("subscriptions.freezes.empty")} />
      </div>
    </ProtectedRoute>
  );
}
