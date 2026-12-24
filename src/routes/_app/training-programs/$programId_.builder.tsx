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
import { getErrorMessage } from "@/lib/errors";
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
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: item.id,
    disabled: readOnly,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  const summary =
    item.measurementType === "duration"
      ? `${item.targetDurationSeconds ?? 0}s`
      : item.measurementType === "distance_duration"
        ? `${item.targetDistanceMeters ?? 0}m / ${item.targetDurationSeconds ?? 0}s`
        : `${item.sets ?? "-"} sets × ${item.minReps ?? "-"}${item.maxReps && item.maxReps !== item.minReps ? `–${item.maxReps}` : ""} reps${item.targetWeight !== null ? ` @ ${item.targetWeight}${item.weightUnit}` : ""}`;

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
            aria-label="Drag to reorder"
          >
            <GripVertical className="size-4" />
          </button>
        ) : null}
        <div>
          <div className="flex items-center gap-2 font-medium">
            {item.exerciseName}
            {item.exerciseStatus === "archived" ? (
              <Badge variant="secondary" className="text-[10px]">
                Archived
              </Badge>
            ) : null}
          </div>
          <div className="text-muted-foreground text-xs">
            {summary}
            {item.restSeconds !== null ? ` · Rest ${item.restSeconds}s` : ""}
          </div>
        </div>
      </div>
      {!readOnly ? (
        <Button size="icon" variant="ghost" onClick={() => onRemove(item.id)}>
          <Trash2 className="text-destructive size-4" />
        </Button>
      ) : null}
    </div>
  );
}

function ProgramBuilderPage() {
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
      toast.success("Primary goal saved.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const addPhaseMut = useMutation({
    mutationFn: () => addProgramPhaseFn({ data: { versionId, name: phaseName.trim() } }),
    onSuccess: () => {
      toast.success("Phase added.");
      setPhaseName("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const addWeekMut = useMutation({
    mutationFn: () =>
      addProgramWeekFn({ data: { versionId, title: weekTitle.trim() || undefined } }),
    onSuccess: (res) => {
      toast.success(`Week ${res.weekNumber} added.`);
      setWeekTitle("");
      setSelectedWeekId(res.id);
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
      toast.success("Session added.");
      setSessionName("");
      setSelectedSessionId(res.id);
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
      toast.success("Exercise added to session.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const removeExMut = useMutation({
    mutationFn: (sessionExerciseId: string) =>
      removeSessionExerciseFn({ data: { sessionExerciseId } }),
    onSuccess: () => {
      toast.success("Exercise removed.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const reorderMut = useMutation({
    mutationFn: (args: { sessionId: string; orderedIds: string[] }) =>
      reorderSessionExercisesFn({ data: args }),
    onSuccess: () => invalidate(),
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const publishMut = useMutation({
    mutationFn: () => publishProgramVersionFn({ data: { versionId } }),
    onSuccess: () => {
      toast.success("Program version published and locked as immutable!");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
          title={v ? `${v.programName} — V${v.versionNumber}: ${v.title}` : "Program Builder"}
          description={
            readOnly
              ? "Published/archived versions are immutable. Create a new version to make edits."
              : "Configure goals, phases, weeks, sessions, and drag-to-reorder exercises before publishing."
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/training-programs/$programId" params={{ programId }}>
                  <ArrowLeft className="size-4 rtl:rotate-180" /> Back
                </Link>
              </Button>
              {!readOnly ? (
                <Button size="sm" disabled={publishMut.isPending} onClick={() => publishMut.mutate()}>
                  <Rocket className="size-4" /> Publish Version
                </Button>
              ) : (
                <Badge variant="secondary" className="gap-1">
                  <Lock className="size-3" /> Immutable ({v?.status})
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
                  <CardTitle className="text-base">Training Goals ({v.goals.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {v.goals.map((g) => (
                      <Badge key={g.id} variant={g.isPrimary ? "default" : "outline"}>
                        {g.name}
                        {g.isPrimary ? " (Primary)" : ""}
                      </Badge>
                    ))}
                  </div>
                  {!readOnly ? (
                    <div className="flex gap-2">
                      <Select value={primaryGoalId} onValueChange={setPrimaryGoalId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Set primary goal..." />
                        </SelectTrigger>
                        <SelectContent>
                          {(goalsQ.data ?? []).map((g) => (
                            <SelectItem key={g.id} value={g.id}>
                              {g.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        disabled={!primaryGoalId || setGoalMut.isPending}
                        onClick={() => setGoalMut.mutate()}
                      >
                        Save
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Phases ({v.phases.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {v.phases.map((p) => (
                      <Badge key={p.id} variant="outline">
                        P{p.phaseNumber}: {p.name}
                      </Badge>
                    ))}
                  </div>
                  {!readOnly ? (
                    <div className="flex gap-2">
                      <Input
                        placeholder="e.g. Hypertrophy Block"
                        value={phaseName}
                        onChange={(e) => setPhaseName(e.target.value)}
                      />
                      <Button
                        size="sm"
                        disabled={!phaseName.trim() || addPhaseMut.isPending}
                        onClick={() => addPhaseMut.mutate()}
                      >
                        <Plus className="size-4" /> Add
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
                  <CardTitle className="text-base">Structure Controls</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-xs font-semibold">1. Add Week</Label>
                    <Input
                      placeholder="Week title (optional)"
                      value={weekTitle}
                      onChange={(e) => setWeekTitle(e.target.value)}
                    />
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={addWeekMut.isPending}
                      onClick={() => addWeekMut.mutate()}
                    >
                      <Plus className="size-4" /> Add Week
                    </Button>
                  </div>

                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-xs font-semibold">2. Add Session to Week</Label>
                    <Select value={selectedWeekId} onValueChange={setSelectedWeekId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select week" />
                      </SelectTrigger>
                      <SelectContent>
                        {v.weeks.map((w) => (
                          <SelectItem key={w.id} value={w.id}>
                            Week {w.weekNumber}: {w.title}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <div className="flex gap-2">
                      <Input
                        placeholder="Upper Body A"
                        value={sessionName}
                        onChange={(e) => setSessionName(e.target.value)}
                      />
                      <Input
                        type="number"
                        min={1}
                        max={7}
                        className="w-16"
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
                      <Plus className="size-4" /> Add Session
                    </Button>
                  </div>

                  <div className="space-y-2 rounded-md border p-3">
                    <Label className="text-xs font-semibold">3. Prescribe Exercise</Label>
                    <Select value={selectedSessionId} onValueChange={setSelectedSessionId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select session" />
                      </SelectTrigger>
                      <SelectContent>
                        {v.weeks.flatMap((w) =>
                          w.sessions.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              W{w.weekNumber} D{s.dayNumber}: {s.name}
                            </SelectItem>
                          )),
                        )}
                      </SelectContent>
                    </Select>
                    <Select value={exerciseId} onValueChange={setExerciseId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select exercise" />
                      </SelectTrigger>
                      <SelectContent>
                        {(exercisesQ.data?.items ?? []).map((ex) => (
                          <SelectItem key={ex.id} value={ex.id}>
                            {ex.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedExMeta?.defaultMeasurementType === "duration" ? (
                      <Input
                        type="number"
                        placeholder="Duration (sec)"
                        value={durationSeconds}
                        onChange={(e) => setDurationSeconds(e.target.value)}
                      />
                    ) : selectedExMeta?.defaultMeasurementType === "distance_duration" ? (
                      <div className="grid grid-cols-2 gap-1">
                        <Input
                          type="number"
                          placeholder="Meters"
                          value={distanceMeters}
                          onChange={(e) => setDistanceMeters(e.target.value)}
                        />
                        <Input
                          type="number"
                          placeholder="Sec"
                          value={durationSeconds}
                          onChange={(e) => setDurationSeconds(e.target.value)}
                        />
                      </div>
                    ) : (
                      <div className="grid grid-cols-4 gap-1">
                        <Input
                          type="number"
                          placeholder="Sets"
                          value={sets}
                          onChange={(e) => setSets(e.target.value)}
                        />
                        <Input
                          type="number"
                          placeholder="Min"
                          value={minReps}
                          onChange={(e) => setMinReps(e.target.value)}
                        />
                        <Input
                          type="number"
                          placeholder="Max"
                          value={maxReps}
                          onChange={(e) => setMaxReps(e.target.value)}
                        />
                        <Input
                          type="number"
                          placeholder="Rest"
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
                      <Plus className="size-4" /> Add Exercise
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
                      Week {w.weekNumber} — {w.title}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4 md:grid-cols-2">
                    {w.sessions.map((s) => {
                      const ids = s.exercises.map((e) => e.id);
                      return (
                        <div key={s.id} className="bg-muted/30 space-y-2 rounded-md border p-3">
                          <div className="flex items-center justify-between">
                            <div className="font-medium">
                              Day {s.dayNumber}: {s.name}
                            </div>
                            <Badge variant="outline" className="capitalize">
                              {s.sessionType}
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
                                  <p className="text-muted-foreground text-xs">No exercises yet.</p>
                                ) : null}
                              </div>
                            </SortableContext>
                          </DndContext>
                        </div>
                      );
                    })}
                    {w.sessions.length === 0 ? (
                      <p className="text-muted-foreground text-sm">No sessions in this week.</p>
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
