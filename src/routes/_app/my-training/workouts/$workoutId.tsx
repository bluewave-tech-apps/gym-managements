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
import { getErrorMessage } from "@/lib/errors";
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
  const { workoutId } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["workouts", "detail", workoutId],
    queryFn: () => getWorkoutDetailFn({ data: { workoutId } }),
  });
  const [notes, setNotes] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { sets: string; reps: string; weight: string; dur: string }>>({});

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
      toast.success("Logged!");
      void qc.invalidateQueries({ queryKey: ["workouts", "detail", workoutId] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const completeMut = useMutation({
    mutationFn: () => completeWorkoutFn({ data: { workoutId, memberNotes: notes.trim() || null } }),
    onSuccess: () => {
      toast.success("Workout completed!");
      void qc.invalidateQueries({ queryKey: ["workouts"] });
      void qc.invalidateQueries({ queryKey: ["my_training"] });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const w = q.data;

  return (
    <ProtectedRoute permission="training_programs.workouts.log_own" screenCode="SCR-MYT-03">
      <div className="space-y-4">
        <PageHeader
          title={w?.sessionName ?? "Log Workout"}
          description={w ? `${w.programName} · ${w.scheduledDate}` : "Loading..."}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training">
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back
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
                  <Badge variant="outline" className="capitalize">
                    {ex.completionStatus}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Input type="number" placeholder="Sets" value={d.sets} onChange={(e) => update("sets", e.target.value)} />
                  <Input type="number" placeholder="Reps" value={d.reps} onChange={(e) => update("reps", e.target.value)} />
                  <Input type="number" placeholder="Weight" value={d.weight} onChange={(e) => update("weight", e.target.value)} />
                  <Input type="number" placeholder="Sec" value={d.dur} onChange={(e) => update("dur", e.target.value)} />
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
                    Mark Done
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
                    Skip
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
                placeholder="Notes about today's workout..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <Button className="w-full" disabled={completeMut.isPending} onClick={() => completeMut.mutate()}>
                <CheckCircle2 className="size-4" /> Finish & Complete Workout
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
