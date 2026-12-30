import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { List, Plus } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScheduleCalendarView } from "@/features/scheduling/components/schedule-calendar-view";
import { classKeys, facilityKeys, schedulingKeys, trainerKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { listClassesFn } from "@/server/functions/classes";
import { listFacilitiesFn } from "@/server/functions/facilities";
import { listTrainersDetailedFn } from "@/server/functions/trainers-admin";
import { listClassSessionsFn } from "@/server/functions/class-sessions";
import { useI18n } from "@/lib/i18n";
import { useDocumentTitle } from "@/hooks/use-document-title";

export const Route = createFileRoute("/_app/scheduling/")({
  head: () => ({ meta: [{ title: `Schedule Calendar · ${APP_NAME}` }] }),
  component: ScheduleCalendarPage,
});

function ScheduleCalendarPage() {
  const { t } = useI18n();
  useDocumentTitle("scheduling.title");
  const [mode, setMode] = React.useState<"day" | "week" | "month">("week");
  const [anchorDate, setAnchorDate] = React.useState(() => new Date());
  const [branchId, setBranchId] = React.useState("all");
  const [classId, setClassId] = React.useState("all");
  const [trainerId, setTrainerId] = React.useState("all");
  const [facilityId, setFacilityId] = React.useState("all");
  const [status, setStatus] = React.useState("all");

  const rangeFrom = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), anchorDate.getUTCDate() - 35)).toISOString().slice(0, 10);
  const rangeTo = new Date(Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), anchorDate.getUTCDate() + 45)).toISOString().slice(0, 10);

  const branchesQ = useQuery({ queryKey: ["branches", "list"], queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }) });
  const classesQ = useQuery({ queryKey: classKeys.list(), queryFn: () => listClassesFn({ data: {} }) });
  const trainersQ = useQuery({ queryKey: trainerKeys.list(), queryFn: () => listTrainersDetailedFn({ data: {} }) });
  const facilitiesQ = useQuery({ queryKey: facilityKeys.list(), queryFn: () => listFacilitiesFn({ data: {} }) });

  const sessionsQ = useQuery({
    queryKey: schedulingKeys.sessions.list({ mode, rangeFrom, rangeTo, branchId, classId, trainerId, facilityId, status }),
    queryFn: () =>
      listClassSessionsFn({
        data: {
          branchId: branchId === "all" ? null : branchId,
          classId: classId === "all" ? null : classId,
          trainerId: trainerId === "all" ? null : trainerId,
          facilityId: facilityId === "all" ? null : facilityId,
          status: status === "all" ? null : (status as "draft" | "scheduled" | "in_progress" | "completed" | "cancelled"),
          dateFrom: rangeFrom,
          dateTo: rangeTo,
          page: 1,
          pageSize: 200,
        },
      }),
  });

  if (sessionsQ.isError) return <ErrorState error={sessionsQ.error} onRetry={() => void sessionsQ.refetch()} />;

  return (
    <ProtectedRoute permission="class_scheduling.view" screenCode="SCR-SCH-01">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.title")}
          description={t("scheduling.subtitle")}
          actions={
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/scheduling/list">
                  <List className="size-4" aria-hidden="true" />
                  {t("scheduling.list.title")}
                </Link>
              </Button>
              <PermissionGuard anyOf={["class_scheduling.create_series", "class_scheduling.create"]}>
                <Button asChild size="sm">
                  <Link to="/scheduling/new">
                    <Plus className="size-4" aria-hidden="true" />
                    {t("scheduling.action.newSession")}
                  </Link>
                </Button>
              </PermissionGuard>
            </div>
          }
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Select value={branchId} onValueChange={setBranchId}>
            <SelectTrigger><SelectValue placeholder={t("common.branch")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("common.allBranches")}</SelectItem>
              {(branchesQ.data?.items ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={classId} onValueChange={setClassId}>
            <SelectTrigger><SelectValue placeholder={t("scheduling.filter.class")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.filter.allClasses")}</SelectItem>
              {(classesQ.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={trainerId} onValueChange={setTrainerId}>
            <SelectTrigger><SelectValue placeholder={t("scheduling.filter.trainer")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.filter.allTrainers")}</SelectItem>
              {(trainersQ.data ?? []).map((tr) => <SelectItem key={tr.id} value={tr.id}>{tr.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={facilityId} onValueChange={setFacilityId}>
            <SelectTrigger><SelectValue placeholder={t("scheduling.filter.facility")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.filter.allFacilities")}</SelectItem>
              {(facilitiesQ.data ?? []).map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger><SelectValue placeholder={t("common.status")} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("scheduling.status.all")}</SelectItem>
              <SelectItem value="draft">{t("scheduling.status.draft")}</SelectItem>
              <SelectItem value="scheduled">{t("scheduling.status.scheduled")}</SelectItem>
              <SelectItem value="in_progress">{t("scheduling.status.in_progress")}</SelectItem>
              <SelectItem value="completed">{t("scheduling.status.completed")}</SelectItem>
              <SelectItem value="cancelled">{t("scheduling.status.cancelled")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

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
