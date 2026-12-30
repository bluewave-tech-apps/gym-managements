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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { getTrainingDashboardKpisFn } from "@/server/functions/training-progress";

export const Route = createFileRoute("/_app/training-programs/dashboard")({
  head: () => ({ meta: [{ title: `Training Dashboard · ${APP_NAME}` }] }),
  component: TrainingDashboardPage,
});

function TrainingDashboardPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.dashboard.pageTitle");

  const q = useQuery({
    queryKey: ["training_programs", "dashboard"],
    queryFn: () => getTrainingDashboardKpisFn({ data: {} }),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const k = q.data;

  const cards = [
    { key: "totalPrograms", label: t("training.dashboard.kpi.totalPrograms"), value: k?.totalPrograms ?? 0 },
    { key: "publishedPrograms", label: t("training.dashboard.kpi.publishedPrograms"), value: k?.publishedPrograms ?? 0 },
    { key: "draftPrograms", label: t("training.dashboard.kpi.draftPrograms"), value: k?.draftPrograms ?? 0 },
    { key: "activeMemberPrograms", label: t("training.dashboard.kpi.activeMemberPrograms"), value: k?.activeMemberPrograms ?? 0 },
    { key: "scheduledPrograms", label: t("training.dashboard.kpi.scheduledPrograms"), value: k?.scheduledPrograms ?? 0 },
    { key: "pausedPrograms", label: t("training.dashboard.kpi.pausedPrograms"), value: k?.pausedPrograms ?? 0 },
    { key: "completedPrograms", label: t("training.dashboard.kpi.completedPrograms"), value: k?.completedPrograms ?? 0 },
    { key: "pendingAssessments", label: t("training.dashboard.kpi.pendingAssessments"), value: k?.pendingAssessments ?? 0 },
    { key: "pendingReviews", label: t("training.dashboard.kpi.pendingReviews"), value: k?.pendingReviews ?? 0 },
    { key: "activeTrainers", label: t("training.dashboard.kpi.activeTrainers"), value: k?.activeTrainers ?? 0 },
    { key: "completedWorkouts30d", label: t("training.dashboard.kpi.completedWorkouts30d"), value: k?.completedWorkouts30d ?? 0 },
  ];

  const chartData = (k?.statusBreakdown ?? []).map((item) => ({
    ...item,
    statusLabel: formatStatusLabel(item.status, locale, "training.status"),
  }));

  return (
    <ProtectedRoute
      anyOf={["training_programs.programs.view", "training_programs.view", "training_programs.reports.view"]}
      screenCode="SCR-PRG-04"
    >
      <div className="space-y-6">
        <PageHeader
          title={t("training.dashboard.title")}
          description={t("training.dashboard.description")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/exercises">{t("training.dashboard.nav.exercises")}</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link to="/assessments">{t("training.dashboard.nav.assessments")}</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/program-assignments">{t("training.dashboard.nav.assignments")}</Link>
              </Button>
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => (
            <Card key={c.key}>
              <CardContent className="pt-4">
                <div className="text-muted-foreground text-xs">{c.label}</div>
                <div className="mt-1 text-2xl font-bold">{formatLocaleNumber(c.value, locale)}</div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("training.dashboard.chart.title")}</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="statusLabel" />
                <YAxis allowDecimals={false} />
                <Tooltip
                  formatter={(value) => [
                    formatLocaleNumber(Number(value), locale),
                    t("training.dashboard.chart.count"),
                  ]}
                />
                <Bar dataKey="count" fill="var(--color-chart-2, #16a34a)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
