import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getTrainingDashboardKpisFn } from "@/server/functions/training-progress";

export const Route = createFileRoute("/_app/training-programs/dashboard")({
  head: () => ({ meta: [{ title: `Training Dashboard · ${APP_NAME}` }] }),
  component: TrainingDashboardPage,
});

function TrainingDashboardPage() {
  const q = useQuery({
    queryKey: ["training_programs", "dashboard"],
    queryFn: () => getTrainingDashboardKpisFn({ data: {} }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const k = q.data;

  const cards = [
    { label: "Total Programs", value: k?.totalPrograms ?? 0 },
    { label: "Published Programs", value: k?.publishedPrograms ?? 0 },
    { label: "Draft Programs", value: k?.draftPrograms ?? 0 },
    { label: "Active Member Programs", value: k?.activeMemberPrograms ?? 0 },
    { label: "Scheduled Programs", value: k?.scheduledPrograms ?? 0 },
    { label: "Paused Programs", value: k?.pausedPrograms ?? 0 },
    { label: "Completed Programs", value: k?.completedPrograms ?? 0 },
    { label: "Pending Assessments", value: k?.pendingAssessments ?? 0 },
    { label: "Pending Trainer Reviews", value: k?.pendingReviews ?? 0 },
    { label: "Active Trainers", value: k?.activeTrainers ?? 0 },
    { label: "Completed Workouts (30d)", value: k?.completedWorkouts30d ?? 0 },
  ];

  return (
    <ProtectedRoute
      anyOf={["training_programs.programs.view", "training_programs.view", "training_programs.reports.view"]}
      screenCode="SCR-PRG-04"
    >
      <div className="space-y-6">
        <PageHeader
          title="Training Programs Dashboard"
          description="Live operational KPIs across templates, assessments, assignments, workouts, and trainer reviews."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/exercises">Exercises</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/assessments">Assessments</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/program-assignments">Assignments</Link>
              </Button>
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => (
            <Card key={c.label}>
              <CardContent className="pt-4">
                <div className="text-muted-foreground text-xs">{c.label}</div>
                <div className="mt-1 text-2xl font-bold">{c.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Member Programs by Status</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={k?.statusBreakdown ?? []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="status" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="var(--color-chart-2, #16a34a)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
