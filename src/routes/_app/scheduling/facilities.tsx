import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScheduleCalendarView } from "@/features/scheduling/components/schedule-calendar-view";
import { facilityKeys, schedulingKeys } from "@/lib/query-keys";
import { listFacilitiesFn } from "@/server/functions/facilities";
import { listClassSessionsFn } from "@/server/functions/class-sessions";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/scheduling/facilities")({
  head: () => ({ meta: [{ title: `Facility Schedules · ${APP_NAME}` }] }),
  component: FacilityScheduleCalendarPage,
});

function FacilityScheduleCalendarPage() {
  const { t } = useI18n();
  useDocumentTitle("scheduling.facilities.title");
  const [mode, setMode] = React.useState<"day" | "week" | "month">("week");
  const [anchorDate, setAnchorDate] = React.useState(() => new Date());
  const [facilityId, setFacilityId] = React.useState("all");

  const facilitiesQ = useQuery({ queryKey: facilityKeys.list(), queryFn: () => listFacilitiesFn({ data: {} }) });
  const sessionsQ = useQuery({
    queryKey: schedulingKeys.sessions.list({ view: "facilities", facilityId }),
    queryFn: () =>
      listClassSessionsFn({
        data: { facilityId: facilityId === "all" ? null : facilityId, page: 1, pageSize: 200 },
      }),
  });

  if (sessionsQ.isError) return <ErrorState error={sessionsQ.error} onRetry={() => void sessionsQ.refetch()} />;

  return (
    <ProtectedRoute permission="class_scheduling.view" screenCode="SCR-SCH-10">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.facilities.title")}
          description={t("scheduling.facilities.subtitle")}
          actions={
            <Select value={facilityId} onValueChange={setFacilityId}>
              <SelectTrigger className="w-56"><SelectValue placeholder={t("scheduling.filter.allFacilities")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("scheduling.filter.allFacilities")}</SelectItem>
                {(facilitiesQ.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name} ({f.branchName})</SelectItem>)}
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
