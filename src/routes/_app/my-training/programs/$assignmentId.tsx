import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Play } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getErrorMessage } from "@/lib/errors";
import { assignmentKeys } from "@/lib/query-keys";
import { getProgramAssignmentFn } from "@/server/functions/training-assignments";
import { startOrMaterializeWorkoutFn } from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/my-training/programs/$assignmentId")({
  head: () => ({ meta: [{ title: `My Program · ${APP_NAME}` }] }),
  component: MyProgramDetailPage,
});

function MyProgramDetailPage() {
  const { assignmentId } = Route.useParams();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: assignmentKeys.detail(assignmentId),
    queryFn: () => getProgramAssignmentFn({ data: { assignmentId } }),
  });

  const startMut = useMutation({
    mutationFn: (snapshotSessionId: string) =>
      startOrMaterializeWorkoutFn({ data: { assignmentId, snapshotSessionId } }),
    onSuccess: (res) =>
      void navigate({ to: "/my-training/workouts/$workoutId", params: { workoutId: res.id } }),
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const p = q.data;

  return (
    <ProtectedRoute permission="training_programs.workouts.log_own" screenCode="SCR-MYT-02">
      <div className="space-y-6">
        <PageHeader
          title={p?.programName ?? "My Program"}
          description={p ? `${p.startDate} → ${p.plannedEndDate}` : "Loading..."}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training">
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back
              </Link>
            </Button>
          }
        />
        {(p?.weeks ?? []).map((w) => (
          <Card key={w.id}>
            <CardHeader>
              <CardTitle className="text-base">
                Week {w.weekNumber}: {w.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {w.sessions.map((s) => (
                <div key={s.id} className="space-y-2 rounded-md border p-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">
                      Day {s.dayNumber}: {s.name}
                    </span>
                    {!s.isRestDay ? (
                      <Button
                        size="sm"
                        disabled={startMut.isPending}
                        onClick={() => startMut.mutate(s.id)}
                      >
                        <Play className="size-3.5" /> Start
                      </Button>
                    ) : (
                      <Badge variant="secondary">Rest</Badge>
                    )}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {s.exercises.map((e) => e.exerciseName).join(" · ") || "—"}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </ProtectedRoute>
  );
}
