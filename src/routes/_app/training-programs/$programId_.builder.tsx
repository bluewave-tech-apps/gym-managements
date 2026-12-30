import { useState } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { ArrowLeft, GripVertical, Lock, Plus, Rocket, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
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
import { formatLocaleNumber, formatStatusLabel, getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { exerciseKeys, programKeys } from "@/lib/query-keys";
import { listExercisesFn } from "@/server/functions/training-exercises";
import {
  addProgramPhaseFn,
  addProgramSessionFn,
  addProgramWeekFn,
  addSessionExerciseFn,
  getProgramVersionDetailFn,
  listTrainingGoalsFn,
  publishProgramVersionFn,
  removeSessionExerciseFn,
  reorderSessionExercisesFn,
  setVersionGoalsFn,
} from "@/server/functions/training-program-versions";

export const Route = createFileRoute("/_app/training-programs/$programId_/builder")({
  validateSearch: z.object({ versionId: z.string().uuid() }),
  head: () => ({ meta: [{ title: `Program Builder · ${APP_NAME}` }] }),
  component: ProgramBuilderPage,
});

interface SortableExItemProps {
  item: {
    id: string;
    exerciseName: string;
    exerciseStatus: string;
    measurementType: string;
    sets: number | null;
    minReps: number | null;
    maxReps: number | null;
    targetWeight: number | null;
    weightUnit: string;
    targetDurationSeconds: number | null;
    targetDistanceMeters: number | null;
    restSeconds: number | null;
  };
  readOnly: boolean;
  onRemove: (id: string) => void;
}

function SortableExerciseRow({ item, readOnly, onRemove }: SortableExItemProps) {
  const { t, locale } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: item.id,
    disabled: readOnly,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  const repsLabel =
    item.minReps === null
      ? "-"
      : item.maxReps && item.maxReps !== item.minReps
        ? `${formatLocaleNumber(item.minReps, locale)}–${formatLocaleNumber(item.maxReps, locale)}`
        : formatLocaleNumber(item.minReps, locale);

  const summary =
    item.measurementType === "duration"
      ? t("training.builder.summaryDuration", {
          seconds: formatLocaleNumber(item.targetDurationSeconds ?? 0, locale),
        })
      : item.measurementType === "distance_duration"
        ? t("training.builder.summaryDistanceDuration", {
            meters: formatLocaleNumber(item.targetDistanceMeters ?? 0, locale),
            seconds: formatLocaleNumber(item.targetDurationSeconds ?? 0, locale),
          })
        : `${t("training.builder.summarySets", {
            sets: item.sets !== null ? formatLocaleNumber(item.sets, locale) : "-",
            reps: repsLabel,
          })}${
            item.targetWeight !== null
              ? t("training.builder.summaryWeight", {
                  weight: formatLocaleNumber(item.targetWeight, locale),
                  unit: item.weightUnit,
                })
              : ""
          }`;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="bg-background flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
    >
      <div className="flex items-center gap-2">
        {!readOnly ? (
          <button
            type="button"
            className="text-muted-foreground cursor-grab"
            {...attributes}
            {...listeners}
            aria-label={t("training.builder.dragToReorder")}
          >
            <GripVertical className="size-4" aria-hidden="true" />
          </button>
        ) : null}
        <div>
          <div className="flex items-center gap-2 font-medium">
            {item.exerciseName}
            {item.exerciseStatus === "archived" ? (
              <Badge variant="secondary" className="text-[10px]">
                {t("training.badge.archived")}
              </Badge>
            ) : null}
          </div>
          <div dir="ltr" className="text-muted-foreground text-start text-xs">
            {summary}
            {item.restSeconds !== null
              ? t("training.builder.summaryRest", {
                  seconds: formatLocaleNumber(item.restSeconds, locale),
                })
              : ""}
          </div>
        </div>
      </div>
      {!readOnly ? (
        <Button
          size="icon"
          variant="ghost"
          aria-label={t("training.builder.removeExerciseAria")}
          onClick={() => onRemove(item.id)}
        >
          <Trash2 className="text-destructive size-4" aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

function ProgramBuilderPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.builder.pageTitle");

  const { programId } = Route.useParams();
  const { versionId } = Route.useSearch();
  const qc = useQueryClient();
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const detailQ = useQuery({
    queryKey: programKeys.versionDetail(versionId),
    queryFn: () => getProgramVersionDetailFn({ data: { versionId } }),
  });
  const goalsQ = useQuery({
    queryKey: programKeys.goals(),
    queryFn: () => listTrainingGoalsFn({ data: {} }),
  });
  const exercisesQ = useQuery({
    queryKey: exerciseKeys.list({ status: "active", pageSize: 100 }),
    queryFn: () => listExercisesFn({ data: { status: "active", pageSize: 100 } }),
  });

  const [primaryGoalId, setPrimaryGoalId] = useState("");
  const [phaseName, setPhaseName] = useState("");
  const [weekTitle, setWeekTitle] = useState("");
  const [selectedWeekId, setSelectedWeekId] = useState("");
  const [sessionName, setSessionName] = useState("");
  const [sessionDay, setSessionDay] = useState("1");
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [exerciseId, setExerciseId] = useState("");
  const [sets, setSets] = useState("3");
  const [minReps, setMinReps] = useState("8");
  const [maxReps, setMaxReps] = useState("12");
  const [restSeconds, setRestSeconds] = useState("90");
  const [durationSeconds, setDurationSeconds] = useState("60");
  const [distanceMeters, setDistanceMeters] = useState("1000");

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: programKeys.versionDetail(versionId) });
    void qc.invalidateQueries({ queryKey: programKeys.versions(programId) });
  };

  const setGoalMut = useMutation({
    mutationFn: () =>
      setVersionGoalsFn({ data: { versionId, primaryGoalId, secondaryGoalIds: [] } }),
    onSuccess: () => {
      toast.success(t("training.builder.toastGoalSaved"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const addPhaseMut = useMutation({
    mutationFn: () => addProgramPhaseFn({ data: { versionId, name: phaseName.trim() } }),
    onSuccess: () => {
      toast.success(t("training.builder.toastPhaseAdded"));
      setPhaseName("");
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const addWeekMut = useMutation({
    mutationFn: () =>
      addProgramWeekFn({ data: { versionId, title: weekTitle.trim() || undefined } }),
    onSuccess: (res) => {
      toast.success(
        t("training.builder.toastWeekAdded", { number: formatLocaleNumber(res.weekNumber, locale) }),
      );
      setWeekTitle("");
      setSelectedWeekId(res.id);
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const addSessionMut = useMutation({
    mutationFn: () =>
      addProgramSessionFn({
        data: {
          versionId,
          weekId: selectedWeekId,
          dayNumber: Number(sessionDay) || 1,
          name: sessionName.trim(),
        },
      }),
    onSuccess: (res) => {
      toast.success(t("training.builder.toastSessionAdded"));
      setSessionName("");
      setSelectedSessionId(res.id);
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const selectedExMeta = (exercisesQ.data?.items ?? []).find((e) => e.id === exerciseId);

  const addExMut = useMutation({
    mutationFn: () => {
      const mType = (selectedExMeta?.defaultMeasurementType ?? "reps_weight") as
        | "reps_weight"
        | "reps_only"
        | "duration"
        | "distance_duration"
        | "rounds_duration"
        | "rpe_duration"
        | "custom";
      return addSessionExerciseFn({
        data: {
          versionId,
          sessionId: selectedSessionId,
          exerciseId,
          measurementType: mType,
          sets:
            mType === "reps_weight" || mType === "reps_only"
              ? Math.max(1, Number(sets) || 3)
              : null,
          minReps:
            mType === "reps_weight" || mType === "reps_only"
              ? Math.max(1, Number(minReps) || 8)
              : null,
          maxReps:
            mType === "reps_weight" || mType === "reps_only"
              ? Math.max(1, Number(maxReps) || 12)
              : null,
          targetDurationSeconds:
            mType === "duration" ||
            mType === "distance_duration" ||
            mType === "rounds_duration" ||
            mType === "rpe_duration"
              ? Math.max(1, Number(durationSeconds) || 60)
              : null,
          targetDistanceMeters:
            mType === "distance_duration" ? Math.max(1, Number(distanceMeters) || 1000) : null,
          targetRounds: mType === "rounds_duration" ? 3 : null,
          targetRpe: mType === "rpe_duration" ? 7 : null,
          restSeconds: Math.max(0, Number(restSeconds) || 0),
        },
      });
    },
    onSuccess: () => {
      toast.success(t("training.builder.toastExerciseAdded"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const removeExMut = useMutation({
    mutationFn: (sessionExerciseId: string) =>
      removeSessionExerciseFn({ data: { sessionExerciseId } }),
    onSuccess: () => {
      toast.success(t("training.builder.toastExerciseRemoved"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const reorderMut = useMutation({
    mutationFn: (args: { sessionId: string; orderedIds: string[] }) =>
      reorderSessionExercisesFn({ data: args }),
    onSuccess: () => invalidate(),
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const publishMut = useMutation({
    mutationFn: () => publishProgramVersionFn({ data: { versionId } }),
    onSuccess: () => {
      toast.success(t("training.builder.toastPublished"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (detailQ.isError) return <ErrorState error={detailQ.error} onRetry={() => void detailQ.refetch()} />;
  const v = detailQ.data;
  const readOnly = v ? v.status !== "draft" : true;

  const handleDragEnd = (sessionId: string, ids: string[], event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(ids, oldIndex, newIndex);
    reorderMut.mutate({ sessionId, orderedIds: next });
  };

  return (
    <ProtectedRoute
      anyOf={["training_programs.versions.manage", "training_programs.programs.view", "training_programs.view"]}
      screenCode="SCR-PRG-05"
    >
      <div className="space-y-6">
        <PageHeader
          title={
            v
              ? t("training.builder.headerTitle", {
                  programName: v.programName,
                  number: formatLocaleNumber(v.versionNumber, locale),
                  title: v.title,
                })
              : t("training.builder.pageTitle")
          }
          description={
            readOnly ? t("training.builder.readOnlyDesc") : t("training.builder.editableDesc")
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/training-programs/$programId" params={{ programId }}>
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" /> {t("training.builder.back")}
                </Link>
              </Button>
              {!readOnly ? (
                <Button size="sm" disabled={publishMut.isPending} onClick={() => publishMut.mutate()}>
                  <Rocket className="size-4" aria-hidden="true" /> {t("training.builder.publishVersion")}
                </Button>
              ) : (
                <Badge variant="secondary" className="gap-1">
                  <Lock className="size-3" aria-hidden="true" />{" "}
                  {t("training.badge.immutable", {
                    status: formatStatusLabel(v?.status, locale, "training.status"),
                  })}
                </Badge>
              )}
            </div>
          }
        />

        {v ? (
          <div className="space-y-6">
            {/* Goals & Phases */}
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("training.builder.goalsTitle", { count: formatLocaleNumber(v.goals.length, locale) })}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {v.goals.map((g) => (
                      <Badge key={g.id} variant={g.isPrimary ? "default" : "outline"}>
                        {g.name}
                        {g.isPrimary ? ` (${t("training.badge.primary")})` : ""}
                      </Badge>
                    ))}
                  </div>
                  {!readOnly ? (
                    <div className="flex gap-2">
                      <Select value={primaryGoalId} onValueChange={setPrimaryGoalId}>
                        <SelectTrigger>
                          <SelectValue placeholder={t("training.builder.setPrimaryGoalPlaceholder")} />
                        </SelectTrigger>
                        <SelectContent>
                          {(goalsQ.data ?? []).map((g) => (
                            <SelectItem key={g.id} value={g.id}>
                              {locale === "ar" && g.nameAr ? g.nameAr : g.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        disabled={!primaryGoalId || setGoalMut.isPending}
                        onClick={() => setGoalMut.mutate()}
                      >
                        {t("training.builder.save")}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("training.builder.phasesTitle", { count: formatLocaleNumber(v.phases.length, locale) })}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {v.phases.map((p) => (
                      <Badge key={p.id} variant="outline">
                        {t("training.builder.phasePrefix", {
                          number: formatLocaleNumber(p.phaseNumber, locale),
                          name: p.name,
                        })}
                      </Badge>
                    ))}
                  </div>
                  {!readOnly ? (
                    <div className="flex gap-2">
                      <Input
                        placeholder={t("training.builder.phasePlaceholder")}
                        value={phaseName}
                        onChange={(e) => setPhaseName(e.target.value)}
                      />
                      <Button
                        size="sm"
                        disabled={!phaseName.trim() || addPhaseMut.isPending}
                        onClick={() => addPhaseMut.mutate()}
                      >
                        <Plus className="size-4" aria-hidden="true" /> {t("training.builder.add")}
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>

            {/* Add Week / Session / Exercise Controls */}
            {!readOnly ? (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t("training.builder.structureTitle")}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-xs font-semibold">{t("training.builder.step1AddWeek")}</Label>
                    <Input
                      placeholder={t("training.builder.weekTitlePlaceholder")}
                      value={weekTitle}
                      onChange={(e) => setWeekTitle(e.target.value)}
                    />
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={addWeekMut.isPending}
                      onClick={() => addWeekMut.mutate()}
                    >
                      <Plus className="size-4" aria-hidden="true" /> {t("training.builder.addWeek")}
                    </Button>
                  </div>

                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-xs font-semibold">{t("training.builder.step2AddSession")}</Label>
                    <Select value={selectedWeekId} onValueChange={setSelectedWeekId}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("training.builder.selectWeek")} />
                      </SelectTrigger>
                      <SelectContent>
                        {v.weeks.map((w) => (
                          <SelectItem key={w.id} value={w.id}>
                            {t("training.builder.weekOption", {
                              number: formatLocaleNumber(w.weekNumber, locale),
                              title: w.title ?? "",
                            })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex gap-2">
                      <Input
                        placeholder={t("training.builder.sessionNamePlaceholder")}
                        value={sessionName}
                        onChange={(e) => setSessionName(e.target.value)}
                      />
                      <Input
                        dir="ltr"
                        type="number"
                        min={1}
                        max={7}
                        className="w-16"
                        aria-label={t("training.builder.sessionDayAria")}
                        value={sessionDay}
                        onChange={(e) => setSessionDay(e.target.value)}
                      />
                    </div>
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={!selectedWeekId || !sessionName.trim() || addSessionMut.isPending}
                      onClick={() => addSessionMut.mutate()}
                    >
                      <Plus className="size-4" aria-hidden="true" /> {t("training.builder.addSession")}
                    </Button>
                  </div>

                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-xs font-semibold">{t("training.builder.step3PrescribeExercise")}</Label>
                    <Select value={selectedSessionId} onValueChange={setSelectedSessionId}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("training.builder.selectSession")} />
                      </SelectTrigger>
                      <SelectContent>
                        {v.weeks.flatMap((w) =>
                          w.sessions.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {t("training.builder.sessionOption", {
                                week: formatLocaleNumber(w.weekNumber, locale),
                                day: formatLocaleNumber(s.dayNumber, locale),
                                name: s.name,
                              })}
                            </SelectItem>
                          )),
                        )}
                      </SelectContent>
                    </Select>
                    <Select value={exerciseId} onValueChange={setExerciseId}>
                      <SelectTrigger>
                        <SelectValue placeholder={t("training.builder.selectExercise")} />
                      </SelectTrigger>
                      <SelectContent>
                        {(exercisesQ.data?.items ?? []).map((ex) => (
                          <SelectItem key={ex.id} value={ex.id}>
                            {locale === "ar" && ex.nameAr ? ex.nameAr : ex.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedExMeta?.defaultMeasurementType === "duration" ? (
                      <Input
                        dir="ltr"
                        type="number"
                        placeholder={t("training.builder.durationSecPlaceholder")}
                        value={durationSeconds}
                        onChange={(e) => setDurationSeconds(e.target.value)}
                      />
                    ) : selectedExMeta?.defaultMeasurementType === "distance_duration" ? (
                      <div className="grid grid-cols-2 gap-1">
                        <Input
                          dir="ltr"
                          type="number"
                          placeholder={t("training.builder.metersPlaceholder")}
                          value={distanceMeters}
                          onChange={(e) => setDistanceMeters(e.target.value)}
                        />
                        <Input
                          dir="ltr"
                          type="number"
                          placeholder={t("training.builder.secPlaceholder")}
                          value={durationSeconds}
                          onChange={(e) => setDurationSeconds(e.target.value)}
                        />
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-1">
                        <Input
                          dir="ltr"
                          type="number"
                          placeholder={t("training.builder.setsPlaceholder")}
                          value={sets}
                          onChange={(e) => setSets(e.target.value)}
                        />
                        <Input
                          dir="ltr"
                          type="number"
                          placeholder={t("training.builder.minRepsPlaceholder")}
                          value={minReps}
                          onChange={(e) => setMinReps(e.target.value)}
                        />
                        <Input
                          dir="ltr"
                          type="number"
                          placeholder={t("training.builder.maxRepsPlaceholder")}
                          value={maxReps}
                          onChange={(e) => setMaxReps(e.target.value)}
                        />
                        <Input
                          dir="ltr"
                          type="number"
                          placeholder={t("training.builder.restPlaceholder")}
                          value={restSeconds}
                          onChange={(e) => setRestSeconds(e.target.value)}
                        />
                      </div>
                    )}
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={!selectedSessionId || !exerciseId || addExMut.isPending}
                      onClick={() => addExMut.mutate()}
                    >
                      <Plus className="size-4" aria-hidden="true" /> {t("training.builder.addExercise")}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {/* Weekly Plan Preview & Drag Reordering */}
            <div className="space-y-4">
              {v.weeks.map((w) => (
                <Card key={w.id}>
                  <CardHeader>
                    <CardTitle className="text-base">
                      {t("training.builder.weekHeader", {
                        number: formatLocaleNumber(w.weekNumber, locale),
                        title: w.title ?? "",
                      })}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4 md:grid-cols-2">
                    {w.sessions.map((s) => {
                      const ids = s.exercises.map((e) => e.id);
                      return (
                        <div key={s.id} className="bg-muted/30 space-y-2 rounded-md border p-3">
                          <div className="flex items-center justify-between">
                            <div className="font-medium">
                              {t("training.builder.dayHeader", {
                                day: formatLocaleNumber(s.dayNumber, locale),
                                name: s.name,
                              })}
                            </div>
                            <Badge variant="outline">
                              {formatStatusLabel(s.sessionType, locale, "training.sessionType")}
                            </Badge>
                          </div>
                          <DndContext
                            sensors={sensors}
                            collisionDetection={closestCenter}
                            onDragEnd={(ev) => handleDragEnd(s.id, ids, ev)}
                          >
                            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                              <div className="space-y-1.5">
                                {s.exercises.map((ex) => (
                                  <SortableExerciseRow
                                    key={ex.id}
                                    item={ex}
                                    readOnly={readOnly}
                                    onRemove={(id) => removeExMut.mutate(id)}
                                  />
                                ))}
                                {s.exercises.length === 0 ? (
                                  <p className="text-muted-foreground text-xs">{t("training.builder.noExercises")}</p>
                                ) : null}
                              </div>
                            </SortableContext>
                          </DndContext>
                        </div>
                      );
                    })}
                    {w.sessions.length === 0 ? (
                      <p className="text-muted-foreground text-sm">{t("training.builder.noSessions")}</p>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
