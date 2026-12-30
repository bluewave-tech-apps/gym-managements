import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScheduleCalendarView } from "@/features/scheduling/components/schedule-calendar-view";
import { schedulingKeys, trainerKeys } from "@/lib/query-keys";
import { listTrainersDetailedFn } from "@/server/functions/trainers-admin";
import { listClassSessionsFn } from "@/server/functions/class-sessions";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/scheduling/trainers")({
  head: () => ({ meta: [{ title: `Trainer Schedules · ${APP_NAME}` }] }),
  component: TrainerScheduleCalendarPage,
});

function TrainerScheduleCalendarPage() {
  const { t } = useI18n();
  useDocumentTitle("scheduling.trainers.title");
  const [mode, setMode] = React.useState<"day" | "week" | "month">("week");
  const [anchorDate, setAnchorDate] = React.useState(() => new Date());
  const [trainerId, setTrainerId] = React.useState("all");

  const trainersQ = useQuery({ queryKey: trainerKeys.list(), queryFn: () => listTrainersDetailedFn({ data: {} }) });
  const sessionsQ = useQuery({
    queryKey: schedulingKeys.sessions.list({ view: "trainers", trainerId }),
    queryFn: () =>
      listClassSessionsFn({
        data: { trainerId: trainerId === "all" ? null : trainerId, page: 1, pageSize: 200 },
      }),
  });

  if (sessionsQ.isError) return <ErrorState error={sessionsQ.error} onRetry={() => void sessionsQ.refetch()} />;

  return (
    <ProtectedRoute permission="class_scheduling.view" screenCode="SCR-SCH-09">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.trainers.title")}
          description={t("scheduling.trainers.subtitle")}
          actions={
            <Select value={trainerId} onValueChange={setTrainerId}>
              <SelectTrigger className="w-56"><SelectValue placeholder={t("scheduling.filter.allTrainers")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("scheduling.filter.allTrainers")}</SelectItem>
                {(trainersQ.data ?? []).map((tr) => <SelectItem key={tr.id} value={tr.id}>{tr.name}</SelectItem>)}
              </SelectContent>
            </Select>
          }
        />
        <ScheduleCalendarView
          sessions={sessionsQ.data?.items ?? []}
          mode={mode}
          anchorDate={anchorDate}
          onModeChange={setMode}
          onAnchorDateChange={setAnchorDate}
          isLoading={sessionsQ.isPending}
        />
      </div>
    </ProtectedRoute>
  );
}
