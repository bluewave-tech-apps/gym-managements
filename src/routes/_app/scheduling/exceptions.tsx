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
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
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
  const { t } = useI18n();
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
      toast.success("Exception recorded");
      setOpen(false);
      setReason("");
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const revertM = useMutation({
    mutationFn: revertScheduleExceptionFn,
    onSuccess: async () => {
      toast.success("Exception reverted");
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
                  <Button size="sm"><Plus className="size-4" aria-hidden="true" />New Exception</Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Create Schedule Exception</DialogTitle></DialogHeader>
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
                      <Label>Schedule Series</Label>
                      <Select value={scheduleId} onValueChange={setScheduleId}>
                        <SelectTrigger><SelectValue placeholder="Select series" /></SelectTrigger>
                        <SelectContent>
                          {(seriesQ.data?.items ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.title}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label>Occurrence Date</Label>
                        <Input type="date" value={occDate} onChange={(e) => setOccDate(e.target.value)} required />
                      </div>
                      <div className="space-y-1">
                        <Label>Series Local Time</Label>
                        <Input type="time" value={occTime} onChange={(e) => setOccTime(e.target.value)} required />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label>Exception Type</Label>
                      <Select value={excType} onValueChange={(v) => setExcType(v as typeof excType)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="skip">Skip Occurrence</SelectItem>
                          <SelectItem value="reschedule">Reschedule</SelectItem>
                          <SelectItem value="change_trainer">Change Trainer</SelectItem>
                          <SelectItem value="change_facility">Change Facility</SelectItem>
                          <SelectItem value="change_capacity">Change Capacity</SelectItem>
                          <SelectItem value="change_duration">Change Duration</SelectItem>
                          <SelectItem value="change_start_time">Change Start Time</SelectItem>
                          <SelectItem value="replace_session">Replace Session</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label>Reason</Label>
                      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} required />
                    </div>
                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                      <Button type="submit" disabled={createM.isPending || !scheduleId}>Save</Button>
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
          emptyMessage="No schedule exceptions recorded."
          columns={[
            { accessorKey: "seriesTitle", header: "Series" },
            { accessorKey: "branchName", header: "Branch" },
            { accessorKey: "occurrenceKey", header: "Occurrence Key" },
            { accessorKey: "exceptionType", header: "Type", cell: ({ row }) => <Badge variant="outline" className="capitalize">{row.original.exceptionType.replace(/_/g, " ")}</Badge> },
            { accessorKey: "reason", header: "Reason" },
            { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={row.original.status === "active" ? "default" : "secondary"} className="capitalize">{row.original.status}</Badge> },
            {
              id: "actions",
              header: "",
              cell: ({ row }) =>
                row.original.status === "active" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => revertM.mutate({ data: { exceptionId: row.original.id, reason: "Reverted by administrator" } })}
                  >
                    Revert
                  </Button>
                ) : null,
            },
          ]}
        />
      </div>
    </ProtectedRoute>
  );
}
