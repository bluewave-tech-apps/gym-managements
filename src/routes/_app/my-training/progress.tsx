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
import { ArrowLeft } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getMemberProgressFn } from "@/server/functions/training-progress";

export const Route = createFileRoute("/_app/my-training/progress")({
  head: () => ({ meta: [{ title: `My Progress · ${APP_NAME}` }] }),
  component: MyProgressPage,
});

function MyProgressPage() {
  const q = useQuery({
    queryKey: ["my_training", "progress"],
    queryFn: () => getMemberProgressFn({ data: {} }),
  });
  const d = q.data;

  return (
    <ProtectedRoute permission="training_programs.progress.view_own" screenCode="SCR-MYT-04">
      <div className="space-y-6">
        <PageHeader
          title="My Training Progress"
          description="Computed exclusively from your actual logged workout records."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training">
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back
              </Link>
            </Button>
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">Completed Workouts</div>
              <div className="mt-1 text-2xl font-bold">{d?.completedWorkouts ?? 0}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">Skipped Workouts</div>
              <div className="mt-1 text-2xl font-bold">{d?.skippedWorkouts ?? 0}</div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">Average RPE</div>
              <div className="mt-1 text-2xl font-bold">{d?.avgRpe ?? "—"}</div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Weekly Completed Workouts</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {(d?.weeklyConsistency.length ?? 0) === 0 ? (
              <p className="text-muted-foreground pt-12 text-center text-sm">
                Complete your first workout to see weekly consistency.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d?.weeklyConsistency ?? []}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="week" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="var(--color-chart-1, #2563eb)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
