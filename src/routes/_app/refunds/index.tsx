import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ColumnDef } from "@tanstack/react-table";
import { Download, Play } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { downloadCsvFile } from "@/features/finance/components/csv-download";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { myActiveShiftQueryOptions, refundRequestsListQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { financeKeys, membershipKeys } from "@/lib/query-keys";
import { exportRefundsCsvFn, processRefundRequestFn, type RefundRequestRow } from "@/server/functions/refunds";

export const Route = createFileRoute("/_app/refunds/")({
  head: () => ({ meta: [{ title: `Refunds · ${APP_NAME}` }] }),
  component: RefundsPage,
});

function RefundsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState("all");
  const query = useQuery(
    refundRequestsListQueryOptions({
      status: status === "all" ? undefined : (status as "approved"),
      page: 1,
      pageSize: 50,
    }),
  );
  const shiftQuery = useQuery(myActiveShiftQueryOptions());

  const processMutation = useMutation({
    mutationFn: (row: RefundRequestRow) =>
      processRefundRequestFn({
        data: {
          refundRequestId: row.id,
          cashShiftId: row.methodCode === "cash" ? shiftQuery.data?.id ?? null : null,
        },
      }),
    onSuccess: async (res) => {
      toast.success(`Refund ${res.refundNumber} processed — Credit Note ${res.creditNoteNumber ?? ""} issued.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: financeKeys.refunds.all() }),
        queryClient.invalidateQueries({ queryKey: membershipKeys.payments.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.invoices.all() }),
        queryClient.invalidateQueries({ queryKey: financeKeys.cashShifts.all() }),
      ]);
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const exportMutation = useMutation({
    mutationFn: () => exportRefundsCsvFn({ data: { status: status === "all" ? undefined : (status as "approved") } }),
    onSuccess: (res) => { downloadCsvFile(res.fileName, res.csv); toast.success("Refunds exported"); },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const columns: ColumnDef<RefundRequestRow>[] = [
    { accessorKey: "requestNumber", header: "Request #", cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.requestNumber}</span> },
    {
      accessorKey: "paymentNumber",
      header: "Payment #",
      cell: ({ row }) => (
        <Link to="/payments/$paymentId" params={{ paymentId: row.original.paymentId }} className="font-mono text-xs text-primary hover:underline">
          {row.original.paymentNumber}
        </Link>
      ),
    },
    { accessorKey: "memberName", header: "Member" },
    { accessorKey: "branchName", header: "Branch" },
    { accessorKey: "methodName", header: "Method" },
    { id: "amount", header: "Amount", cell: ({ row }) => <MoneyDisplay amount={row.original.requestedAmount} currencyCode={row.original.currencyCode} className="text-xs font-semibold" /> },
    { accessorKey: "reason", header: "Reason" },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <FinanceStatusBadge status={row.original.status} /> },
    {
      id: "docs",
      header: "Refund / CN",
      cell: ({ row }) => (
        <div className="font-mono text-xs text-muted-foreground">
          {row.original.refundNumber ?? "—"}
          {row.original.creditNoteNumber ? <span className="block">{row.original.creditNoteNumber}</span> : null}
        </div>
      ),
    },
    {
      id: "actions",
      header: "Action",
      cell: ({ row }) =>
        row.original.status === "approved" ? (
          <PermissionGuard permission="refunds.process">
            <Button size="sm" disabled={processMutation.isPending} onClick={() => processMutation.mutate(row.original)}>
              <Play className="size-3.5" aria-hidden="true" />
              Process
            </Button>
          </PermissionGuard>
        ) : null,
    },
  ];

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <ProtectedRoute permission="refunds.view" screenCode="SCR-REF-01">
      <div className="space-y-6">
        <PageHeader
          title="Refunds"
          description="Tracked refund requests, approvals, and credit note reversals. Cash refunds require an open cash shift."
          actions={
            <div className="flex gap-2">
              <PermissionGuard permission="refunds.approve">
                <Button asChild size="sm" variant="outline">
                  <Link to="/refunds/approvals">Approval Queue</Link>
                </Button>
              </PermissionGuard>
              <PermissionGuard permission="refunds.export">
                <Button size="sm" variant="outline" disabled={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
                  <Download className="size-4" aria-hidden="true" />
                  Export CSV
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-48"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="pending_approval">Pending Approval</SelectItem>
            <SelectItem value="approved">Approved (Ready)</SelectItem>
            <SelectItem value="processed">Processed</SelectItem>
            <SelectItem value="rejected">Rejected</SelectItem>
          </SelectContent>
        </Select>

        <DataTable columns={columns} data={query.data?.items ?? []} isLoading={query.isPending} emptyMessage="No refund requests found." />
      </div>
    </ProtectedRoute>
  );
}
