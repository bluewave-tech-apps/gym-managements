import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ConflictSeverityBadge } from "@/features/scheduling/components/status-badges";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n/index";
import { classKeys, facilityKeys, schedulingKeys, trainerKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import { listClassesFn } from "@/server/functions/classes";
import { listFacilitiesFn } from "@/server/functions/facilities";
import { listTrainersDetailedFn } from "@/server/functions/trainers-admin";
import {
  createScheduleSeriesFn,
  previewScheduleValidationFn,
} from "@/server/functions/class-schedules";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/scheduling/new")({
  head: () => ({ meta: [{ title: `Create Schedule · ${APP_NAME}` }] }),
  component: CreateScheduleWizardPage,
});

const STEP_KEYS = [
  "scheduling.new.step.1",
  "scheduling.new.step.2",
  "scheduling.new.step.3",
  "scheduling.new.step.4",
  "scheduling.new.step.5",
  "scheduling.new.step.6",
  "scheduling.new.step.7",
  "scheduling.new.step.8",
] as const;

const WEEKDAY_VALUES = [0, 1, 2, 3, 4, 5, 6] as const;

function CreateScheduleWizardPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.new.title");
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = React.useState(0);

  // Preserved wizard state
  const [classId, setClassId] = React.useState("");
  const [branchId, setBranchId] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [localStartTime, setLocalStartTime] = React.useState("18:00");
  const [durationMinutes, setDurationMinutes] = React.useState(60);
  const [recurrenceType, setRecurrenceType] = React.useState<"one_time" | "daily" | "weekly" | "monthly">("weekly");
  const [recurrenceInterval, setRecurrenceInterval] = React.useState(1);
  const [weekdays, setWeekdays] = React.useState<number[]>([0, 2, 4]);
  const [monthlyMode, setMonthlyMode] = React.useState<"day_of_month" | "nth_weekday">("day_of_month");
  const [monthlyDay, setMonthlyDay] = React.useState(1);
  const [monthlyWeekPos, setMonthlyWeekPos] = React.useState<1 | 2 | 3 | 4 | -1>(1);
  const [monthlyWeekday, setMonthlyWeekday] = React.useState(1);
  const [endCondition, setEndCondition] = React.useState<"never" | "on_date" | "after_occurrences">("never");
  const [endDate, setEndDate] = React.useState("");
  const [maxOccurrences, setMaxOccurrences] = React.useState(12);
  const [primaryTrainerId, setPrimaryTrainerId] = React.useState("");
  const [assistantTrainerIds, setAssistantTrainerIds] = React.useState<string[]>([]);
  const [facilityId, setFacilityId] = React.useState<string>("none");
  const [capacity, setCapacity] = React.useState(20);
  const [notes, setNotes] = React.useState("");
  const [publishImmediately, setPublishImmediately] = React.useState(true);
  const [acknowledgeWarnings, setAcknowledgeWarnings] = React.useState(false);

  const classesQ = useQuery({ queryKey: classKeys.list(), queryFn: () => listClassesFn({ data: { status: "active" } }) });
  const branchesQ = useQuery({ queryKey: ["branches", "list"], queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }) });
  const trainersQ = useQuery({ queryKey: trainerKeys.list(), queryFn: () => listTrainersDetailedFn({ data: { status: "active" } }) });
  const facilitiesQ = useQuery({
    queryKey: facilityKeys.list(branchId || null),
    queryFn: () => listFacilitiesFn({ data: { branchId: branchId || null } }),
    enabled: Boolean(branchId),
  });

  const selectedClass = (classesQ.data ?? []).find((c) => c.id === classId) ?? null;
  const selectedBranch = (branchesQ.data?.items ?? []).find((b) => b.id === branchId) ?? null;
  const selectedFacility = (facilitiesQ.data ?? []).find((f) => f.id === facilityId) ?? null;

  const buildPayload = () => {
    const trainers: Array<{ trainerId: string; role: "lead" | "assistant" }> = [];
    if (primaryTrainerId) trainers.push({ trainerId: primaryTrainerId, role: "lead" });
    for (const aid of assistantTrainerIds) {
      if (aid !== primaryTrainerId) trainers.push({ trainerId: aid, role: "assistant" });
    }
    return {
      branchId,
      classId,
      facilityId: facilityId && facilityId !== "none" ? facilityId : null,
      title:
        title ||
        t("scheduling.new.defaultTitle", {
          name: selectedClass?.name ?? t("scheduling.new.defaultClassName"),
        }),
      startDate,
      endDate: endCondition === "on_date" && endDate ? endDate : null,
      localStartTime,
      durationMinutes,
      recurrenceType,
      recurrenceInterval,
      weekdays: recurrenceType === "weekly" ? weekdays : [],
      monthlyPattern:
        recurrenceType === "monthly"
          ? monthlyMode === "day_of_month"
            ? { mode: "day_of_month" as const, dayOfMonth: monthlyDay }
            : { mode: "nth_weekday" as const, weekPosition: monthlyWeekPos, weekday: monthlyWeekday }
          : null,
      endCondition,
      maxOccurrences: endCondition === "after_occurrences" ? maxOccurrences : null,
      defaultCapacity: capacity,
      trainers,
      notes: notes || null,
      publishImmediately,
      generateNow: true,
      acknowledgeWarnings,
    };
  };

  const validateM = useMutation({
    mutationFn: () => previewScheduleValidationFn({ data: buildPayload() }),
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const createM = useMutation({
    mutationFn: () => createScheduleSeriesFn({ data: buildPayload() }),
    onSuccess: async (res) => {
      toast.success(
        res.generation
          ? t("scheduling.new.toastCreatedWithGen", {
              count: formatLocaleNumber(res.generation.generatedCount, locale),
            })
          : t("scheduling.new.toastCreatedSeries"),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
      await navigate({ to: "/scheduling/series/$seriesId", params: { seriesId: res.id } });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const toggleDay = (d: number) =>
    setWeekdays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));

  return (
    <ProtectedRoute
      anyOf={["class_scheduling.create_series", "class_scheduling.create_session", "class_scheduling.create"]}
      screenCode="SCR-SCH-02"
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          title={t("scheduling.new.title")}
          description={t("scheduling.new.subtitle")}
        />

        <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
          {STEP_KEYS.map((key, idx) => (
            <li
              key={key}
              className={cn(
                "cursor-pointer rounded-md border px-2 py-1.5 text-center text-[11px] font-medium transition-colors",
                idx === step && "border-primary bg-primary text-primary-foreground",
                idx < step && "border-primary/40 bg-primary/10 text-primary",
                idx > step && "text-muted-foreground",
              )}
              onClick={() => setStep(idx)}
            >
              {t(key)}
            </li>
          ))}
        </ol>

        <Card>
          <CardHeader><CardTitle className="text-base">{t(STEP_KEYS[step]!)}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {step === 0 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t("scheduling.new.trainingClass")}</Label>
                  <Select
                    value={classId}
                    onValueChange={(v) => {
                      setClassId(v);
                      const c = (classesQ.data ?? []).find((x) => x.id === v);
                      if (c) {
                        setDurationMinutes(c.durationMinutes);
                        setCapacity(c.maxCapacity);
                        if (!title) setTitle(t("scheduling.new.defaultTitle", { name: c.name }));
                      }
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder={t("scheduling.new.selectClass")} /></SelectTrigger>
                    <SelectContent>
                      {(classesQ.data ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {t("scheduling.new.classOption", {
                            name: c.name,
                            category: c.categoryName,
                            duration: formatLocaleNumber(c.durationMinutes, locale),
                            capacity: formatLocaleNumber(c.maxCapacity, locale),
                          })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {selectedClass && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm space-y-1">
                    <div><strong>{t("scheduling.new.programLabel")}</strong> {selectedClass.programName}</div>
                    <div><strong>{t("scheduling.new.categoryTypeLabel")}</strong> {selectedClass.categoryName} · {selectedClass.typeName}</div>
                    <div>
                      <strong>{t("scheduling.new.defaultDurationLabel")}</strong>{" "}
                      {t("scheduling.new.minutesUnit", { count: formatLocaleNumber(selectedClass.durationMinutes, locale) })} ·{" "}
                      <strong>{t("scheduling.new.capacityLabel")}</strong>{" "}
                      <span dir="ltr">
                        {formatLocaleNumber(selectedClass.minCapacity, locale)}–{formatLocaleNumber(selectedClass.maxCapacity, locale)}
                      </span>
                    </div>
                    <div>
                      <strong>{t("scheduling.new.facilityRequiredLabel")}</strong>{" "}
                      {selectedClass.requiresFacility ? t("common.yes") : t("scheduling.new.facilityRequiredNo")}
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t("common.branch")}</Label>
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger><SelectValue placeholder={t("scheduling.new.selectBranch")} /></SelectTrigger>
                    <SelectContent>
                      {(branchesQ.data?.items ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {`${b.name} (${b.timezone})`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {selectedBranch && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm space-y-1">
                    <div><strong>{t("scheduling.new.timezoneLabel")}</strong> <span dir="ltr">{selectedBranch.timezone}</span></div>
                    <div>
                      <strong>{t("scheduling.new.statusLabel")}</strong>{" "}
                      <Badge variant="outline">
                        {formatStatusLabel(selectedBranch.status, locale, "scheduling.facilityStatus")}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t("scheduling.new.dstNote", { timezone: selectedBranch.timezone })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t("scheduling.new.seriesTitle")}</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("scheduling.new.seriesTitlePlaceholder")} />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>{t("scheduling.new.startDate")}</Label>
                    <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("scheduling.new.localStartTime")}</Label>
                    <Input type="time" value={localStartTime} onChange={(e) => setLocalStartTime(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>{t("scheduling.new.durationMinutes")}</Label>
                    <Input type="number" min={5} max={480} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>{t("scheduling.new.recurrenceType")}</Label>
                    <Select value={recurrenceType} onValueChange={(v) => setRecurrenceType(v as typeof recurrenceType)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="one_time">{t("scheduling.recurrenceType.one_time")}</SelectItem>
                        <SelectItem value="daily">{t("scheduling.recurrenceType.daily")}</SelectItem>
                        <SelectItem value="weekly">{t("scheduling.recurrenceType.weekly")}</SelectItem>
                        <SelectItem value="monthly">{t("scheduling.recurrenceType.monthly")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {recurrenceType !== "one_time" && (
                    <div className="space-y-1.5">
                      <Label>{t("scheduling.new.interval")}</Label>
                      <Input type="number" min={1} max={52} value={recurrenceInterval} onChange={(e) => setRecurrenceInterval(Number(e.target.value))} />
                    </div>
                  )}
                </div>
                {recurrenceType === "weekly" && (
                  <div className="space-y-1.5">
                    <Label>{t("scheduling.new.weekdays")}</Label>
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAY_VALUES.map((v) => (
                        <Button
                          key={v}
                          type="button"
                          size="sm"
                          variant={weekdays.includes(v) ? "default" : "outline"}
                          onClick={() => toggleDay(v)}
                        >
                          {t(`scheduling.new.weekday.${v}`)}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {recurrenceType === "monthly" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <Select value={monthlyMode} onValueChange={(v) => setMonthlyMode(v as typeof monthlyMode)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="day_of_month">{t("scheduling.new.monthly.dayOfMonth")}</SelectItem>
                        <SelectItem value="nth_weekday">{t("scheduling.new.monthly.nthWeekday")}</SelectItem>
                      </SelectContent>
                    </Select>
                    {monthlyMode === "day_of_month" ? (
                      <Input type="number" min={1} max={31} value={monthlyDay} onChange={(e) => setMonthlyDay(Number(e.target.value))} />
                    ) : (
                      <>
                        <Select value={String(monthlyWeekPos)} onValueChange={(v) => setMonthlyWeekPos(Number(v) as 1 | 2 | 3 | 4 | -1)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">{t("scheduling.new.monthly.pos.1")}</SelectItem>
                            <SelectItem value="2">{t("scheduling.new.monthly.pos.2")}</SelectItem>
                            <SelectItem value="3">{t("scheduling.new.monthly.pos.3")}</SelectItem>
                            <SelectItem value="4">{t("scheduling.new.monthly.pos.4")}</SelectItem>
                            <SelectItem value="-1">{t("scheduling.new.monthly.pos.-1")}</SelectItem>
                          </SelectContent>
                        </Select>
                        <Select value={String(monthlyWeekday)} onValueChange={(v) => setMonthlyWeekday(Number(v))}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {WEEKDAY_VALUES.map((v) => <SelectItem key={v} value={String(v)}>{t(`scheduling.new.weekday.${v}`)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </>
                    )}
                  </div>
                )}
                {recurrenceType !== "one_time" && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>{t("scheduling.new.endCondition")}</Label>
                      <Select value={endCondition} onValueChange={(v) => setEndCondition(v as typeof endCondition)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="never">{t("scheduling.new.endCondition.never")}</SelectItem>
                          <SelectItem value="on_date">{t("scheduling.new.endCondition.on_date")}</SelectItem>
                          <SelectItem value="after_occurrences">{t("scheduling.new.endCondition.after_occurrences")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {endCondition === "on_date" && (
                      <div className="space-y-1.5">
                        <Label>{t("scheduling.new.endDate")}</Label>
                        <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                      </div>
                    )}
                    {endCondition === "after_occurrences" && (
                      <div className="space-y-1.5">
                        <Label>{t("scheduling.new.maxOccurrences")}</Label>
                        <Input type="number" min={1} max={500} value={maxOccurrences} onChange={(e) => setMaxOccurrences(Number(e.target.value))} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t("scheduling.new.primaryTrainer")}</Label>
                  <Select value={primaryTrainerId} onValueChange={setPrimaryTrainerId}>
                    <SelectTrigger><SelectValue placeholder={t("scheduling.new.selectPrimaryTrainer")} /></SelectTrigger>
                    <SelectContent>
                      {(trainersQ.data ?? []).map((tr) => (
                        <SelectItem key={tr.id} value={tr.id}>
                          {tr.name} ({tr.branches.map((b) => b.branchName).join(", ") || t("scheduling.new.noBranch")})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>{t("scheduling.new.assistantTrainers")}</Label>
                  <div className="grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-2">
                    {(trainersQ.data ?? [])
                      .filter((tr) => tr.id !== primaryTrainerId)
                      .map((tr) => (
                        <label key={tr.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={assistantTrainerIds.includes(tr.id)}
                            onCheckedChange={(c) =>
                              setAssistantTrainerIds((prev) =>
                                c ? [...prev, tr.id] : prev.filter((x) => x !== tr.id),
                              )
                            }
                          />
                          <span>{tr.name}</span>
                        </label>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>
                    {t("scheduling.new.facilityRoom")}{" "}
                    {selectedClass && !selectedClass.requiresFacility ? `(${t("common.optional")})` : ""}
                  </Label>
                  <Select value={facilityId} onValueChange={setFacilityId}>
                    <SelectTrigger><SelectValue placeholder={t("scheduling.new.selectFacility")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("scheduling.new.noFacilityAssigned")}</SelectItem>
                      {(facilitiesQ.data ?? []).map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {t("scheduling.new.facilityOption", {
                            name: f.name,
                            type: f.facilityTypeName,
                            capacity: formatLocaleNumber(f.capacity, locale),
                            status: formatStatusLabel(f.status, locale, "scheduling.facilityStatus"),
                          })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {selectedFacility && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm">
                    <strong>{selectedFacility.name}</strong> ·{" "}
                    {t("scheduling.new.facilitySummaryCap", {
                      capacity: formatLocaleNumber(selectedFacility.capacity, locale),
                    })}{" "}
                    · {t("scheduling.new.statusLabel")}{" "}
                    <Badge variant="outline">
                      {formatStatusLabel(selectedFacility.status, locale, "scheduling.facilityStatus")}
                    </Badge>
                  </div>
                )}
              </div>
            )}

            {step === 5 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>{t("scheduling.new.sessionCapacity")}</Label>
                  <Input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
                  <p className="text-xs text-muted-foreground">
                    {t("scheduling.new.capacityLimits", {
                      classMax: selectedClass ? formatLocaleNumber(selectedClass.maxCapacity, locale) : "—",
                      facilityMax: selectedFacility ? formatLocaleNumber(selectedFacility.capacity, locale) : "N/A",
                    })}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("scheduling.new.operationalNotes")}</Label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("scheduling.new.operationalNotesPlaceholder")} />
                </div>
              </div>
            )}

            {step === 6 && (
              <div className="space-y-4">
                <Button type="button" onClick={() => validateM.mutate()} disabled={validateM.isPending || !classId || !branchId}>
                  {validateM.isPending ? t("scheduling.new.validatingConflicts") : t("scheduling.new.runValidation")}
                </Button>
                {validateM.data && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <Badge variant={validateM.data.hasBlocking ? "destructive" : "default"}>
                        {validateM.data.hasBlocking ? t("scheduling.new.blockingFound") : t("scheduling.new.noBlockingFound")}
                      </Badge>
                      <span>
                        {t("scheduling.new.occurrenceSummary", {
                          count: formatLocaleNumber(validateM.data.totalOccurrencesInWindow, locale),
                          start: formatLocaleDate(validateM.data.windowStart, locale),
                          end: formatLocaleDate(validateM.data.windowEnd, locale),
                          timezone: validateM.data.timezone,
                        })}
                      </span>
                    </div>
                    <div className="max-h-72 space-y-2 overflow-y-auto rounded-md border p-3">
                      {validateM.data.previews.map((p) => (
                        <div key={p.occurrenceKey} className="space-y-1 border-b pb-2 last:border-b-0">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            {p.hasBlocking ? (
                              <XCircle className="size-4 text-destructive" aria-hidden="true" />
                            ) : p.hasWarning ? (
                              <AlertTriangle className="size-4 text-amber-500" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                            )}
                            <span dir="ltr">{p.occurrenceKey}</span>
                          </div>
                          {p.conflicts.map((c, idx) => (
                            <div key={idx} className="ms-6 flex items-center gap-2 text-xs">
                              <ConflictSeverityBadge severity={c.severity} />
                              <span>{c.message}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                    {validateM.data.hasWarning && !validateM.data.hasBlocking && (
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={acknowledgeWarnings} onCheckedChange={(c) => setAcknowledgeWarnings(Boolean(c))} />
                        <span>{t("scheduling.new.acknowledgeWarnings")}</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 7 && (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-1 gap-3 rounded-md border bg-muted/30 p-4 sm:grid-cols-2">
                  <div>
                    <strong>{t("scheduling.new.review.title")}</strong>{" "}
                    {title || t("scheduling.new.defaultTitle", { name: selectedClass?.name ?? "" })}
                  </div>
                  <div><strong>{t("scheduling.new.review.class")}</strong> {selectedClass?.name ?? "—"}</div>
                  <div>
                    <strong>{t("scheduling.new.review.branch")}</strong>{" "}
                    {selectedBranch?.name ?? "—"} (<span dir="ltr">{selectedBranch?.timezone ?? "UTC"}</span>)
                  </div>
                  <div>
                    <strong>{t("scheduling.new.review.time")}</strong>{" "}
                    {t("scheduling.new.review.timeValue", {
                      date: formatLocaleDate(startDate, locale),
                      time: localStartTime,
                      duration: formatLocaleNumber(durationMinutes, locale),
                    })}
                  </div>
                  <div>
                    <strong>{t("scheduling.new.review.recurrence")}</strong>{" "}
                    {t("scheduling.new.review.recurrenceValue", {
                      type: formatStatusLabel(
                        recurrenceType === "one_time" ? "one_time_short" : recurrenceType,
                        locale,
                        "scheduling.recurrenceType",
                      ),
                      interval: formatLocaleNumber(recurrenceInterval, locale),
                    })}
                  </div>
                  <div><strong>{t("scheduling.new.review.facility")}</strong> {selectedFacility?.name ?? t("common.none")}</div>
                  <div><strong>{t("scheduling.new.review.capacity")}</strong> {formatLocaleNumber(capacity, locale)}</div>
                  <div>
                    <strong>{t("scheduling.new.review.trainers")}</strong>{" "}
                    {formatLocaleNumber(
                      primaryTrainerId ? 1 + assistantTrainerIds.length : assistantTrainerIds.length,
                      locale,
                    )}
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <Checkbox checked={publishImmediately} onCheckedChange={(c) => setPublishImmediately(Boolean(c))} />
                  <span>{t("scheduling.new.publishImmediately")}</span>
                </label>
              </div>
            )}

            <div className="flex justify-between pt-4">
              <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
                {t("common.back")}
              </Button>
              {step < STEP_KEYS.length - 1 ? (
                <Button type="button" onClick={() => setStep((s) => Math.min(STEP_KEYS.length - 1, s + 1))}>
                  {t("common.next")}
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={createM.isPending || !classId || !branchId || Boolean(validateM.data?.hasBlocking)}
                  onClick={() => createM.mutate()}
                >
                  {createM.isPending
                    ? t("scheduling.new.publishing")
                    : publishImmediately
                      ? t("scheduling.new.publishSchedule")
                      : t("scheduling.new.saveAsDraft")}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
