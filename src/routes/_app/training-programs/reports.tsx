import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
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
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getTrainingDashboardKpisFn } from "@/server/functions/training-progress";

export const Route = createFileRoute("/_app/training-programs/reports")({
  head: () => ({ meta: [{ title: `Training Reports · ${APP_NAME}` }] }),
  component: TrainingReportsPage,
});

function TrainingReportsPage() {
  const q = useQuery({
    queryKey: ["training_programs", "reports"],
    queryFn: () => getTrainingDashboardKpisFn({ data: {} }),
  });
  const k = q.data;

  return (
    <ProtectedRoute permission="training_programs.reports.view" screenCode="SCR-PRG-08">
      <div className="space-y-6">
        <PageHeader
          title="Training Programs Reports"
          description="Live aggregated program status, trainer review backlog, and 30-day workout execution counts."
        />
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">Active vs Paused</div>
              <div className="mt-1 text-xl font-bold">
                {k?.activeMemberPrograms ?? 0} / {k?.pausedPrograms ?? 0}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">Pending Reviews</div>
              <div className="mt-1 text-xl font-bold">{k?.pendingReviews ?? 0}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">Completed Workouts (30d)</div>
              <div className="mt-1 text-xl font-bold">{k?.completedWorkouts30d ?? 0}</div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Program Lifecycle Distribution</CardTitle>
          </CardHeader>
          <CardContent className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={k?.statusBreakdown ?? []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="status" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="var(--color-chart-1, #2563eb)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
