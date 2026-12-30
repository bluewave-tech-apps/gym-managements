import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleNumber, getLocalizedErrorMessage } from "@/lib/i18n/index";
import { facilityKeys, schedulingKeys } from "@/lib/query-keys";
import { listFacilitiesFn } from "@/server/functions/facilities";
import { getClassSessionFn, updateClassSessionFn } from "@/server/functions/class-sessions";

export const Route = createFileRoute("/_app/scheduling/$sessionId_/edit")({
  head: () => ({ meta: [{ title: `Edit Session · ${APP_NAME}` }] }),
  component: EditSessionPage,
});

function EditSessionPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.edit.title");
  const { sessionId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: schedulingKeys.sessions.detail(sessionId),
    queryFn: () => getClassSessionFn({ data: { sessionId } }),
  });
  const facilitiesQ = useQuery({
    queryKey: facilityKeys.list(q.data?.branch.id ?? null),
    queryFn: () => listFacilitiesFn({ data: { branchId: q.data?.branch.id ?? null } }),
    enabled: Boolean(q.data?.branch.id),
  });

  const [scope, setScope] = React.useState<"this_session_only" | "this_and_future" | "all_future_unexecuted" | "entire_schedule">("this_session_only");
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("");
  const [duration, setDuration] = React.useState(60);
  const [facilityId, setFacilityId] = React.useState("none");
  const [capacity, setCapacity] = React.useState(20);
  const [notes, setNotes] = React.useState("");
  const [reason, setReason] = React.useState("");

  React.useEffect(() => {
    if (!q.data) return;
    setDate(q.data.localStartDate);
    setTime(q.data.localStartTime);
    setDuration(q.data.durationMinutes ?? 60);
    setFacilityId(q.data.facility?.id ?? "none");
    setCapacity(q.data.capacity);
    setNotes(q.data.notes ?? "");
  }, [q.data]);

  const updateM = useMutation({
    mutationFn: updateClassSessionFn,
    onSuccess: async (res) => {
      toast.success(
        t("scheduling.edit.toastUpdated", {
          count: formatLocaleNumber(res.updatedCount, locale),
        }),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
      await navigate({ to: "/scheduling/$sessionId", params: { sessionId } });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const isSeries = Boolean(q.data?.series);

  return (
    <ProtectedRoute anyOf={["class_scheduling.update_session", "class_scheduling.update"]} screenCode="SCR-SCH-06">
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader
          title={t("scheduling.edit.title")}
          description={t("scheduling.edit.subtitle")}
        />
        <Card>
          <CardContent className="pt-6">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                updateM.mutate({
                  data: {
                    sessionId,
                    changeScope: isSeries ? scope : "this_session_only",
                    sessionDate: scope === "this_session_only" ? date : undefined,
                    localStartTime: time,
                    durationMinutes: duration,
                    facilityId: facilityId === "none" ? null : facilityId,
                    capacity,
                    notes: notes || null,
                    reason,
                  },
                });
              }}
            >
              {isSeries && (
                <div className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
                  <Label>{t("scheduling.edit.modificationScope")}</Label>
                  <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="this_session_only">{t("scheduling.scope.this_session_only")}</SelectItem>
                      <SelectItem value="this_and_future">{t("scheduling.scope.this_and_future")}</SelectItem>
                      <SelectItem value="all_future_unexecuted">{t("scheduling.scope.all_future_unexecuted")}</SelectItem>
                      <SelectItem value="entire_schedule">{t("scheduling.scope.entire_schedule")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>{t("scheduling.edit.date")}</Label>
                  <Input type="date" disabled={scope !== "this_session_only"} value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("scheduling.edit.localStartTime")}</Label>
                  <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>{t("scheduling.edit.durationMin")}</Label>
                  <Input type="number" min={5} max={480} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>{t("scheduling.edit.facility")}</Label>
                  <Select value={facilityId} onValueChange={setFacilityId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("scheduling.edit.noFacility")}</SelectItem>
                      {(facilitiesQ.data ?? []).map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {t("scheduling.edit.facilityOption", {
                            name: f.name,
                            capacity: formatLocaleNumber(f.capacity, locale),
                          })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>{t("scheduling.edit.capacity")}</Label>
                  <Input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>{t("scheduling.edit.notes")}</Label>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>{t("scheduling.edit.reasonLabel")}</Label>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("scheduling.edit.reasonPlaceholder")} required />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => void navigate({ to: "/scheduling/$sessionId", params: { sessionId } })}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={updateM.isPending || reason.trim().length < 2}>
                  {t("common.save")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
