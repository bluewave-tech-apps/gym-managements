import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  CalendarPlus,
  CheckCircle2,
  Pause,
  Pencil,
  Play,
} from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getErrorMessage } from "@/lib/errors";
import { assignmentKeys } from "@/lib/query-keys";
import {
  cancelProgramAssignmentFn,
  completeProgramAssignmentFn,
  extendProgramAssignmentFn,
  getProgramAssignmentFn,
  pauseProgramAssignmentFn,
  resumeProgramAssignmentFn,
} from "@/server/functions/training-assignments";

export const Route = createFileRoute("/_app/program-assignments/$assignmentId")({
  head: () => ({ meta: [{ title: `Member Program · ${APP_NAME}` }] }),
  component: MemberProgramDetailPage,
});

function MemberProgramDetailPage() {
  const { assignmentId } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: assignmentKeys.detail(assignmentId),
    queryFn: () => getProgramAssignmentFn({ data: { assignmentId } }),
  });

  const [lifecycleReason, setLifecycleReason] = useState("");
  const [newEndDate, setNewEndDate] = useState("");

  const invalidate = () => void qc.invalidateQueries({ queryKey: assignmentKeys.all() });

  const pauseMut = useMutation({
    mutationFn: () =>
      pauseProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() || "Paused by staff" },
      }),
    onSuccess: () => {
      toast.success("Program paused (planned end date unchanged).");
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const resumeMut = useMutation({
    mutationFn: () =>
      resumeProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success("Program resumed.");
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const extendMut = useMutation({
    mutationFn: () =>
      extendProgramAssignmentFn({
        data: {
          assignmentId,
          newPlannedEndDate: newEndDate,
          reason: lifecycleReason.trim() || "Manual extension",
        },
      }),
    onSuccess: (res) => {
      toast.success(`Extended by ${res.extensionDays} day(s) to ${res.plannedEndDate}.`);
      setNewEndDate("");
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const completeMut = useMutation({
    mutationFn: () =>
      completeProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success("Program marked completed.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      cancelProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() },
      }),
    onSuccess: () => {
      toast.success("Program cancelled.");
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const isEditable =
    p && (p.status === "active" || p.status === "scheduled" || p.status === "paused");

  return (
    <ProtectedRoute permission="training_programs.assignments.view" screenCode="SCR-ASN-03">
      <div className="space-y-6">
        <PageHeader
          title={p ? `${p.programName} (${p.assignmentNumber})` : "Member Program"}
          description={
            p
              ? `${p.memberName} · ${p.branchName} · Source V${p.sourceVersionNumber}${p.isCustomized ? " · Customized" : ""}`
              : "Loading..."
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/program-assignments">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> Back
                </Link>
              </Button>
              {isEditable ? (
                <PermissionGuard permission="training_programs.assignments.customize">
                  <Button asChild size="sm">
                    <Link
                      to="/program-assignments/$assignmentId/customize"
                      params={{ assignmentId }}
                    >
                      <Pencil className="size-4" /> Customize Snapshot
                    </Link>
                  </Button>
                </PermissionGuard>
              ) : null}
            </div>
          }
        />

        {p ? (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-4">
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">Status</div>
                  <Badge
                    variant={p.status === "active" ? "default" : "outline"}
                    className="mt-1 capitalize"
                  >
                    {p.status}
                  </Badge>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">Start → Planned End</div>
                  <div className="mt-1 font-medium">
                    {p.startDate} → {p.plannedEndDate}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">Primary Trainer</div>
                  <div className="mt-1 font-medium">
                    {p.trainers.find((t) => t.isActive && t.role === "primary")?.trainerName ?? "—"}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">Assessment</div>
                  <Link
                    to="/assessments/$assessmentId"
                    params={{ assessmentId: p.assessmentId }}
                    className="mt-1 block font-medium underline"
                  >
                    {p.assessmentNumber}
                  </Link>
                </CardContent>
              </Card>
            </div>

            {isEditable ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">Program Lifecycle Controls</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-12">
                  <div className="space-y-1 md:col-span-4">
                    <Label className="text-xs">Reason / Notes</Label>
                    <Input
                      placeholder="Required for pause, extension, cancel..."
                      value={lifecycleReason}
                      onChange={(e) => setLifecycleReason(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1 md:col-span-3">
                    <Label className="text-xs">Extend Planned End Date</Label>
                    <Input
                      type="date"
                      value={newEndDate}
                      onChange={(e) => setNewEndDate(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap items-end gap-2 md:col-span-5">
                    {p.status === "active" || p.status === "scheduled" ? (
                      <PermissionGuard permission="training_programs.assignments.pause">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={pauseMut.isPending}
                          onClick={() => pauseMut.mutate()}
                        >
                          <Pause className="size-4" /> Pause
                        </Button>
                      </PermissionGuard>
                    ) : null}
                    {p.status === "paused" ? (
                      <PermissionGuard permission="training_programs.assignments.resume">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={resumeMut.isPending}
                          onClick={() => resumeMut.mutate()}
                        >
                          <Play className="size-4" /> Resume
                        </Button>
                      </PermissionGuard>
                    ) : null}
                    <PermissionGuard permission="training_programs.assignments.extend">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!newEndDate || extendMut.isPending}
                        onClick={() => extendMut.mutate()}
                      >
                        <CalendarPlus className="size-4" /> Extend
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="training_programs.assignments.complete">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={completeMut.isPending}
                        onClick={() => completeMut.mutate()}
                      >
                        <CheckCircle2 className="size-4" /> Complete
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="training_programs.assignments.cancel">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={cancelMut.isPending || lifecycleReason.trim().length < 3}
                        onClick={() => cancelMut.mutate()}
                      >
                        <Ban className="size-4" /> Cancel
                      </Button>
                    </PermissionGuard>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Tabs defaultValue="plan">
              <TabsList>
                <TabsTrigger value="plan">Training Plan ({p.weeks.length} wks)</TabsTrigger>
                <TabsTrigger value="trainers">
                  Trainers ({p.trainers.filter((t) => t.isActive).length})
                </TabsTrigger>
                <TabsTrigger value="lifecycle">
                  Pauses & Extensions ({p.pausePeriods.length + p.extensions.length})
                </TabsTrigger>
                <TabsTrigger value="history">
                  History & Audit ({p.auditLogs.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="plan" className="space-y-4 pt-4">
                {p.weeks.map((w) => (
                  <Card key={w.id}>
                    <CardHeader>
                      <CardTitle className="text-base">
                        Week {w.weekNumber}: {w.title}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-3 md:grid-cols-2">
                      {w.sessions.map((s) => (
                        <div key={s.id} className="rounded-md border p-3 text-sm">
                          <div className="mb-2 font-medium">
                            Day {s.dayNumber}: {s.name}
                          </div>
                          <div className="space-y-1.5">
                            {s.exercises.map((e) => (
                              <div
                                key={e.id}
                                className="flex items-center justify-between rounded bg-muted/40 px-2.5 py-1.5 text-xs"
                              >
                                <span className="font-medium">
                                  {e.sequenceOrder}. {e.exerciseName}
                                  {e.isCustomized ? (
                                    <Badge variant="secondary" className="ms-1.5 text-[10px]">
                                      Custom
                                    </Badge>
                                  ) : null}
                                </span>
                                <span className="text-muted-foreground">
                                  {e.measurementType === "duration"
                                    ? `${e.targetDurationSeconds ?? 0}s`
                                    : `${e.sets ?? "-"}×${e.minReps ?? "-"}${e.maxReps && e.maxReps !== e.minReps ? `–${e.maxReps}` : ""}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </TabsContent>

              <TabsContent value="trainers" className="space-y-2 pt-4">
                {p.trainers.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <div>
                      <div className="font-medium">{t.trainerName}</div>
                      <div className="text-muted-foreground text-xs capitalize">
                        {t.role} · Assigned {t.assignedAt.slice(0, 10)}
                        {t.removedAt ? ` · Removed ${t.removedAt.slice(0, 10)}` : ""}
                      </div>
                    </div>
                    <Badge variant={t.isActive ? "default" : "secondary"}>
                      {t.isActive ? "Active" : "Historical"}
                    </Badge>
                  </div>
                ))}
              </TabsContent>

              <TabsContent value="lifecycle" className="space-y-4 pt-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">Pause Periods ({p.pausePeriods.length})</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {p.pausePeriods.length === 0 ? (
                        <p className="text-muted-foreground">No pause periods recorded.</p>
                      ) : (
                        p.pausePeriods.map((pp) => (
                          <div key={pp.id} className="rounded border p-2">
                            <div className="font-medium">
                              {pp.pausedAt.slice(0, 10)} →{" "}
                              {pp.resumedAt ? pp.resumedAt.slice(0, 10) : "Active Pause"}
                            </div>
                            <div className="text-muted-foreground">{pp.pauseReason ?? "—"}</div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">Extensions ({p.extensions.length})</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {p.extensions.length === 0 ? (
                        <p className="text-muted-foreground">No manual extensions recorded.</p>
                      ) : (
                        p.extensions.map((ext) => (
                          <div key={ext.id} className="rounded border p-2">
                            <div className="font-medium">
                              {ext.previousEndDate} → {ext.newEndDate} (+{ext.extensionDays}d)
                            </div>
                            <div className="text-muted-foreground">{ext.reason ?? "—"}</div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>
              </TabsContent>

              <TabsContent value="history" className="space-y-2 pt-4">
                {p.auditLogs.map((al) => (
                  <div key={al.id} className="rounded-md border p-3 text-xs">
                    <div className="flex justify-between font-medium">
                      <span>{al.action.replace(/_/g, " ")}</span>
                      <span className="text-muted-foreground">
                        {al.createdAt.slice(0, 19).replace("T", " ")}
                      </span>
                    </div>
                    {al.reason ? (
                      <div className="text-muted-foreground mt-1">Reason: {al.reason}</div>
                    ) : null}
                  </div>
                ))}
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
