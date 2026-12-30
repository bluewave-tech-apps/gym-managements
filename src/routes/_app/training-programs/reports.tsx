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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, formatStatusLabel } from "@/lib/i18n-utils";
import { getTrainingDashboardKpisFn } from "@/server/functions/training-progress";

export const Route = createFileRoute("/_app/training-programs/reports")({
  head: () => ({ meta: [{ title: `Training Reports · ${APP_NAME}` }] }),
  component: TrainingReportsPage,
});

function TrainingReportsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.reports.pageTitle");

  const q = useQuery({
    queryKey: ["training_programs", "reports"],
    queryFn: () => getTrainingDashboardKpisFn({ data: {} }),
  });
  const k = q.data;

  const chartData = (k?.statusBreakdown ?? []).map((item) => ({
    ...item,
    statusLabel: formatStatusLabel(item.status, locale, "training.status"),
  }));

  return (
    <ProtectedRoute permission="training_programs.reports.view" screenCode="SCR-PRG-08">
      <div className="space-y-6">
        <PageHeader
          title={t("training.reports.title")}
          description={t("training.reports.description")}
        />
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">{t("training.reports.kpi.activeVsPaused")}</div>
              <div dir="ltr" className="mt-1 text-start text-xl font-bold">
                {formatLocaleNumber(k?.activeMemberPrograms ?? 0, locale)} /{" "}
                {formatLocaleNumber(k?.pausedPrograms ?? 0, locale)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">{t("training.reports.kpi.pendingReviews")}</div>
              <div className="mt-1 text-xl font-bold">
                {formatLocaleNumber(k?.pendingReviews ?? 0, locale)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">{t("training.reports.kpi.completedWorkouts30d")}</div>
              <div className="mt-1 text-xl font-bold">
                {formatLocaleNumber(k?.completedWorkouts30d ?? 0, locale)}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("training.reports.chart.title")}</CardTitle>
          </CardHeader>
          <CardContent className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="statusLabel" />
                <YAxis allowDecimals={false} />
                <Tooltip
                  formatter={(value) => [
                    formatLocaleNumber(Number(value), locale),
                    t("training.reports.chart.count"),
                  ]}
                />
                <Bar dataKey="count" fill="var(--color-chart-1, #2563eb)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
