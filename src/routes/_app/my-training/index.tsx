import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Dumbbell, Play, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getErrorMessage } from "@/lib/errors";
import {
  getMyTrainingHomeFn,
  startOrMaterializeWorkoutFn,
} from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/my-training/")({
  head: () => ({ meta: [{ title: `My Training · ${APP_NAME}` }] }),
  component: MyTrainingPage,
});

function MyTrainingPage() {
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["my_training", "home"],
    queryFn: () => getMyTrainingHomeFn({ data: {} }),
  });

  const startMut = useMutation({
    mutationFn: (vars: { assignmentId: string; snapshotSessionId: string }) =>
      startOrMaterializeWorkoutFn({ data: vars }),
    onSuccess: (res) => {
      void navigate({
        to: "/my-training/workouts/$workoutId",
        params: { workoutId: res.id },
      });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <ProtectedRoute permission="training_programs.workouts.log_own" screenCode="SCR-MYT-01">
      <div className="space-y-6">
        <PageHeader
          title="My Training"
          description="Your assigned programs, workouts, and progress."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training/progress">
                <TrendingUp className="size-4" /> My Progress
              </Link>
            </Button>
          }
        />

        {q.data && !q.data.hasMemberProfile ? (
          <Alert>
            <AlertTitle>No member profile linked</AlertTitle>
            <AlertDescription>
              Ask gym staff to link your user account to your member record to access personal
              training programs.
            </AlertDescription>
          </Alert>
        ) : null}

        {(q.data?.missedWorkouts.length ?? 0) > 0 ? (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>{q.data?.missedWorkouts.length} Missed Workout(s)</AlertTitle>
            <AlertDescription>
              You have past-due sessions without a completed log:{" "}
              {q.data?.missedWorkouts
                .slice(0, 3)
                .map((m) => `${m.sessionName} (${m.scheduledDate})`)
                .join(", ")}
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2">
          {(q.data?.programs ?? []).map((p) => (
            <Card key={p.id}>
              <CardHeader>
                <CardTitle className="flex items-center justify-between text-base">
                  <Link
                    to="/my-training/programs/$assignmentId"
                    params={{ assignmentId: p.id }}
                    className="flex items-center gap-2 hover:underline"
                  >
                    <Dumbbell className="size-4" /> {p.programName}
                  </Link>
                  <Badge className="capitalize">{p.status}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="text-muted-foreground text-xs">
                  {p.startDate} → {p.plannedEndDate}
                </div>
                <div className="space-y-1.5">
                  {p.weeks
                    .flatMap((w) => w.sessions.filter((s) => !s.isRestDay))
                    .slice(0, 4)
                    .map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded border px-2.5 py-1.5">
                        <span>
                          Day {s.dayNumber}: {s.name}
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={startMut.isPending}
                          onClick={() =>
                            startMut.mutate({ assignmentId: p.id, snapshotSessionId: s.id })
                          }
                        >
                          <Play className="size-3.5" /> Start
                        </Button>
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {(q.data?.recentWorkouts.length ?? 0) > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Workouts</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {q.data?.recentWorkouts.map((w) => (
                <Link
                  key={w.id}
                  to="/my-training/workouts/$workoutId"
                  params={{ workoutId: w.id }}
                  className="flex items-center justify-between rounded border p-2.5 hover:bg-muted/40"
                >
                  <div>
                    <div className="font-medium">{w.sessionName}</div>
                    <div className="text-muted-foreground text-xs">{w.scheduledDate}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <Badge variant="outline" className="capitalize">
                      {w.status.replace("_", " ")}
                    </Badge>
                    <Badge variant="secondary" className="capitalize">
                      {w.reviewStatus.replace("_", " ")}
                    </Badge>
                  </div>
                </Link>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
