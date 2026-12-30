import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Plus } from "lucide-react";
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
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n/index";
import { schedulingKeys } from "@/lib/query-keys";
import {
  createScheduleExceptionFn,
  listScheduleExceptionsFn,
  listScheduleSeriesFn,
  revertScheduleExceptionFn,
} from "@/server/functions/class-schedules";

export const Route = createFileRoute("/_app/scheduling/exceptions")({
  head: () => ({ meta: [{ title: `Schedule Exceptions · ${APP_NAME}` }] }),
  component: ScheduleExceptionsPage,
});

function ScheduleExceptionsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.exceptions.title");
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [scheduleId, setScheduleId] = React.useState("");
  const [occDate, setOccDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [occTime, setOccTime] = React.useState("18:00");
  const [excType, setExcType] = React.useState<"skip" | "reschedule" | "change_trainer" | "change_facility" | "change_capacity" | "change_duration" | "change_start_time" | "replace_session">("skip");
  const [reason, setReason] = React.useState("");

  const seriesQ = useQuery({ queryKey: schedulingKeys.series.list(), queryFn: () => listScheduleSeriesFn({ data: { page: 1, pageSize: 100 } }) });
  const q = useQuery({ queryKey: schedulingKeys.exceptions(), queryFn: () => listScheduleExceptionsFn({ data: {} }) });

  const createM = useMutation({
    mutationFn: createScheduleExceptionFn,
    onSuccess: async () => {
      toast.success(t("scheduling.exceptions.toastCreated"));
      setOpen(false);
      setReason("");
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const revertM = useMutation({
    mutationFn: revertScheduleExceptionFn,
    onSuccess: async () => {
      toast.success(t("scheduling.exceptions.toastReverted"));
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <ProtectedRoute anyOf={["class_scheduling.manage_exceptions", "class_scheduling.manage_sessions"]} screenCode="SCR-SCH-12">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.exceptions.title")}
          description={t("scheduling.exceptions.subtitle")}
          actions={
            <PermissionGuard anyOf={["class_scheduling.manage_exceptions", "class_scheduling.manage_sessions"]}>
              <Dialog open={open} onOpenChange={setOpen}>
                <DialogTrigger asChild>
                  <Button size="sm"><Plus className="size-4" aria-hidden="true" />{t("scheduling.exceptions.newException")}</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>{t("scheduling.exceptions.createTitle")}</DialogTitle></DialogHeader>
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      createM.mutate({
                        data: {
                          scheduleId,
                          occurrenceDate: occDate,
                          occurrenceKey: `${occDate}T${occTime}`,
                          exceptionType: excType,
                          overridePayload: {},
                          reason,
                        },
                      });
                    }}
                  >
                    <div className="space-y-1">
                      <Label>{t("scheduling.exceptions.scheduleSeries")}</Label>
                      <Select value={scheduleId} onValueChange={setScheduleId}>
                        <SelectTrigger><SelectValue placeholder={t("scheduling.exceptions.selectSeries")} /></SelectTrigger>
                        <SelectContent>
                          {(seriesQ.data?.items ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label>{t("scheduling.exceptions.occurrenceDate")}</Label>
                        <Input type="date" value={occDate} onChange={(e) => setOccDate(e.target.value)} required />
                      </div>
                      <div className="space-y-1">
                        <Label>{t("scheduling.exceptions.seriesLocalTime")}</Label>
                        <Input type="time" value={occTime} onChange={(e) => setOccTime(e.target.value)} required />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label>{t("scheduling.exceptions.exceptionType")}</Label>
                      <Select value={excType} onValueChange={(v) => setExcType(v as typeof excType)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="skip">{t("scheduling.exceptionType.skip")}</SelectItem>
                          <SelectItem value="reschedule">{t("scheduling.exceptionType.reschedule")}</SelectItem>
                          <SelectItem value="change_trainer">{t("scheduling.exceptionType.change_trainer")}</SelectItem>
                          <SelectItem value="change_facility">{t("scheduling.exceptionType.change_facility")}</SelectItem>
                          <SelectItem value="change_capacity">{t("scheduling.exceptionType.change_capacity")}</SelectItem>
                          <SelectItem value="change_duration">{t("scheduling.exceptionType.change_duration")}</SelectItem>
                          <SelectItem value="change_start_time">{t("scheduling.exceptionType.change_start_time")}</SelectItem>
                          <SelectItem value="replace_session">{t("scheduling.exceptionType.replace_session")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>{t("scheduling.exceptions.reason")}</Label>
                      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} required />
                    </div>
                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t("common.cancel")}</Button>
                      <Button type="submit" disabled={createM.isPending || !scheduleId}>{t("scheduling.exceptions.save")}</Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            </PermissionGuard>
          }
        />

        <DataTable
          data={q.data ?? []}
          isLoading={q.isPending}
          emptyMessage={t("scheduling.exceptions.emptyTable")}
          columns={[
            { accessorKey: "seriesTitle", header: t("scheduling.exceptions.col.series") },
            { accessorKey: "branchName", header: t("scheduling.exceptions.col.branch") },
            {
              accessorKey: "occurrenceKey",
              header: t("scheduling.exceptions.col.occurrenceKey"),
              cell: ({ row }) => <span dir="ltr">{row.original.occurrenceKey}</span>,
            },
            {
              accessorKey: "exceptionType",
              header: t("scheduling.exceptions.col.type"),
              cell: ({ row }) => (
                <Badge variant="outline">
                  {formatStatusLabel(row.original.exceptionType, locale, "scheduling.exceptionType")}
                </Badge>
              ),
            },
            { accessorKey: "reason", header: t("scheduling.exceptions.col.reason") },
            {
              accessorKey: "status",
              header: t("scheduling.exceptions.col.status"),
              cell: ({ row }) => (
                <Badge variant={row.original.status === "active" ? "default" : "secondary"}>
                  {formatStatusLabel(row.original.status, locale, "scheduling.exceptionStatus")}
                </Badge>
              ),
            },
            {
              id: "actions",
              header: "",
              cell: ({ row }) =>
                row.original.status === "active" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      revertM.mutate({
                        data: {
                          exceptionId: row.original.id,
                          reason: t("scheduling.exceptions.revertedByAdmin"),
                        },
                      })
                    }
                  >
                    {t("scheduling.action.revert")}
                  </Button>
                ) : null,
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
