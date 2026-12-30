import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarClock, CheckCircle2, Edit, Play, Repeat, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  BookingAvailabilityBadge,
  ConflictSeverityBadge,
  SessionStatusBadge,
} from "@/features/scheduling/components/status-badges";
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { schedulingKeys } from "@/lib/query-keys";
import {
  cancelClassSessionFn,
  getClassSessionFn,
  rescheduleClassSessionFn,
  transitionClassSessionStatusFn,
} from "@/server/functions/class-sessions";

export const Route = createFileRoute("/_app/scheduling/$sessionId")({
  head: () => ({ meta: [{ title: `Session Details · ${APP_NAME}` }] }),
  component: SessionDetailPage,
});

function SessionDetailPage() {
  const { t } = useI18n();
  const { sessionId } = Route.useParams();
  const qc = useQueryClient();
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [impactPolicy, setImpactPolicy] = React.useState<"PRESERVE_AND_NOTIFY" | "REQUIRE_CONFIRMATION" | "CANCEL_AND_NOTIFY">("PRESERVE_AND_NOTIFY");

  const [reschedOpen, setReschedOpen] = React.useState(false);
  const [newDate, setNewDate] = React.useState("");
  const [newTime, setNewTime] = React.useState("");
  const [reschedReason, setReschedReason] = React.useState("");

  const q = useQuery({
    queryKey: schedulingKeys.sessions.detail(sessionId),
    queryFn: () => getClassSessionFn({ data: { sessionId } }),
  });

  const transitionM = useMutation({
    mutationFn: transitionClassSessionStatusFn,
    onSuccess: async () => {
      toast.success("Session status updated");
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const cancelM = useMutation({
    mutationFn: cancelClassSessionFn,
    onSuccess: async (res) => {
      setCancelOpen(false);
      setCancelReason("");
      if (res.approvalRequired) {
        toast.info(`Late cancellation submitted for approval (${res.approvalRequestId?.slice(0, 8)})`);
      } else {
        toast.success(`Session cancelled — ${res.notificationsQueued} notification(s) queued`);
      }
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const reschedM = useMutation({
    mutationFn: rescheduleClassSessionFn,
    onSuccess: async (res) => {
      setReschedOpen(false);
      toast.success(`Session rescheduled — ${res.notificationsQueued} notification(s) queued`);
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;
  const isTerminal = s?.status === "completed" || s?.status === "cancelled";

  return (
    <ProtectedRoute anyOf={["class_scheduling.view_details", "class_scheduling.view"]} screenCode="SCR-SCH-03">
      <div className="space-y-6">
        <PageHeader
          title={s ? s.cls.name : t("scheduling.detail.title")}
          description={s ? `${s.branch.name} · ${s.localStartDate} ${s.localStartTime} (${s.timezone}) · ${s.durationMinutes} min` : ""}
          actions={
            s && (
              <div className="flex flex-wrap gap-2">
                {s.series && (
                  <Button asChild size="sm" variant="outline">
                    <Link to="/scheduling/series/$seriesId" params={{ seriesId: s.series.id }}>
                      <Repeat className="size-4" aria-hidden="true" />
                      Series
                    </Link>
                  </Button>
                )}
                {!isTerminal && (
                  <>
                    <PermissionGuard anyOf={["class_scheduling.update_session", "class_scheduling.update"]}>
                      <Button asChild size="sm" variant="outline">
                        <Link to="/scheduling/$sessionId/edit" params={{ sessionId: s.id }}>
                          <Edit className="size-4" aria-hidden="true" />
                          Edit
                        </Link>
                      </Button>
                    </PermissionGuard>
                    {s.status === "draft" && (
                      <PermissionGuard permission="class_scheduling.publish">
                        <Button size="sm" onClick={() => transitionM.mutate({ data: { sessionId: s.id, action: "publish" } })}>
                          Publish
                        </Button>
                      </PermissionGuard>
                    )}
                    {s.status === "scheduled" && (
                      <PermissionGuard anyOf={["class_scheduling.complete_session", "class_scheduling.manage_sessions"]}>
                        <Button size="sm" variant="outline" onClick={() => transitionM.mutate({ data: { sessionId: s.id, action: "start" } })}>
                          <Play className="size-4" aria-hidden="true" />
                          Start
                        </Button>
                      </PermissionGuard>
                    )}
                    {s.status === "in_progress" && (
                      <PermissionGuard anyOf={["class_scheduling.complete_session", "class_scheduling.manage_sessions"]}>
                        <Button size="sm" onClick={() => transitionM.mutate({ data: { sessionId: s.id, action: "complete" } })}>
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          Complete
                        </Button>
                      </PermissionGuard>
                    )}
                    <PermissionGuard anyOf={["class_scheduling.reschedule_session", "class_scheduling.manage_sessions"]}>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setNewDate(s.localStartDate);
                          setNewTime(s.localStartTime);
                          setReschedOpen(true);
                        }}
                      >
                        <CalendarClock className="size-4" aria-hidden="true" />
                        Reschedule
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard anyOf={["class_scheduling.cancel_session", "class_scheduling.cancel"]}>
                      <Button size="sm" variant="destructive" onClick={() => setCancelOpen(true)}>
                        <XCircle className="size-4" aria-hidden="true" />
                        Cancel
                      </Button>
                    </PermissionGuard>
                  </>
                )}
              </div>
            )
          }
        />

        {s && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SessionStatusBadge status={s.status} />
              <BookingAvailabilityBadge availability={s.bookingAvailability} />
              <Badge variant="outline" className="capitalize">{s.sessionType.replace("_", " ")}</Badge>
              {s.isException && <Badge variant="secondary">Exception Override</Badge>}
            </div>

            {s.status === "cancelled" && (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <strong>Cancelled:</strong> {s.cancelReason ?? "—"} · By {s.cancelledByName ?? "—"} at {s.cancelledAt ?? "—"}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader><CardTitle className="text-sm text-muted-foreground">Capacity &amp; Booking Summary</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <div className="text-2xl font-bold">{s.bookedCount} / {s.capacity}</div>
                  <div>Confirmed: {s.bookingSummary.confirmedCount} · Pending: {s.bookingSummary.pendingCount} · Waitlist: {s.bookingSummary.waitlistCount}</div>
                  <div className="text-xs text-muted-foreground">Live counts owned by Class Booking Module.</div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-sm text-muted-foreground">Facility &amp; Buffers</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <div className="font-semibold">{s.facility?.name ?? "No facility assigned"}</div>
                  {s.area && <div>Area: {s.area.name}</div>}
                  <div className="text-xs text-muted-foreground">Setup: {s.setupBufferMinutes}m · Cleanup: {s.cleanupBufferMinutes}m</div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-sm text-muted-foreground">Assigned Trainers</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  {s.trainers.length === 0 ? (
                    <span className="text-muted-foreground">None assigned</span>
                  ) : (
                    s.trainers.map((t) => (
                      <div key={t.trainerId} className="flex items-center justify-between">
                        <span>{t.name}</span>
                        <Badge variant="outline" className="capitalize">{t.role}</Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>

            {s.conflicts.length > 0 && (
              <Card>
                <CardHeader><CardTitle className="text-base">Conflicts ({s.conflicts.length})</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  {s.conflicts.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-md border p-2 text-sm">
                      <div className="flex items-center gap-2">
                        <ConflictSeverityBadge severity={c.severity} />
                        <span>{c.message}</span>
                      </div>
                      <Badge variant="outline" className="capitalize">{c.status}</Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Schedule History</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {s.changeLogs.length === 0 ? (
                    <p className="text-muted-foreground">No changes recorded.</p>
                  ) : (
                    s.changeLogs.map((c) => (
                      <div key={c.id} className="rounded-md border p-2">
                        <div className="flex justify-between font-medium">
                          <span>{c.action}</span>
                          <span className="text-xs text-muted-foreground">{c.actorName}</span>
                        </div>
                        {c.reason && <div className="text-xs text-muted-foreground">{c.reason}</div>}
                        <div className="text-[11px] text-muted-foreground">{c.createdAt}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-base">Outbox Events &amp; Notification Queue</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="text-xs text-muted-foreground">
                    Status reflects database queue state only — <strong>queued/pending</strong> does not mean externally delivered.
                  </p>
                  {s.outboxEvents.map((e) => (
                    <div key={e.id} className="flex items-center justify-between rounded-md border p-2">
                      <span className="font-mono text-xs">{e.eventType}</span>
                      <Badge variant={e.status === "delivered" ? "default" : "secondary"} className="capitalize">
                        Outbox: {e.status}
                      </Badge>
                    </div>
                  ))}
                  {s.notifications.map((n) => (
                    <div key={n.id} className="flex items-center justify-between rounded-md border p-2">
                      <span className="text-xs">{n.code}</span>
                      <Badge variant={n.status === "sent" ? "default" : "outline"} className="capitalize">
                        Notification: {n.status}
                      </Badge>
                    </div>
                  ))}
                  {s.outboxEvents.length === 0 && s.notifications.length === 0 && (
                    <p className="text-muted-foreground">No events queued.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}

        <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Cancel Session</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>Booking Impact Policy</Label>
                <Select value={impactPolicy} onValueChange={(v) => setImpactPolicy(v as typeof impactPolicy)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PRESERVE_AND_NOTIFY">Preserve &amp; Notify</SelectItem>
                    <SelectItem value="REQUIRE_CONFIRMATION">Require Confirmation</SelectItem>
                    <SelectItem value="CANCEL_AND_NOTIFY">Cancel &amp; Notify (Booking Module)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Cancellation Reason (required)</Label>
                <Textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} required />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelOpen(false)}>Back</Button>
              <Button
                variant="destructive"
                disabled={cancelM.isPending || cancelReason.trim().length < 2}
                onClick={() =>
                  cancelM.mutate({
                    data: { sessionId, reason: cancelReason, bookingImpactPolicy: impactPolicy },
                  })
                }
              >
                Confirm Cancellation
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={reschedOpen} onOpenChange={setReschedOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Reschedule Session</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>New Date</Label>
                  <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>New Start Time</Label>
                  <Input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Reason (required)</Label>
                <Textarea value={reschedReason} onChange={(e) => setReschedReason(e.target.value)} required />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReschedOpen(false)}>Back</Button>
              <Button
                disabled={reschedM.isPending || reschedReason.trim().length < 2}
                onClick={() =>
                  reschedM.mutate({
                    data: {
                      sessionId,
                      newSessionDate: newDate,
                      newLocalStartTime: newTime,
                      reason: reschedReason,
                    },
                  })
                }
              >
                Confirm Reschedule
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
