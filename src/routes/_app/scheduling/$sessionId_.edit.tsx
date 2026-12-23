import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/errors";
import { facilityKeys, schedulingKeys } from "@/lib/query-keys";
import { listFacilitiesFn } from "@/server/functions/facilities";
import { getClassSessionFn, updateClassSessionFn } from "@/server/functions/class-sessions";

export const Route = createFileRoute("/_app/scheduling/$sessionId_/edit")({
  head: () => ({ meta: [{ title: `Edit Session · ${APP_NAME}` }] }),
  component: EditSessionPage,
});

function EditSessionPage() {
  const { sessionId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: schedulingKeys.sessions.detail(sessionId),
    queryFn: () => getClassSessionFn({ data: { sessionId } }),
  });
  const facilitiesQ = useQuery({
    queryKey: facilityKeys.list(q.data?.branch.id ?? null),
    queryFn: () => listFacilitiesFn({ data: { branchId: q.data?.branch.id ?? null } }),
    enabled: Boolean(q.data?.branch.id),
  });

  const [scope, setScope] = React.useState<"this_session_only" | "this_and_future" | "all_future_unexecuted" | "entire_schedule">("this_session_only");
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("");
  const [duration, setDuration] = React.useState(60);
  const [facilityId, setFacilityId] = React.useState("none");
  const [capacity, setCapacity] = React.useState(20);
  const [notes, setNotes] = React.useState("");
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (!q.data) return;
    setDate(q.data.localStartDate);
    setTime(q.data.localStartTime);
    setDuration(q.data.durationMinutes ?? 60);
    setFacilityId(q.data.facility?.id ?? "none");
    setCapacity(q.data.capacity);
    setNotes(q.data.notes ?? "");
  }, [q.data]);

  const updateM = useMutation({
    mutationFn: updateClassSessionFn,
    onSuccess: async (res) => {
      toast.success(`Updated ${res.updatedCount} session(s)`);
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
      await navigate({ to: "/scheduling/$sessionId", params: { sessionId } });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const isSeries = Boolean(q.data?.series);

  return (
    <ProtectedRoute anyOf={["class_scheduling.update_session", "class_scheduling.update"]} screenCode="SCR-SCH-06">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader
          title="Edit Class Session"
          description={
            isSeries
              ? "This session belongs to a recurring series. Explicitly choose the modification scope below."
              : "Changes affect only this standalone session."
          }
        />
        <Card>
          <CardContent className="pt-6">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                updateM.mutate({
                  data: {
                    sessionId,
                    changeScope: isSeries ? scope : "this_session_only",
                    sessionDate: scope === "this_session_only" ? date : undefined,
                    localStartTime: time,
                    durationMinutes: duration,
                    facilityId: facilityId === "none" ? null : facilityId,
                    capacity,
                    notes: notes || null,
                    reason,
                  },
                });
              }}
            >
              {isSeries && (
                <div className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
                  <Label>Modification Scope</Label>
                  <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="this_session_only">This session only</SelectItem>
                      <SelectItem value="this_and_future">This session and future sessions</SelectItem>
                      <SelectItem value="all_future_unexecuted">All future unexecuted sessions</SelectItem>
                      <SelectItem value="entire_schedule">Entire series (preserves historical records)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>Date</Label>
                  <Input type="date" disabled={scope !== "this_session_only"} value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Local Start Time</Label>
                  <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Duration (min)</Label>
                  <Input type="number" min={5} max={480} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Facility</Label>
                  <Select value={facilityId} onValueChange={setFacilityId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No facility</SelectItem>
                      {(facilitiesQ.data ?? []).map((f) => (
                        <SelectItem key={f.id} value={f.id}>{f.name} (Cap {f.capacity})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Capacity</Label>
                  <Input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Notes</Label>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Reason for change (required for audit)</Label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Trainer requested room swap" required />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/scheduling/$sessionId", params: { sessionId } })}>Cancel</Button>
                <Button type="submit" disabled={updateM.isPending || reason.trim().length < 2}>Save changes</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
