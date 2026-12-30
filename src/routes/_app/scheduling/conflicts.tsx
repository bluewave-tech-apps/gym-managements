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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n/index";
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
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.conflicts.title");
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
      toast.success(t("scheduling.conflicts.toastUpdated"));
      setDialogItem(null);
      setNote("");
      await qc.invalidateQueries({ queryKey: schedulingKeys.conflicts({}) });
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const scanM = useMutation({
    mutationFn: (branchId: string) => rescanBranchConflictsFn({ data: { branchId, daysAhead: 30 } }),
    onSuccess: async (res) => {
      toast.success(
        t("scheduling.conflicts.toastScanned", {
          scanned: formatLocaleNumber(res.scannedSessions, locale),
          created: formatLocaleNumber(res.newConflictsCreated, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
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
                <SelectTrigger className="w-44"><SelectValue placeholder={t("scheduling.conflicts.scanBranchPlaceholder")} /></SelectTrigger>
                <SelectContent>
                  {(branchesQ.data?.items ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" disabled={!scanBranchId || scanM.isPending} onClick={() => scanM.mutate(scanBranchId)}>
                <RefreshCw className="size-4" aria-hidden="true" />
                {t("scheduling.conflicts.rescan")}
              </Button>
            </div>
          }
        />

        <div className="flex gap-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.conflictStatus.all")}</SelectItem>
              <SelectItem value="open">{t("scheduling.conflictStatus.open")}</SelectItem>
              <SelectItem value="acknowledged">{t("scheduling.conflictStatus.acknowledged")}</SelectItem>
              <SelectItem value="resolved">{t("scheduling.conflictStatus.resolved")}</SelectItem>
              <SelectItem value="dismissed">{t("scheduling.conflictStatus.dismissed")}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={severity} onValueChange={setSeverity}>
            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.severity.all")}</SelectItem>
              <SelectItem value="blocking">{t("scheduling.severity.blocking")}</SelectItem>
              <SelectItem value="warning">{t("scheduling.severity.warning")}</SelectItem>
              <SelectItem value="informational">{t("scheduling.severity.informational")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <DataTable
          data={q.data?.items ?? []}
          isLoading={q.isPending}
          emptyMessage={t("scheduling.conflicts.emptyTable")}
          columns={[
            { accessorKey: "severity", header: t("scheduling.conflicts.col.severity"), cell: ({ row }) => <ConflictSeverityBadge severity={row.original.severity} /> },
            {
              accessorKey: "resourceType",
              header: t("scheduling.conflicts.col.type"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.resourceType, locale, "scheduling.resourceType")}
                </Badge>
              ),
            },
            { accessorKey: "branchName", header: t("scheduling.conflicts.col.branch") },
            {
              id: "msg",
              header: t("scheduling.conflicts.col.message"),
              cell: ({ row }) => (
                <div className="max-w-md space-y-0.5 text-xs">
                  <div className="font-medium">{row.original.message}</div>
                  {row.original.suggestedResolution && (
                    <div className="text-muted-foreground">{row.original.suggestedResolution}</div>
                  )}
                </div>
              ),
            },
            {
              accessorKey: "status",
              header: t("scheduling.conflicts.col.status"),
              cell: ({ row }) => (
                <Badge variant="secondary">
                  {formatStatusLabel(row.original.status, locale, "scheduling.conflictStatus")}
                </Badge>
              ),
            },
            { accessorKey: "resolvedByName", header: t("scheduling.conflicts.col.resolvedBy"), cell: ({ row }) => row.original.resolvedByName ?? "—" },
            {
              id: "actions",
              header: t("scheduling.conflicts.col.actions"),
              cell: ({ row }) =>
                row.original.status === "open" || row.original.status === "acknowledged" ? (
                  <PermissionGuard permission="class_scheduling.resolve_conflicts">
                    <div className="flex gap-1">
                      {row.original.severity !== "blocking" && row.original.status === "open" && (
                        <Button size="sm" variant="outline" onClick={() => setDialogItem({ id: row.original.id, action: "acknowledge", message: row.original.message })}>
                          {t("scheduling.action.acknowledge")}
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setDialogItem({ id: row.original.id, action: "resolve", message: row.original.message })}>
                        {t("scheduling.action.resolve")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setDialogItem({ id: row.original.id, action: "dismiss", message: row.original.message })}>
                        {t("scheduling.action.dismiss")}
                      </Button>
                    </div>
                  </PermissionGuard>
                ) : null,
            },
          ]}
        />

        <Dialog open={Boolean(dialogItem)} onOpenChange={(o) => !o && setDialogItem(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {dialogItem ? t(`scheduling.conflicts.dialogTitle.${dialogItem.action}`) : ""}
              </DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">{dialogItem?.message}</p>
            <div className="space-y-1">
              <Label>{t("scheduling.conflicts.resolutionNoteLabel")}</Label>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogItem(null)}>{t("common.cancel")}</Button>
              <Button
                disabled={resolveM.isPending || note.trim().length < 2}
                onClick={() =>
                  dialogItem &&
                  resolveM.mutate({ data: { conflictId: dialogItem.id, action: dialogItem.action, note } })
                }
              >
                {t("common.confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
