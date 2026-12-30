import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConflictSeverityBadge } from "@/features/scheduling/components/status-badges";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { schedulingKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import {
  listSchedulingConflictsFn,
  rescanBranchConflictsFn,
  resolveSchedulingConflictFn,
} from "@/server/functions/scheduling-conflicts";

export const Route = createFileRoute("/_app/scheduling/conflicts")({
  head: () => ({ meta: [{ title: `Scheduling Conflicts · ${APP_NAME}` }] }),
  component: SchedulingConflictsPage,
});

function SchedulingConflictsPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [status, setStatus] = React.useState("open");
  const [severity, setSeverity] = React.useState("all");
  const [scanBranchId, setScanBranchId] = React.useState("");
  const [dialogItem, setDialogItem] = React.useState<{ id: string; action: "acknowledge" | "resolve" | "dismiss"; message: string } | null>(null);
  const [note, setNote] = React.useState("");

  const branchesQ = useQuery({ queryKey: ["branches", "list"], queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }) });
  const q = useQuery({
    queryKey: schedulingKeys.conflicts({ status, severity }),
    queryFn: () =>
      listSchedulingConflictsFn({
        data: {
          status: status === "all" ? null : (status as "open" | "acknowledged" | "resolved" | "dismissed"),
          severity: severity === "all" ? null : (severity as "blocking" | "warning" | "informational"),
          page: 1,
          pageSize: 100,
        },
      }),
  });

  const resolveM = useMutation({
    mutationFn: resolveSchedulingConflictFn,
    onSuccess: async () => {
      toast.success("Conflict updated");
      setDialogItem(null);
      setNote("");
      await qc.invalidateQueries({ queryKey: schedulingKeys.conflicts({}) });
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const scanM = useMutation({
    mutationFn: (branchId: string) => rescanBranchConflictsFn({ data: { branchId, daysAhead: 30 } }),
    onSuccess: async (res) => {
      toast.success(`Scanned ${res.scannedSessions} sessions — ${res.newConflictsCreated} new conflict(s)`);
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute permission="class_scheduling.view_conflicts" screenCode="SCR-SCH-11">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.conflicts.title")}
          description={t("scheduling.conflicts.subtitle")}
          actions={
            <div className="flex gap-2">
              <Select value={scanBranchId} onValueChange={setScanBranchId}>
                <SelectTrigger className="w-44"><SelectValue placeholder="Branch to scan" /></SelectTrigger>
                <SelectContent>
                  {(branchesQ.data?.items ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" disabled={!scanBranchId || scanM.isPending} onClick={() => scanM.mutate(scanBranchId)}>
                <RefreshCw className="size-4" aria-hidden="true" />
                Rescan
              </Button>
            </div>
          }
        />

        <div className="flex gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="acknowledged">Acknowledged</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="dismissed">Dismissed</SelectItem>
            </SelectContent>
          </Select>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All severities</SelectItem>
              <SelectItem value="blocking">Blocking</SelectItem>
              <SelectItem value="warning">Warning</SelectItem>
              <SelectItem value="informational">Informational</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage="No scheduling conflicts found."
          columns={[
            { accessorKey: "severity", header: "Severity", cell: ({ row }) => <ConflictSeverityBadge severity={row.original.severity} /> },
            { accessorKey: "resourceType", header: "Type", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.resourceType}</Badge> },
            { accessorKey: "branchName", header: "Branch" },
            {
              id: "msg",
              header: "Conflict & Suggestion",
              cell: ({ row }) => (
                <div className="max-w-md space-y-0.5 text-xs">
                  <div className="font-medium">{row.original.message}</div>
                  {row.original.suggestedResolution && (
                    <div className="text-muted-foreground">{row.original.suggestedResolution}</div>
                  )}
                </div>
              ),
            },
            { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant="secondary" className="capitalize">{row.original.status}</Badge> },
            { accessorKey: "resolvedByName", header: "Resolved By", cell: ({ row }) => row.original.resolvedByName ?? "—" },
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }) =>
                row.original.status === "open" || row.original.status === "acknowledged" ? (
                  <PermissionGuard permission="class_scheduling.resolve_conflicts">
                    <div className="flex gap-1">
                      {row.original.severity !== "blocking" && row.original.status === "open" && (
                        <Button size="sm" variant="outline" onClick={() => setDialogItem({ id: row.original.id, action: "acknowledge", message: row.original.message })}>Ack</Button>
                      )}
                      <Button size="sm" onClick={() => setDialogItem({ id: row.original.id, action: "resolve", message: row.original.message })}>Resolve</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDialogItem({ id: row.original.id, action: "dismiss", message: row.original.message })}>Dismiss</Button>
                    </div>
                  </PermissionGuard>
                ) : null,
            },
          ]}
        />

        <Dialog open={Boolean(dialogItem)} onOpenChange={(o) => !o && setDialogItem(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle className="capitalize">{dialogItem?.action} Conflict</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{dialogItem?.message}</p>
            <div className="space-y-1">
              <Label>Resolution Note (required)</Label>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogItem(null)}>Cancel</Button>
              <Button
                disabled={resolveM.isPending || note.trim().length < 2}
                onClick={() =>
                  dialogItem &&
                  resolveM.mutate({ data: { conflictId: dialogItem.id, action: dialogItem.action, note } })
                }
              >
                Confirm
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
