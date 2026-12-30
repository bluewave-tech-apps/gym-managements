import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import {
  completeWorkoutFn,
  getWorkoutDetailFn,
  logExerciseResultFn,
} from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/my-training/workouts/$workoutId")({
  head: () => ({ meta: [{ title: `Log Workout · ${APP_NAME}` }] }),
  component: MyWorkoutLoggingPage,
});

function MyWorkoutLoggingPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("myTraining.workout.pageTitle");

  const { workoutId } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["workouts", "detail", workoutId],
    queryFn: () => getWorkoutDetailFn({ data: { workoutId } }),
  });
  const [notes, setNotes] = useState("");
  const [drafts, setDrafts] = useState<
    Record<string, { sets: string; reps: string; weight: string; dur: string }>
  >({});

  const logMut = useMutation({
    mutationFn: (vars: {
      exerciseLogId: string;
      actualSets?: number | null;
      actualReps?: number | null;
      actualWeight?: number | null;
      actualDurationSeconds?: number | null;
      completionStatus: "pending" | "completed" | "partial" | "skipped";
    }) => logExerciseResultFn({ data: vars }),
    onSuccess: () => {
      toast.success(t("myTraining.workout.toast.logged"));
      void qc.invalidateQueries({ queryKey: ["workouts", "detail", workoutId] });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const completeMut = useMutation({
    mutationFn: () =>
      completeWorkoutFn({ data: { workoutId, memberNotes: notes.trim() || null } }),
    onSuccess: () => {
      toast.success(t("myTraining.workout.toast.completed"));
      void qc.invalidateQueries({ queryKey: ["workouts"] });
      void qc.invalidateQueries({ queryKey: ["my_training"] });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const w = q.data;

  return (
    <ProtectedRoute permission="training_programs.workouts.log_own" screenCode="SCR-MYT-03">
      <div className="space-y-4">
        <PageHeader
          title={w?.sessionName ?? t("myTraining.workout.defaultTitle")}
          description={
            w
              ? `${w.programName} · ${formatLocaleDate(w.scheduledDate, locale)}`
              : t("common.loading")
          }
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training">
                <ArrowLeft className="size-4 rtl:rotate-180" /> {t("myTraining.action.back")}
              </Link>
            </Button>
          }
        />

        {(w?.exercises ?? []).map((ex) => {
          const d = drafts[ex.id] ?? {
            sets: String(ex.actualSets ?? ""),
            reps: String(ex.actualReps ?? ""),
            weight: String(ex.actualWeight ?? ""),
            dur: String(ex.actualDurationSeconds ?? ""),
          };
          const update = (k: keyof typeof d, v: string) =>
            setDrafts((prev) => ({ ...prev, [ex.id]: { ...d, [k]: v } }));

          return (
            <Card key={ex.id}>
              <CardContent className="space-y-3 pt-4">
                <div className="flex items-center justify-between">
                  <div className="font-medium">{ex.exerciseName}</div>
                  <Badge variant="outline">
                    {formatStatusLabel(ex.completionStatus, locale, "workouts.completionStatus")}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Input
                    type="number"
                    dir="ltr"
                    placeholder={t("myTraining.workout.placeholder.sets")}
                    value={d.sets}
                    onChange={(e) => update("sets", e.target.value)}
                  />
                  <Input
                    type="number"
                    dir="ltr"
                    placeholder={t("myTraining.workout.placeholder.reps")}
                    value={d.reps}
                    onChange={(e) => update("reps", e.target.value)}
                  />
                  <Input
                    type="number"
                    dir="ltr"
                    placeholder={t("myTraining.workout.placeholder.weight")}
                    value={d.weight}
                    onChange={(e) => update("weight", e.target.value)}
                  />
                  <Input
                    type="number"
                    dir="ltr"
                    placeholder={t("myTraining.workout.placeholder.sec")}
                    value={d.dur}
                    onChange={(e) => update("dur", e.target.value)}
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={logMut.isPending || w?.status === "completed"}
                    onClick={() =>
                      logMut.mutate({
                        exerciseLogId: ex.id,
                        actualSets: d.sets ? Number(d.sets) : null,
                        actualReps: d.reps ? Number(d.reps) : null,
                        actualWeight: d.weight ? Number(d.weight) : null,
                        actualDurationSeconds: d.dur ? Number(d.dur) : null,
                        completionStatus: "completed",
                      })
                    }
                  >
                    {t("myTraining.action.markDone")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={logMut.isPending || w?.status === "completed"}
                    onClick={() =>
                      logMut.mutate({
                        exerciseLogId: ex.id,
                        completionStatus: "skipped",
                      })
                    }
                  >
                    {t("myTraining.action.skip")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}

        {w && w.status !== "completed" ? (
          <Card>
            <CardContent className="space-y-3 pt-4">
              <Textarea
                placeholder={t("myTraining.workout.notesPlaceholder")}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <Button
                className="w-full"
                disabled={completeMut.isPending}
                onClick={() => completeMut.mutate()}
              >
                <CheckCircle2 className="size-4" /> {t("myTraining.action.finishWorkout")}
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
