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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n/index";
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
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.detail.title");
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
      toast.success(t("scheduling.detail.toastStatusUpdated"));
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const cancelM = useMutation({
    mutationFn: cancelClassSessionFn,
    onSuccess: async (res) => {
      setCancelOpen(false);
      setCancelReason("");
      if (res.approvalRequired) {
        toast.info(
          t("scheduling.detail.toastLateCancelApproval", {
            id: res.approvalRequestId?.slice(0, 8) ?? "",
          }),
        );
      } else {
        toast.success(
          t("scheduling.detail.toastCancelled", {
            count: formatLocaleNumber(res.notificationsQueued, locale),
          }),
        );
      }
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const reschedM = useMutation({
    mutationFn: rescheduleClassSessionFn,
    onSuccess: async (res) => {
      setReschedOpen(false);
      toast.success(
        t("scheduling.detail.toastRescheduled", {
          count: formatLocaleNumber(res.notificationsQueued, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const s = q.data;
  const isTerminal = s?.status === "completed" || s?.status === "cancelled";

  return (
    <ProtectedRoute anyOf={["class_scheduling.view_details", "class_scheduling.view"]} screenCode="SCR-SCH-03">
      <div className="space-y-6">
        <PageHeader
          title={s ? s.cls.name : t("scheduling.detail.title")}
          description={
            s
              ? t("scheduling.detail.metaLine", {
                  branch: s.branch.name,
                  date: formatLocaleDate(s.localStartDate, locale),
                  time: s.localStartTime,
                  timezone: s.timezone,
                  duration: formatLocaleNumber(s.durationMinutes, locale),
                })
              : ""
          }
          actions={
            s && (
              <div className="flex flex-wrap gap-2">
                {s.series && (
                  <Button asChild size="sm" variant="outline">
                    <Link to="/scheduling/series/$seriesId" params={{ seriesId: s.series.id }}>
                      <Repeat className="size-4" aria-hidden="true" />
                      {t("scheduling.action.series")}
                    </Link>
                  </Button>
                )}
                {!isTerminal && (
                  <>
                    <PermissionGuard anyOf={["class_scheduling.update_session", "class_scheduling.update"]}>
                      <Button asChild size="sm" variant="outline">
                        <Link to="/scheduling/$sessionId/edit" params={{ sessionId: s.id }}>
                          <Edit className="size-4" aria-hidden="true" />
                          {t("common.edit")}
                        </Link>
                      </Button>
                    </PermissionGuard>
                    {s.status === "draft" && (
                      <PermissionGuard permission="class_scheduling.publish">
                        <Button size="sm" onClick={() => transitionM.mutate({ data: { sessionId: s.id, action: "publish" } })}>
                          {t("scheduling.action.publish")}
                        </Button>
                      </PermissionGuard>
                    )}
                    {s.status === "scheduled" && (
                      <PermissionGuard anyOf={["class_scheduling.complete_session", "class_scheduling.manage_sessions"]}>
                        <Button size="sm" variant="outline" onClick={() => transitionM.mutate({ data: { sessionId: s.id, action: "start" } })}>
                          <Play className="size-4" aria-hidden="true" />
                          {t("scheduling.action.start")}
                        </Button>
                      </PermissionGuard>
                    )}
                    {s.status === "in_progress" && (
                      <PermissionGuard anyOf={["class_scheduling.complete_session", "class_scheduling.manage_sessions"]}>
                        <Button size="sm" onClick={() => transitionM.mutate({ data: { sessionId: s.id, action: "complete" } })}>
                          <CheckCircle2 className="size-4" aria-hidden="true" />
                          {t("scheduling.action.complete")}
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
                        {t("scheduling.action.reschedule")}
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard anyOf={["class_scheduling.cancel_session", "class_scheduling.cancel"]}>
                      <Button size="sm" variant="destructive" onClick={() => setCancelOpen(true)}>
                        <XCircle className="size-4" aria-hidden="true" />
                        {t("scheduling.action.cancelShort")}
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
              <Badge variant="outline">
                {formatStatusLabel(s.sessionType, locale, "scheduling.sessionType")}
              </Badge>
              {s.isException && <Badge variant="secondary">{t("scheduling.detail.exceptionOverride")}</Badge>}
            </div>

            {s.status === "cancelled" && (
              <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                <strong>{t("scheduling.detail.cancelledLabel")}</strong>{" "}
                {t("scheduling.detail.cancelledMeta", {
                  reason: s.cancelReason ?? "—",
                  actor: s.cancelledByName ?? "—",
                  at: s.cancelledAt ? formatLocaleDateTime(s.cancelledAt, locale) : "—",
                })}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card>
                <CardHeader><CardTitle className="text-sm text-muted-foreground">{t("scheduling.detail.capacityTitle")}</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <div className="text-2xl font-bold" dir="ltr">
                    {formatLocaleNumber(s.bookedCount, locale)} / {formatLocaleNumber(s.capacity, locale)}
                  </div>
                  <div>
                    {t("scheduling.detail.bookingBreakdown", {
                      confirmed: formatLocaleNumber(s.bookingSummary.confirmedCount, locale),
                      pending: formatLocaleNumber(s.bookingSummary.pendingCount, locale),
                      waitlist: formatLocaleNumber(s.bookingSummary.waitlistCount, locale),
                    })}
                  </div>
                  <div className="text-xs text-muted-foreground">{t("scheduling.detail.bookingOwnerNote")}</div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-sm text-muted-foreground">{t("scheduling.detail.facilityTitle")}</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <div className="font-semibold">{s.facility?.name ?? t("scheduling.detail.noFacility")}</div>
                  {s.area && <div>{t("scheduling.detail.areaLabel", { name: s.area.name })}</div>}
                  <div className="text-xs text-muted-foreground">
                    {t("scheduling.detail.buffers", {
                      setup: formatLocaleNumber(s.setupBufferMinutes, locale),
                      cleanup: formatLocaleNumber(s.cleanupBufferMinutes, locale),
                    })}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-sm text-muted-foreground">{t("scheduling.detail.trainersTitle")}</CardTitle></CardHeader>
                <CardContent className="space-y-1 text-sm">
                  {s.trainers.length === 0 ? (
                    <span className="text-muted-foreground">{t("scheduling.detail.noTrainers")}</span>
                  ) : (
                    s.trainers.map((tr) => (
                      <div key={tr.trainerId} className="flex items-center justify-between">
                        <span>{tr.name}</span>
                        <Badge variant="outline">
                          {formatStatusLabel(tr.role, locale, "scheduling.trainerRole")}
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>

            {s.conflicts.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("scheduling.detail.conflictsTitle", {
                      count: formatLocaleNumber(s.conflicts.length, locale),
                    })}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {s.conflicts.map((c) => (
                    <div key={c.id} className="flex items-center justify-between rounded-md border p-2 text-sm">
                      <div className="flex items-center gap-2">
                        <ConflictSeverityBadge severity={c.severity} />
                        <span>{c.message}</span>
                      </div>
                      <Badge variant="outline">
                        {formatStatusLabel(c.status, locale, "scheduling.conflictStatus")}
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">{t("scheduling.detail.historyTitle")}</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {s.changeLogs.length === 0 ? (
                    <p className="text-muted-foreground">{t("scheduling.detail.historyEmpty")}</p>
                  ) : (
                    s.changeLogs.map((c) => (
                      <div key={c.id} className="rounded-md border p-2">
                        <div className="flex justify-between font-medium">
                          <span dir="ltr">{c.action}</span>
                          <span className="text-xs text-muted-foreground">{c.actorName}</span>
                        </div>
                        {c.reason && <div className="text-xs text-muted-foreground">{c.reason}</div>}
                        <div className="text-[11px] text-muted-foreground">{formatLocaleDateTime(c.createdAt, locale)}</div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-base">{t("scheduling.detail.outboxTitle")}</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {t("scheduling.detail.outboxDisclaimerPrefix")}{" "}
                    <strong>{t("scheduling.detail.outboxDisclaimerStrong")}</strong>{" "}
                    {t("scheduling.detail.outboxDisclaimerSuffix")}
                  </p>
                  {s.outboxEvents.map((e) => (
                    <div key={e.id} className="flex items-center justify-between rounded-md border p-2">
                      <span className="font-mono text-xs" dir="ltr">{e.eventType}</span>
                      <Badge variant={e.status === "delivered" ? "default" : "secondary"}>
                        {t("scheduling.detail.outboxBadge", {
                          status: formatStatusLabel(e.status, locale, "scheduling.outboxStatus"),
                        })}
                      </Badge>
                    </div>
                  ))}
                  {s.notifications.map((n) => (
                    <div key={n.id} className="flex items-center justify-between rounded-md border p-2">
                      <span className="text-xs" dir="ltr">{n.code}</span>
                      <Badge variant={n.status === "sent" ? "default" : "outline"}>
                        {t("scheduling.detail.notificationBadge", {
                          status: formatStatusLabel(n.status, locale, "scheduling.notificationStatus"),
                        })}
                      </Badge>
                    </div>
                  ))}
                  {s.outboxEvents.length === 0 && s.notifications.length === 0 && (
                    <p className="text-muted-foreground">{t("scheduling.detail.noEventsQueued")}</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}

        <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>{t("scheduling.detail.cancelDialog.title")}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label>{t("scheduling.detail.cancelDialog.impactPolicy")}</Label>
                <Select value={impactPolicy} onValueChange={(v) => setImpactPolicy(v as typeof impactPolicy)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="PRESERVE_AND_NOTIFY">{t("scheduling.impactPolicy.PRESERVE_AND_NOTIFY")}</SelectItem>
                    <SelectItem value="REQUIRE_CONFIRMATION">{t("scheduling.impactPolicy.REQUIRE_CONFIRMATION")}</SelectItem>
                    <SelectItem value="CANCEL_AND_NOTIFY">{t("scheduling.impactPolicy.CANCEL_AND_NOTIFY_BOOKING")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>{t("scheduling.detail.cancelDialog.reasonLabel")}</Label>
                <Textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} required />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelOpen(false)}>{t("common.back")}</Button>
              <Button
                variant="destructive"
                disabled={cancelM.isPending || cancelReason.trim().length < 2}
                onClick={() =>
                  cancelM.mutate({
                    data: { sessionId, reason: cancelReason, bookingImpactPolicy: impactPolicy },
                  })
                }
              >
                {t("scheduling.detail.cancelDialog.confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={reschedOpen} onOpenChange={setReschedOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>{t("scheduling.detail.reschedDialog.title")}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>{t("scheduling.detail.reschedDialog.newDate")}</Label>
                  <Input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("scheduling.detail.reschedDialog.newStartTime")}</Label>
                  <Input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t("scheduling.detail.reschedDialog.reasonLabel")}</Label>
                <Textarea value={reschedReason} onChange={(e) => setReschedReason(e.target.value)} required />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReschedOpen(false)}>{t("common.back")}</Button>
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
                {t("scheduling.detail.reschedDialog.confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
