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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
  const { t, locale } = useI18n();
  useDocumentTitle("assignments.detail.pageTitle");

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
        data: {
          assignmentId,
          reason: lifecycleReason.trim() || t("assignments.detail.defaultPauseReason"),
        },
      }),
    onSuccess: () => {
      toast.success(t("assignments.detail.toast.paused"));
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const resumeMut = useMutation({
    mutationFn: () =>
      resumeProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success(t("assignments.detail.toast.resumed"));
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const extendMut = useMutation({
    mutationFn: () =>
      extendProgramAssignmentFn({
        data: {
          assignmentId,
          newPlannedEndDate: newEndDate,
          reason: lifecycleReason.trim() || t("assignments.detail.defaultExtendReason"),
        },
      }),
    onSuccess: (res) => {
      toast.success(
        t("assignments.detail.toast.extended", {
          days: formatLocaleNumber(res.extensionDays, locale),
          date: formatLocaleDate(res.plannedEndDate, locale),
        }),
      );
      setNewEndDate("");
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const completeMut = useMutation({
    mutationFn: () =>
      completeProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success(t("assignments.detail.toast.completed"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const cancelMut = useMutation({
    mutationFn: () =>
      cancelProgramAssignmentFn({
        data: { assignmentId, reason: lifecycleReason.trim() },
      }),
    onSuccess: () => {
      toast.success(t("assignments.detail.toast.cancelled"));
      setLifecycleReason("");
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const isEditable =
    p && (p.status === "active" || p.status === "scheduled" || p.status === "paused");

  return (
    <ProtectedRoute permission="training_programs.assignments.view" screenCode="SCR-ASN-03">
      <div className="space-y-6">
        <PageHeader
          title={
            p
              ? t("assignments.detail.titleWithCode", {
                  name: p.programName,
                  number: p.assignmentNumber,
                })
              : t("assignments.detail.defaultTitle")
          }
          description={
            p
              ? `${t("assignments.detail.description", {
                  member: p.memberName,
                  branch: p.branchName,
                  version: p.sourceVersionNumber,
                })}${p.isCustomized ? ` · ${t("assignments.customized")}` : ""}`
              : t("common.loading")
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/program-assignments">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> {t("assignments.action.back")}
                </Link>
              </Button>
              {isEditable ? (
                <PermissionGuard permission="training_programs.assignments.customize">
                  <Button asChild size="sm">
                    <Link
                      to="/program-assignments/$assignmentId/customize"
                      params={{ assignmentId }}
                    >
                      <Pencil className="size-4" /> {t("assignments.action.customize")}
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
                  <div className="text-muted-foreground text-xs">
                    {t("assignments.detail.card.status")}
                  </div>
                  <Badge
                    variant={p.status === "active" ? "default" : "outline"}
                    className="mt-1"
                  >
                    {formatStatusLabel(p.status, locale, "assignments.status")}
                  </Badge>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">
                    {t("assignments.detail.card.dates")}
                  </div>
                  <div className="mt-1 font-medium" dir="ltr">
                    {formatLocaleDate(p.startDate, locale)} →{" "}
                    {formatLocaleDate(p.plannedEndDate, locale)}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">
                    {t("assignments.detail.card.primaryTrainer")}
                  </div>
                  <div className="mt-1 font-medium">
                    {p.trainers.find((tr) => tr.isActive && tr.role === "primary")?.trainerName ??
                      "—"}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 text-sm">
                  <div className="text-muted-foreground text-xs">
                    {t("assignments.detail.card.assessment")}
                  </div>
                  <Link
                    to="/assessments/$assessmentId"
                    params={{ assessmentId: p.assessmentId }}
                    dir="ltr"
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
                  <CardTitle className="text-sm">
                    {t("assignments.detail.lifecycle.title")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-12">
                  <div className="space-y-1 md:col-span-4">
                    <Label className="text-xs">
                      {t("assignments.detail.lifecycle.reasonLabel")}
                    </Label>
                    <Input
                      placeholder={t("assignments.detail.lifecycle.reasonPlaceholder")}
                      value={lifecycleReason}
                      onChange={(e) => setLifecycleReason(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1 md:col-span-3">
                    <Label className="text-xs">
                      {t("assignments.detail.lifecycle.extendDateLabel")}
                    </Label>
                    <Input
                      type="date"
                      dir="ltr"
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
                          <Pause className="size-4" /> {t("assignments.action.pause")}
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
                          <Play className="size-4" /> {t("assignments.action.resume")}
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
                        <CalendarPlus className="size-4" /> {t("assignments.action.extend")}
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="training_programs.assignments.complete">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={completeMut.isPending}
                        onClick={() => completeMut.mutate()}
                      >
                        <CheckCircle2 className="size-4" /> {t("assignments.action.complete")}
                      </Button>
                    </PermissionGuard>
                    <PermissionGuard permission="training_programs.assignments.cancel">
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={cancelMut.isPending || lifecycleReason.trim().length < 3}
                        onClick={() => cancelMut.mutate()}
                      >
                        <Ban className="size-4" /> {t("assignments.action.cancel")}
                      </Button>
                    </PermissionGuard>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Tabs defaultValue="plan">
              <TabsList>
                <TabsTrigger value="plan">
                  {t("assignments.detail.tab.plan", { count: p.weeks.length })}
                </TabsTrigger>
                <TabsTrigger value="trainers">
                  {t("assignments.detail.tab.trainers", {
                    count: p.trainers.filter((tr) => tr.isActive).length,
                  })}
                </TabsTrigger>
                <TabsTrigger value="lifecycle">
                  {t("assignments.detail.tab.lifecycle", {
                    count: p.pausePeriods.length + p.extensions.length,
                  })}
                </TabsTrigger>
                <TabsTrigger value="history">
                  {t("assignments.detail.tab.history", { count: p.auditLogs.length })}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="plan" className="space-y-4 pt-4">
                {p.weeks.map((w) => (
                  <Card key={w.id}>
                    <CardHeader>
                      <CardTitle className="text-base">
                        {t("assignments.detail.weekTitle", {
                          week: formatLocaleNumber(w.weekNumber, locale),
                          title: w.title ?? "",
                        })}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-3 md:grid-cols-2">
                      {w.sessions.map((s) => (
                        <div key={s.id} className="rounded-md border p-3 text-sm">
                          <div className="mb-2 font-medium">
                            {t("assignments.detail.dayTitle", {
                              day: formatLocaleNumber(s.dayNumber, locale),
                              name: s.name,
                            })}
                          </div>
                          <div className="space-y-1.5">
                            {s.exercises.map((e) => (
                              <div
                                key={e.id}
                                className="bg-muted/40 flex items-center justify-between rounded px-2.5 py-1.5 text-xs"
                              >
                                <span className="font-medium">
                                  {e.sequenceOrder}. {e.exerciseName}
                                  {e.isCustomized ? (
                                    <Badge variant="secondary" className="ms-1.5 text-[10px]">
                                      {t("assignments.customBadge")}
                                    </Badge>
                                  ) : null}
                                </span>
                                <span className="text-muted-foreground" dir="ltr">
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
                {p.trainers.map((tr) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <div>
                      <div className="font-medium">{tr.trainerName}</div>
                      <div className="text-muted-foreground text-xs">
                        {formatStatusLabel(tr.role, locale, "assignments.role")} ·{" "}
                        {t("assignments.detail.trainerAssigned", {
                          date: formatLocaleDate(tr.assignedAt.slice(0, 10), locale),
                        })}
                        {tr.removedAt
                          ? ` · ${t("assignments.detail.trainerRemoved", {
                              date: formatLocaleDate(tr.removedAt.slice(0, 10), locale),
                            })}`
                          : ""}
                      </div>
                    </div>
                    <Badge variant={tr.isActive ? "default" : "secondary"}>
                      {tr.isActive
                        ? t("assignments.detail.trainerActive")
                        : t("assignments.detail.trainerHistorical")}
                    </Badge>
                  </div>
                ))}
              </TabsContent>

              <TabsContent value="lifecycle" className="space-y-4 pt-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">
                        {t("assignments.detail.pausePeriodsTitle", {
                          count: p.pausePeriods.length,
                        })}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {p.pausePeriods.length === 0 ? (
                        <p className="text-muted-foreground">{t("assignments.detail.noPauses")}</p>
                      ) : (
                        p.pausePeriods.map((pp) => (
                          <div key={pp.id} className="rounded border p-2">
                            <div className="font-medium">
                              <span dir="ltr">{formatLocaleDate(pp.pausedAt.slice(0, 10), locale)}</span>{" "}
                              →{" "}
                              {pp.resumedAt ? (
                                <span dir="ltr">
                                  {formatLocaleDate(pp.resumedAt.slice(0, 10), locale)}
                                </span>
                              ) : (
                                t("assignments.detail.activePause")
                              )}
                            </div>
                            <div className="text-muted-foreground">{pp.pauseReason ?? "—"}</div>
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">
                        {t("assignments.detail.extensionsTitle", {
                          count: p.extensions.length,
                        })}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 text-xs">
                      {p.extensions.length === 0 ? (
                        <p className="text-muted-foreground">
                          {t("assignments.detail.noExtensions")}
                        </p>
                      ) : (
                        p.extensions.map((ext) => (
                          <div key={ext.id} className="rounded border p-2">
                            <div className="font-medium" dir="ltr">
                              {formatLocaleDate(ext.previousEndDate, locale)} →{" "}
                              {formatLocaleDate(ext.newEndDate, locale)} (+{ext.extensionDays}d)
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
                      <span>{formatStatusLabel(al.action, locale, "assignments.auditAction")}</span>
                      <span className="text-muted-foreground" dir="ltr">
                        {formatLocaleDateTime(al.createdAt, locale)}
                      </span>
                    </div>
                    {al.reason ? (
                      <div className="text-muted-foreground mt-1">
                        {t("assignments.detail.auditReason", { reason: al.reason })}
                      </div>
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
