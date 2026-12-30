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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import {
  getMyTrainingHomeFn,
  startOrMaterializeWorkoutFn,
} from "@/server/functions/training-workouts";

export const Route = createFileRoute("/_app/my-training/")({
  head: () => ({ meta: [{ title: `My Training · ${APP_NAME}` }] }),
  component: MyTrainingPage,
});

function MyTrainingPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("myTraining.pageTitle");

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
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <ProtectedRoute permission="training_programs.workouts.log_own" screenCode="SCR-MYT-01">
      <div className="space-y-6">
        <PageHeader
          title={t("myTraining.title")}
          description={t("myTraining.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/my-training/progress">
                <TrendingUp className="size-4" /> {t("myTraining.action.progress")}
              </Link>
            </Button>
          }
        />

        {q.data && !q.data.hasMemberProfile ? (
          <Alert>
            <AlertTitle>{t("myTraining.noProfile.title")}</AlertTitle>
            <AlertDescription>{t("myTraining.noProfile.description")}</AlertDescription>
          </Alert>
        ) : null}

        {(q.data?.missedWorkouts.length ?? 0) > 0 ? (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>
              {t("myTraining.missed.title", {
                count: formatLocaleNumber(q.data?.missedWorkouts.length ?? 0, locale),
              })}
            </AlertTitle>
            <AlertDescription>
              {t("myTraining.missed.description", {
                sessions:
                  q.data?.missedWorkouts
                    .slice(0, 3)
                    .map((m) => `${m.sessionName} (${formatLocaleDate(m.scheduledDate, locale)})`)
                    .join(", ") ?? "",
              })}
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
                  <Badge>{formatStatusLabel(p.status, locale, "assignments.status")}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="text-muted-foreground text-xs" dir="ltr">
                  {formatLocaleDate(p.startDate, locale)} →{" "}
                  {formatLocaleDate(p.plannedEndDate, locale)}
                </div>
                <div className="space-y-1.5">
                  {p.weeks
                    .flatMap((w) => w.sessions.filter((s) => !s.isRestDay))
                    .slice(0, 4)
                    .map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between rounded border px-2.5 py-1.5"
                      >
                        <span>
                          {t("myTraining.dayTitle", {
                            day: formatLocaleNumber(s.dayNumber, locale),
                            name: s.name,
                          })}
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={startMut.isPending}
                          onClick={() =>
                            startMut.mutate({ assignmentId: p.id, snapshotSessionId: s.id })
                          }
                        >
                          <Play className="size-3.5 rtl:rotate-180" /> {t("myTraining.action.start")}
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
              <CardTitle className="text-base">{t("myTraining.recentWorkouts")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {q.data?.recentWorkouts.map((w) => (
                <Link
                  key={w.id}
                  to="/my-training/workouts/$workoutId"
                  params={{ workoutId: w.id }}
                  className="hover:bg-muted/40 flex items-center justify-between rounded border p-2.5"
                >
                  <div>
                    <div className="font-medium">{w.sessionName}</div>
                    <div className="text-muted-foreground text-xs" dir="ltr">
                      {formatLocaleDate(w.scheduledDate, locale)}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <Badge variant="outline">
                      {formatStatusLabel(w.status, locale, "workouts.status")}
                    </Badge>
                    <Badge variant="secondary">
                      {formatStatusLabel(w.reviewStatus, locale, "workouts.reviewStatus")}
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
