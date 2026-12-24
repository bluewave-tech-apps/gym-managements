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
import { getErrorMessage } from "@/lib/errors";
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
          <Badge variant="outline" className="text-[10px] capitalize">
            {ex.completionStatus}
          </Badge>
          {ex.isCorrected ? (
            <Badge variant="secondary" className="text-[10px]">
              Corrected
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
            <Save className="size-3.5" /> Save Completed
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
            Skip
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
        <Input type="number" placeholder="Sets" value={sets} onChange={(e) => setSets(e.target.value)} />
        <Input type="number" placeholder="Reps" value={reps} onChange={(e) => setReps(e.target.value)} />
        <Input type="number" placeholder="Weight" value={weight} onChange={(e) => setWeight(e.target.value)} />
        <Input type="number" placeholder="Dur (s)" value={dur} onChange={(e) => setDur(e.target.value)} />
        <Input type="number" placeholder="Dist (m)" value={dist} onChange={(e) => setDist(e.target.value)} />
        <Input type="number" placeholder="RPE 1-10" value={rpe} onChange={(e) => setRpe(e.target.value)} />
      </div>
      <Input placeholder="Exercise notes..." value={notes} onChange={(e) => setNotes(e.target.value)} />
    </div>
  );
}

function WorkoutDetailPage() {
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
      toast.success("Exercise result saved.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const completeMut = useMutation({
    mutationFn: () =>
      completeWorkoutFn({ data: { workoutId, memberNotes: memberNotes.trim() || null } }),
    onSuccess: () => {
      toast.success("Workout completed! (Independent of trainer review)");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const reviewMut = useMutation({
    mutationFn: (status: "reviewed" | "needs_attention") =>
      reviewWorkoutFn({
        data: { workoutId, reviewStatus: status, comments: reviewComments.trim() || undefined },
      }),
    onSuccess: () => {
      toast.success("Trainer review saved.");
      setReviewComments("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const w = q.data;

  return (
    <ProtectedRoute permission="training_programs.workouts.view" screenCode="SCR-WRK-02">
      <div className="space-y-6">
        <PageHeader
          title={w ? `${w.sessionName} (${w.scheduledDate})` : "Workout Session"}
          description={w ? `${w.memberName} · ${w.programName}` : "Loading..."}
          actions={
            <div className="flex gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/workouts">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> Back
                </Link>
              </Button>
              {w && w.status !== "completed" ? (
                <Button size="sm" disabled={completeMut.isPending} onClick={() => completeMut.mutate()}>
                  <CheckCircle2 className="size-4" /> Complete Workout
                </Button>
              ) : null}
            </div>
          }
        />

        {w ? (
          <div className="space-y-6">
            <div className="flex flex-wrap gap-2">
              <Badge className="capitalize">Workout: {w.status.replace("_", " ")}</Badge>
              <Badge
                variant={w.reviewStatus === "needs_attention" ? "destructive" : "secondary"}
                className="capitalize"
              >
                Review: {w.reviewStatus.replace("_", " ")}
              </Badge>
              <Badge variant="outline" className="capitalize">
                Source: {w.loggingSource}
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
                  <Label>Session Notes</Label>
                  <Textarea
                    value={memberNotes}
                    onChange={(e) => setMemberNotes(e.target.value)}
                    placeholder="How did the session feel?"
                  />
                </CardContent>
              </Card>
            ) : null}

            <PermissionGuard permission="training_programs.workouts.review">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Trainer Review (Independent from Completion)</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <Textarea
                    placeholder="Add feedback for the member..."
                    value={reviewComments}
                    onChange={(e) => setReviewComments(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button disabled={reviewMut.isPending} onClick={() => reviewMut.mutate("reviewed")}>
                      <CheckCircle2 className="size-4" /> Mark Reviewed
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={reviewMut.isPending}
                      onClick={() => reviewMut.mutate("needs_attention")}
                    >
                      <AlertCircle className="size-4" /> Needs Attention
                    </Button>
                  </div>
                  {w.reviews.length > 0 ? (
                    <div className="space-y-2 border-t pt-3">
                      {w.reviews.map((r) => (
                        <div key={r.id} className="rounded border p-2 text-xs">
                          <div className="flex justify-between font-medium">
                            <span className="capitalize">{r.reviewStatus.replace("_", " ")}</span>
                            <span className="text-muted-foreground">
                              {r.reviewedAt.slice(0, 16).replace("T", " ")}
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
