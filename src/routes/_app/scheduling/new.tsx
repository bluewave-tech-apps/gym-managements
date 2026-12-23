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
import { getErrorMessage } from "@/lib/errors";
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

const STEPS = [
  "1. Class",
  "2. Branch",
  "3. Time & Recurrence",
  "4. Trainers",
  "5. Facility",
  "6. Capacity",
  "7. Validate",
  "8. Review & Publish",
] as const;

const WEEKDAYS = [
  { v: 0, label: "Sun" },
  { v: 1, label: "Mon" },
  { v: 2, label: "Tue" },
  { v: 3, label: "Wed" },
  { v: 4, label: "Thu" },
  { v: 5, label: "Fri" },
  { v: 6, label: "Sat" },
];

function CreateScheduleWizardPage() {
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
      title: title || `${selectedClass?.name ?? "Class"} Schedule`,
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
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const createM = useMutation({
    mutationFn: () => createScheduleSeriesFn({ data: buildPayload() }),
    onSuccess: async (res) => {
      toast.success(
        res.generation
          ? `Schedule created — ${res.generation.generatedCount} session(s) generated`
          : "Schedule series created",
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.all() });
      await navigate({ to: "/scheduling/series/$seriesId", params: { seriesId: res.id } });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
          title="Create Schedule Wizard"
          description="Guided 8-step workflow creating a Schedule Series and independent Class Sessions with full conflict validation."
        />

        <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
          {STEPS.map((label, idx) => (
            <li
              key={label}
              className={cn(
                "cursor-pointer rounded-md border px-2 py-1.5 text-center text-[11px] font-medium transition-colors",
                idx === step && "border-primary bg-primary text-primary-foreground",
                idx < step && "border-primary/40 bg-primary/10 text-primary",
                idx > step && "text-muted-foreground",
              )}
              onClick={() => setStep(idx)}
            >
              {label}
            </li>
          ))}
        </ol>

        <Card>
          <CardHeader><CardTitle className="text-base">{STEPS[step]}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {step === 0 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Training Class</Label>
                  <Select
                    value={classId}
                    onValueChange={(v) => {
                      setClassId(v);
                      const c = (classesQ.data ?? []).find((x) => x.id === v);
                      if (c) {
                        setDurationMinutes(c.durationMinutes);
                        setCapacity(c.maxCapacity);
                        if (!title) setTitle(`${c.name} Schedule`);
                      }
                    }}
                  >
                    <SelectTrigger><SelectValue placeholder="Select a class" /></SelectTrigger>
                    <SelectContent>
                      {(classesQ.data ?? []).map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name} ({c.categoryName} · {c.durationMinutes}m · max {c.maxCapacity})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {selectedClass && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm space-y-1">
                    <div><strong>Program:</strong> {selectedClass.programName}</div>
                    <div><strong>Category / Type:</strong> {selectedClass.categoryName} · {selectedClass.typeName}</div>
                    <div><strong>Default Duration:</strong> {selectedClass.durationMinutes} min · <strong>Capacity:</strong> {selectedClass.minCapacity}–{selectedClass.maxCapacity}</div>
                    <div><strong>Facility required:</strong> {selectedClass.requiresFacility ? "Yes" : "No (optional)"}</div>
                  </div>
                )}
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Branch</Label>
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger><SelectValue placeholder="Select branch" /></SelectTrigger>
                    <SelectContent>
                      {(branchesQ.data?.items ?? []).map((b) => (
                        <SelectItem key={b.id} value={b.id}>{b.name} ({b.timezone})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {selectedBranch && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm space-y-1">
                    <div><strong>Timezone:</strong> {selectedBranch.timezone}</div>
                    <div><strong>Status:</strong> <Badge variant="outline" className="capitalize">{selectedBranch.status}</Badge></div>
                    <div className="text-xs text-muted-foreground">Recurrence &amp; DST transitions will be evaluated in {selectedBranch.timezone}.</div>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Series Title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Evening Yoga — HQ" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Start Date</Label>
                    <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Local Start Time</Label>
                    <Input type="time" value={localStartTime} onChange={(e) => setLocalStartTime(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Duration (minutes)</Label>
                    <Input type="number" min={5} max={480} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))} />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Recurrence Type</Label>
                    <Select value={recurrenceType} onValueChange={(v) => setRecurrenceType(v as typeof recurrenceType)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="one_time">One-Time (No Recurrence)</SelectItem>
                        <SelectItem value="daily">Daily</SelectItem>
                        <SelectItem value="weekly">Weekly</SelectItem>
                        <SelectItem value="monthly">Monthly</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {recurrenceType !== "one_time" && (
                    <div className="space-y-1.5">
                      <Label>Interval</Label>
                      <Input type="number" min={1} max={52} value={recurrenceInterval} onChange={(e) => setRecurrenceInterval(Number(e.target.value))} />
                    </div>
                  )}
                </div>
                {recurrenceType === "weekly" && (
                  <div className="space-y-1.5">
                    <Label>Weekdays</Label>
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAYS.map((wd) => (
                        <Button
                          key={wd.v}
                          type="button"
                          size="sm"
                          variant={weekdays.includes(wd.v) ? "default" : "outline"}
                          onClick={() => toggleDay(wd.v)}
                        >
                          {wd.label}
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
                        <SelectItem value="day_of_month">Specific Day of Month</SelectItem>
                        <SelectItem value="nth_weekday">Nth Weekday (e.g. First Monday)</SelectItem>
                      </SelectContent>
                    </Select>
                    {monthlyMode === "day_of_month" ? (
                      <Input type="number" min={1} max={31} value={monthlyDay} onChange={(e) => setMonthlyDay(Number(e.target.value))} />
                    ) : (
                      <>
                        <Select value={String(monthlyWeekPos)} onValueChange={(v) => setMonthlyWeekPos(Number(v) as 1 | 2 | 3 | 4 | -1)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1">First</SelectItem>
                            <SelectItem value="2">Second</SelectItem>
                            <SelectItem value="3">Third</SelectItem>
                            <SelectItem value="4">Fourth</SelectItem>
                            <SelectItem value="-1">Last</SelectItem>
                          </SelectContent>
                        </Select>
                        <Select value={String(monthlyWeekday)} onValueChange={(v) => setMonthlyWeekday(Number(v))}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {WEEKDAYS.map((w) => <SelectItem key={w.v} value={String(w.v)}>{w.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </>
                    )}
                  </div>
                )}
                {recurrenceType !== "one_time" && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>End Condition</Label>
                      <Select value={endCondition} onValueChange={(v) => setEndCondition(v as typeof endCondition)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="never">Never (Rolling Horizon)</SelectItem>
                          <SelectItem value="on_date">On Specific Date</SelectItem>
                          <SelectItem value="after_occurrences">After N Occurrences</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {endCondition === "on_date" && (
                      <div className="space-y-1.5">
                        <Label>End Date</Label>
                        <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                      </div>
                    )}
                    {endCondition === "after_occurrences" && (
                      <div className="space-y-1.5">
                        <Label>Max Occurrences</Label>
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
                  <Label>Primary Trainer</Label>
                  <Select value={primaryTrainerId} onValueChange={setPrimaryTrainerId}>
                    <SelectTrigger><SelectValue placeholder="Select primary trainer" /></SelectTrigger>
                    <SelectContent>
                      {(trainersQ.data ?? []).map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name} ({t.branches.map((b) => b.branchName).join(", ") || "No branch"})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Assistant Trainers (optional)</Label>
                  <div className="grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-2">
                    {(trainersQ.data ?? [])
                      .filter((t) => t.id !== primaryTrainerId)
                      .map((t) => (
                        <label key={t.id} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={assistantTrainerIds.includes(t.id)}
                            onCheckedChange={(c) =>
                              setAssistantTrainerIds((prev) =>
                                c ? [...prev, t.id] : prev.filter((x) => x !== t.id),
                              )
                            }
                          />
                          <span>{t.name}</span>
                        </label>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Facility / Room {selectedClass && !selectedClass.requiresFacility ? "(Optional)" : ""}</Label>
                  <Select value={facilityId} onValueChange={setFacilityId}>
                    <SelectTrigger><SelectValue placeholder="Select facility" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No facility assigned</SelectItem>
                      {(facilitiesQ.data ?? []).map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.name} — {f.facilityTypeName} (Cap {f.capacity}, {f.status})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {selectedFacility && (
                  <div className="rounded-md border bg-muted/40 p-3 text-sm">
                    <strong>{selectedFacility.name}</strong> · Capacity {selectedFacility.capacity} · Status:{" "}
                    <Badge variant="outline" className="capitalize">{selectedFacility.status}</Badge>
                  </div>
                )}
              </div>
            )}

            {step === 5 && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Session Capacity</Label>
                  <Input type="number" min={1} max={1000} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
                  <p className="text-xs text-muted-foreground">
                    Class max: {selectedClass?.maxCapacity ?? "—"} · Facility max: {selectedFacility?.capacity ?? "N/A"}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>Operational Notes</Label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes for trainers & reception…" />
                </div>
              </div>
            )}

            {step === 6 && (
              <div className="space-y-4">
                <Button type="button" onClick={() => validateM.mutate()} disabled={validateM.isPending || !classId || !branchId}>
                  {validateM.isPending ? "Validating conflicts…" : "Run Live Conflict Validation"}
                </Button>
                {validateM.data && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3 text-sm">
                      <Badge variant={validateM.data.hasBlocking ? "destructive" : "default"}>
                        {validateM.data.hasBlocking ? "Blocking Conflicts Found" : "No Blocking Conflicts"}
                      </Badge>
                      <span>{validateM.data.totalOccurrencesInWindow} occurrence(s) in {validateM.data.windowStart} → {validateM.data.windowEnd} ({validateM.data.timezone})</span>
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
                            <span>{p.occurrenceKey}</span>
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
                        <span>Acknowledge warning conflicts (requires override permission)</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 7 && (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-1 gap-3 rounded-md border bg-muted/30 p-4 sm:grid-cols-2">
                  <div><strong>Title:</strong> {title || `${selectedClass?.name ?? ""} Schedule`}</div>
                  <div><strong>Class:</strong> {selectedClass?.name ?? "—"}</div>
                  <div><strong>Branch:</strong> {selectedBranch?.name ?? "—"} ({selectedBranch?.timezone ?? "UTC"})</div>
                  <div><strong>Time:</strong> {startDate} at {localStartTime} ({durationMinutes}m)</div>
                  <div><strong>Recurrence:</strong> {recurrenceType} (every {recurrenceInterval})</div>
                  <div><strong>Facility:</strong> {selectedFacility?.name ?? "None"}</div>
                  <div><strong>Capacity:</strong> {capacity}</div>
                  <div><strong>Trainers:</strong> {primaryTrainerId ? 1 + assistantTrainerIds.length : assistantTrainerIds.length}</div>
                </div>
                <label className="flex items-center gap-2">
                  <Checkbox checked={publishImmediately} onCheckedChange={(c) => setPublishImmediately(Boolean(c))} />
                  <span>Publish immediately (generates active scheduled sessions; uncheck to save as draft)</span>
                </label>
              </div>
            )}

            <div className="flex justify-between pt-4">
              <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>
                Back
              </Button>
              {step < STEPS.length - 1 ? (
                <Button type="button" onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}>
                  Next
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={createM.isPending || !classId || !branchId || Boolean(validateM.data?.hasBlocking)}
                  onClick={() => createM.mutate()}
                >
                  {createM.isPending ? "Publishing…" : publishImmediately ? "Publish Schedule" : "Save as Draft"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
