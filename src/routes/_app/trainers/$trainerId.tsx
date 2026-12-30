import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { DataTable } from "@/components/shared/data-table";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { programKeys, trainerKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { listTrainingProgramsFn } from "@/server/functions/training-programs";
import {
  addTrainerAvailabilityFn,
  addTrainerBranchFn,
  addTrainerQualificationFn,
  getTrainerDetailsFn,
} from "@/server/functions/trainers-admin";

export const Route = createFileRoute("/_app/trainers/$trainerId")({
  head: () => ({ meta: [{ title: `Trainer Details · ${APP_NAME}` }] }),
  component: TrainerDetailPage,
});

const DAY_INDICES = [0, 1, 2, 3, 4, 5, 6] as const;

function TrainerDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("trainers.detail.pageTitle");

  const { trainerId } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: trainerKeys.detail(trainerId),
    queryFn: () => getTrainerDetailsFn({ data: { trainerId } }),
  });
  const branchesQ = useQuery({
    queryKey: ["branches", "list"],
    queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }),
  });
  const programsQ = useQuery({
    queryKey: programKeys.list(),
    queryFn: () => listTrainingProgramsFn({ data: {} }),
  });

  const [branchId, setBranchId] = React.useState("");
  const [programId, setProgramId] = React.useState("");
  const [avType, setAvType] = React.useState<"available" | "unavailable">("available");
  const [avDay, setAvDay] = React.useState("0");
  const [avStart, setAvStart] = React.useState("09:00");
  const [avEnd, setAvEnd] = React.useState("17:00");

  const addBrM = useMutation({
    mutationFn: addTrainerBranchFn,
    onSuccess: async () => {
      toast.success(t("trainers.detail.toast.branchAssigned"));
      await qc.invalidateQueries({ queryKey: trainerKeys.detail(trainerId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });
  const addQualM = useMutation({
    mutationFn: addTrainerQualificationFn,
    onSuccess: async () => {
      toast.success(t("trainers.detail.toast.qualificationAdded"));
      await qc.invalidateQueries({ queryKey: trainerKeys.detail(trainerId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });
  const addAvM = useMutation({
    mutationFn: addTrainerAvailabilityFn,
    onSuccess: async () => {
      toast.success(t("trainers.detail.toast.availabilityAdded"));
      await qc.invalidateQueries({ queryKey: trainerKeys.detail(trainerId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const trainer = q.data;

  return (
    <ProtectedRoute permission="trainers.view" screenCode="SCR-TRN-03">
      <div className="space-y-6">
        <PageHeader
          title={trainer?.name ?? t("trainers.detail.defaultTitle")}
          description={
            trainer
              ? `${trainer.specialization ?? t("trainers.detail.generalSpecialization")} · ${formatStatusLabel(trainer.status, locale, "trainers.status")}`
              : ""
          }
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("trainers.detail.branchesTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(trainer?.branches ?? []).map((b) => (
                  <Badge key={b.id} variant={b.isPrimary ? "default" : "outline"}>
                    {b.branchName}
                    {b.isPrimary ? ` ${t("trainers.detail.primarySuffix")}` : ""}
                  </Badge>
                ))}
              </div>
              <PermissionGuard permission="trainers.assign_branch">
                <div className="flex gap-2">
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger className="flex-1">
                      <SelectValue placeholder={t("trainers.detail.assignBranchPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(branchesQ.data?.items ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    disabled={!branchId || addBrM.isPending}
                    onClick={() =>
                      addBrM.mutate({ data: { trainerId, branchId, isPrimary: false } })
                    }
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    {t("trainers.action.add")}
                  </Button>
                </div>
              </PermissionGuard>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("trainers.detail.qualificationsTitle")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(trainer?.qualifications ?? []).map((qu) => (
                  <Badge key={qu.id} variant="outline">
                    {qu.programName}
                  </Badge>
                ))}
              </div>
              <PermissionGuard permission="training_programs.assign_trainers">
                <div className="flex gap-2">
                  <Select value={programId} onValueChange={setProgramId}>
                    <SelectTrigger className="flex-1">
                      <SelectValue
                        placeholder={t("trainers.detail.addQualificationPlaceholder")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {(programsQ.data ?? []).map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    disabled={!programId || addQualM.isPending}
                    onClick={() => addQualM.mutate({ data: { trainerId, programId } })}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    {t("trainers.action.add")}
                  </Button>
                </div>
              </PermissionGuard>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("trainers.detail.availabilityTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <PermissionGuard permission="trainers.manage_availability">
              <form
                className="grid grid-cols-1 items-end gap-3 md:grid-cols-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  addAvM.mutate({
                    data: {
                      trainerId,
                      dayOfWeek: Number(avDay),
                      startTime: avStart,
                      endTime: avEnd,
                      availabilityType: avType,
                    },
                  });
                }}
              >
                <div className="space-y-1">
                  <Label>{t("trainers.detail.field.day")}</Label>
                  <Select value={avDay} onValueChange={setAvDay}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DAY_INDICES.map((idx) => (
                        <SelectItem key={idx} value={String(idx)}>
                          {t(`trainers.day.${idx}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("trainers.detail.field.type")}</Label>
                  <Select value={avType} onValueChange={(v) => setAvType(v as typeof avType)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="available">
                        {t("trainers.availability.available")}
                      </SelectItem>
                      <SelectItem value="unavailable">
                        {t("trainers.availability.unavailable")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("trainers.detail.field.start")}</Label>
                  <Input
                    type="time"
                    dir="ltr"
                    value={avStart}
                    onChange={(e) => setAvStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("trainers.detail.field.end")}</Label>
                  <Input
                    type="time"
                    dir="ltr"
                    value={avEnd}
                    onChange={(e) => setAvEnd(e.target.value)}
                  />
                </div>
                <Button type="submit" disabled={addAvM.isPending}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t("trainers.action.add")}
                </Button>
              </form>
            </PermissionGuard>
            <DataTable
              data={trainer?.availabilities ?? []}
              isLoading={q.isPending}
              emptyMessage={t("trainers.detail.availabilityEmpty")}
              columns={[
                {
                  id: "when",
                  header: t("trainers.detail.table.dayDate"),
                  cell: ({ row }) =>
                    row.original.specificDate ? (
                      <span dir="ltr">{formatLocaleDate(row.original.specificDate, locale)}</span>
                    ) : row.original.dayOfWeek !== null ? (
                      t(`trainers.day.${row.original.dayOfWeek}`)
                    ) : (
                      "—"
                    ),
                },
                {
                  accessorKey: "availabilityType",
                  header: t("trainers.detail.table.type"),
                  cell: ({ row }) => (
                    <Badge
                      variant={
                        row.original.availabilityType === "available" ? "default" : "destructive"
                      }
                    >
                      {formatStatusLabel(
                        row.original.availabilityType,
                        locale,
                        "trainers.availability",
                      )}
                    </Badge>
                  ),
                },
                {
                  id: "window",
                  header: t("trainers.detail.table.window"),
                  cell: ({ row }) => (
                    <span dir="ltr">
                      {row.original.startTime}–{row.original.endTime}
                    </span>
                  ),
                },
              ]}
            />
          </CardContent>
        </Card>

        <PermissionGuard permission="training_programs.assignments.view">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-base">
                <span>{t("trainers.detail.assignmentsTitle")}</span>
                <Button asChild size="sm" variant="outline">
                  <Link to="/program-assignments">{t("trainers.action.viewAssignments")}</Link>
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-muted-foreground text-sm">
              {t("trainers.detail.assignmentsDescription")}
            </CardContent>
          </Card>
        </PermissionGuard>
      </div>
    </ProtectedRoute>
  );
}
