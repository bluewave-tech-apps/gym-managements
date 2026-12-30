import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, CheckCircle2, Save } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleDateTime,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import {
  completeWorkoutFn,
  getWorkoutDetailFn,
  logExerciseResultFn,
  reviewWorkoutFn,
} from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/workouts/$workoutId")({
  head: () => ({ meta: [{ title: `Workout Session · ${APP_NAME}` }] }),
  component: WorkoutDetailPage,
});

function ExerciseLogCard({
  ex,
  onSave,
  busy,
}: {
  ex: {
    id: string;
    exerciseName: string;
    measurementType: string;
    actualSets: number | null;
    actualReps: number | null;
    actualWeight: number | null;
    actualDurationSeconds: number | null;
    actualDistanceMeters: number | null;
    actualRpe: number | null;
    completionStatus: string;
    notes: string | null;
    isCorrected: boolean;
  };
  busy: boolean;
  onSave: (payload: {
    exerciseLogId: string;
    actualSets: number | null;
    actualReps: number | null;
    actualWeight: number | null;
    actualDurationSeconds: number | null;
    actualDistanceMeters: number | null;
    actualRpe: number | null;
    completionStatus: "pending" | "completed" | "partial" | "skipped";
    notes: string | null;
  }) => void;
}) {
  const { t, locale } = useI18n();
  const [sets, setSets] = useState(String(ex.actualSets ?? ""));
  const [reps, setReps] = useState(String(ex.actualReps ?? ""));
  const [weight, setWeight] = useState(String(ex.actualWeight ?? ""));
  const [dur, setDur] = useState(String(ex.actualDurationSeconds ?? ""));
  const [dist, setDist] = useState(String(ex.actualDistanceMeters ?? ""));
  const [rpe, setRpe] = useState(String(ex.actualRpe ?? ""));
  const [notes, setNotes] = useState(ex.notes ?? "");

  return (
    <div className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium">
          {ex.exerciseName}
          <Badge variant="outline" className="text-[10px]">
            {formatStatusLabel(ex.completionStatus, locale, "workouts.completionStatus")}
          </Badge>
          {ex.isCorrected ? (
            <Badge variant="secondary" className="text-[10px]">
              {t("workouts.detail.badge.corrected")}
            </Badge>
          ) : null}
        </div>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              onSave({
                exerciseLogId: ex.id,
                actualSets: sets ? Number(sets) : null,
                actualReps: reps ? Number(reps) : null,
                actualWeight: weight ? Number(weight) : null,
                actualDurationSeconds: dur ? Number(dur) : null,
                actualDistanceMeters: dist ? Number(dist) : null,
                actualRpe: rpe ? Number(rpe) : null,
                completionStatus: "completed",
                notes: notes.trim() || null,
              })
            }
          >
            <Save className="size-3.5" /> {t("workouts.action.saveCompleted")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              onSave({
                exerciseLogId: ex.id,
                actualSets: null,
                actualReps: null,
                actualWeight: null,
                actualDurationSeconds: null,
                actualDistanceMeters: null,
                actualRpe: null,
                completionStatus: "skipped",
                notes: notes.trim() || null,
              })
            }
          >
            {t("workouts.action.skip")}
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
        <Input
          type="number"
          dir="ltr"
          placeholder={t("workouts.detail.placeholder.sets")}
          value={sets}
          onChange={(e) => setSets(e.target.value)}
        />
        <Input
          type="number"
          dir="ltr"
          placeholder={t("workouts.detail.placeholder.reps")}
          value={reps}
          onChange={(e) => setReps(e.target.value)}
        />
        <Input
          type="number"
          dir="ltr"
          placeholder={t("workouts.detail.placeholder.weight")}
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
        />
        <Input
          type="number"
          dir="ltr"
          placeholder={t("workouts.detail.placeholder.duration")}
          value={dur}
          onChange={(e) => setDur(e.target.value)}
        />
        <Input
          type="number"
          dir="ltr"
          placeholder={t("workouts.detail.placeholder.distance")}
          value={dist}
          onChange={(e) => setDist(e.target.value)}
        />
        <Input
          type="number"
          dir="ltr"
          placeholder={t("workouts.detail.placeholder.rpe")}
          value={rpe}
          onChange={(e) => setRpe(e.target.value)}
        />
      </div>
      <Input
        placeholder={t("workouts.detail.placeholder.exerciseNotes")}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
    </div>
  );
}

function WorkoutDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("workouts.detail.pageTitle");

  const { workoutId } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["workouts", "detail", workoutId],
    queryFn: () => getWorkoutDetailFn({ data: { workoutId } }),
  });

  const [reviewComments, setReviewComments] = useState("");
  const [memberNotes, setMemberNotes] = useState("");

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["workouts"] });

  const logMut = useMutation({
    mutationFn: (payload: {
      exerciseLogId: string;
      actualSets: number | null;
      actualReps: number | null;
      actualWeight: number | null;
      actualDurationSeconds: number | null;
      actualDistanceMeters: number | null;
      actualRpe: number | null;
      completionStatus: "pending" | "completed" | "partial" | "skipped";
      notes: string | null;
    }) => logExerciseResultFn({ data: payload }),
    onSuccess: () => {
      toast.success(t("workouts.detail.toast.exerciseSaved"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const completeMut = useMutation({
    mutationFn: () =>
      completeWorkoutFn({ data: { workoutId, memberNotes: memberNotes.trim() || null } }),
    onSuccess: () => {
      toast.success(t("workouts.detail.toast.completed"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const reviewMut = useMutation({
    mutationFn: (status: "reviewed" | "needs_attention") =>
      reviewWorkoutFn({
        data: { workoutId, reviewStatus: status, comments: reviewComments.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success(t("workouts.detail.toast.reviewSaved"));
      setReviewComments("");
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const w = q.data;

  return (
    <ProtectedRoute permission="training_programs.workouts.view" screenCode="SCR-WRK-02">
      <div className="space-y-6">
        <PageHeader
          title={
            w
              ? t("workouts.detail.titleWithDate", {
                  session: w.sessionName,
                  date: formatLocaleDate(w.scheduledDate, locale),
                })
              : t("workouts.detail.defaultTitle")
          }
          description={w ? `${w.memberName} · ${w.programName}` : t("common.loading")}
          actions={
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/workouts">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> {t("workouts.action.back")}
                </Link>
              </Button>
              {w && w.status !== "completed" ? (
                <Button
                  size="sm"
                  disabled={completeMut.isPending}
                  onClick={() => completeMut.mutate()}
                >
                  <CheckCircle2 className="size-4" /> {t("workouts.action.complete")}
                </Button>
              ) : null}
            </div>
          }
        />

        {w ? (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-2">
              <Badge>
                {t("workouts.detail.badge.workout", {
                  status: formatStatusLabel(w.status, locale, "workouts.status"),
                })}
              </Badge>
              <Badge variant={w.reviewStatus === "needs_attention" ? "destructive" : "secondary"}>
                {t("workouts.detail.badge.review", {
                  status: formatStatusLabel(w.reviewStatus, locale, "workouts.reviewStatus"),
                })}
              </Badge>
              <Badge variant="outline">
                {t("workouts.detail.badge.source", {
                  source: formatStatusLabel(w.loggingSource, locale, "workouts.source"),
                })}
              </Badge>
            </div>

            <div className="space-y-3">
              {w.exercises.map((ex) => (
                <ExerciseLogCard
                  key={ex.id}
                  ex={ex}
                  busy={logMut.isPending}
                  onSave={(payload) => logMut.mutate(payload)}
                />
              ))}
            </div>

            {w.status !== "completed" ? (
              <Card>
                <CardContent className="space-y-2 pt-6">
                  <Label>{t("workouts.detail.sessionNotesLabel")}</Label>
                  <Textarea
                    value={memberNotes}
                    onChange={(e) => setMemberNotes(e.target.value)}
                    placeholder={t("workouts.detail.sessionNotesPlaceholder")}
                  />
                </CardContent>
              </Card>
            ) : null}

            <PermissionGuard permission="training_programs.workouts.review">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("workouts.detail.review.title")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Textarea
                    placeholder={t("workouts.detail.review.placeholder")}
                    value={reviewComments}
                    onChange={(e) => setReviewComments(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button
                      disabled={reviewMut.isPending}
                      onClick={() => reviewMut.mutate("reviewed")}
                    >
                      <CheckCircle2 className="size-4" /> {t("workouts.action.markReviewed")}
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={reviewMut.isPending}
                      onClick={() => reviewMut.mutate("needs_attention")}
                    >
                      <AlertCircle className="size-4" /> {t("workouts.action.needsAttention")}
                    </Button>
                  </div>
                  {w.reviews.length > 0 ? (
                    <div className="space-y-2 border-t pt-3">
                      {w.reviews.map((r) => (
                        <div key={r.id} className="rounded border p-2 text-xs">
                          <div className="flex justify-between font-medium">
                            <span>
                              {formatStatusLabel(r.reviewStatus, locale, "workouts.reviewStatus")}
                            </span>
                            <span className="text-muted-foreground" dir="ltr">
                              {formatLocaleDateTime(r.reviewedAt, locale)}
                            </span>
                          </div>
                          {r.comments ? <p className="mt-1">{r.comments}</p> : null}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </PermissionGuard>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
