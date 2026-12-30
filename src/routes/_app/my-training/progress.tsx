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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber } from "@/lib/i18n-utils";
import { getMemberProgressFn } from "@/server/functions/training-progress";

export const Route = createFileRoute("/_app/my-training/progress")({
  head: () => ({ meta: [{ title: `My Progress · ${APP_NAME}` }] }),
  component: MyProgressPage,
});

function MyProgressPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("myTraining.progress.pageTitle");

  const q = useQuery({
    queryKey: ["my_training", "progress"],
    queryFn: () => getMemberProgressFn({ data: {} }),
  });
  const d = q.data;

  return (
    <ProtectedRoute permission="training_programs.progress.view_own" screenCode="SCR-MYT-04">
      <div className="space-y-6">
        <PageHeader
          title={t("myTraining.progress.title")}
          description={t("myTraining.progress.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training">
                <ArrowLeft className="size-4 rtl:rotate-180" /> {t("myTraining.action.back")}
              </Link>
            </Button>
          }
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">
                {t("myTraining.progress.kpi.completed")}
              </div>
              <div className="mt-1 text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d?.completedWorkouts ?? 0, locale)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">
                {t("myTraining.progress.kpi.skipped")}
              </div>
              <div className="mt-1 text-2xl font-bold" dir="ltr">
                {formatLocaleNumber(d?.skippedWorkouts ?? 0, locale)}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <div className="text-muted-foreground text-xs">
                {t("myTraining.progress.kpi.avgRpe")}
              </div>
              <div className="mt-1 text-2xl font-bold" dir="ltr">
                {d?.avgRpe !== null && d?.avgRpe !== undefined
                  ? formatLocaleNumber(d.avgRpe, locale)
                  : "—"}
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("myTraining.progress.chart.title")}</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            {(d?.weeklyConsistency.length ?? 0) === 0 ? (
              <p className="text-muted-foreground pt-12 text-center text-sm">
                {t("myTraining.progress.chart.empty")}
              </p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d?.weeklyConsistency ?? []}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="week" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar
                    dataKey="count"
                    name={t("myTraining.progress.chart.countLabel")}
                    fill="var(--color-chart-1, #2563eb)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
