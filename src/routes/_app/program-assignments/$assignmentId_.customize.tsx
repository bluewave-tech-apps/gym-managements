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
import { ArrowLeft, GripVertical, Plus, Save, Trash2 } from "lucide-react";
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
import { assignmentKeys, exerciseKeys } from "@/lib/query-keys";
import { listExercisesFn } from "@/server/functions/training-exercises";
import {
  addSnapshotExerciseFn,
  getProgramAssignmentFn,
  removeSnapshotExerciseFn,
  reorderSnapshotExercisesFn,
  updateSnapshotExerciseFn,
} from "@/server/functions/training-assignments";

export const Route = createFileRoute("/_app/program-assignments/$assignmentId_/customize")({
  head: () => ({ meta: [{ title: `Customize Snapshot · ${APP_NAME}` }] }),
  component: CustomizeSnapshotPage,
});

interface SnapshotEx {
  id: string;
  exerciseName: string;
  measurementType: string;
  sets: number | null;
  minReps: number | null;
  maxReps: number | null;
  targetWeight: number | null;
  weightUnit: string;
  targetDurationSeconds: number | null;
  targetDistanceMeters: number | null;
  restSeconds: number | null;
  isCustomized: boolean;
  originalPrescription: unknown;
}

function SortableSnapshotRow({
  ex,
  onSave,
  onRemove,
  busy,
}: {
  ex: SnapshotEx;
  busy: boolean;
  onSave: (id: string, patch: { sets: number | null; minReps: number | null; maxReps: number | null; targetWeight: number | null; restSeconds: number | null; targetDurationSeconds: number | null }) => void;
  onRemove: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: ex.id });
  const style = { transform: CSS.Transform.toString(transform), transition };

  const [sets, setSets] = useState(String(ex.sets ?? ""));
  const [minReps, setMinReps] = useState(String(ex.minReps ?? ""));
  const [maxReps, setMaxReps] = useState(String(ex.maxReps ?? ""));
  const [weight, setWeight] = useState(String(ex.targetWeight ?? ""));
  const [rest, setRest] = useState(String(ex.restSeconds ?? ""));
  const [dur, setDur] = useState(String(ex.targetDurationSeconds ?? ""));

  const orig =
    ex.originalPrescription && typeof ex.originalPrescription === "object"
      ? (ex.originalPrescription as Record<string, unknown>)
      : null;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="bg-background space-y-2 rounded-md border p-3 text-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="text-muted-foreground cursor-grab"
            {...attributes}
            {...listeners}
            aria-label="Drag to reorder"
          >
            <GripVertical className="size-4" />
          </button>
          <span className="font-medium">{ex.exerciseName}</span>
          {ex.isCustomized ? <Badge variant="secondary">Customized</Badge> : null}
        </div>
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              onSave(ex.id, {
                sets: sets ? Number(sets) : null,
                minReps: minReps ? Number(minReps) : null,
                maxReps: maxReps ? Number(maxReps) : null,
                targetWeight: weight ? Number(weight) : null,
                restSeconds: rest ? Number(rest) : null,
                targetDurationSeconds: dur ? Number(dur) : null,
              })
            }
          >
            <Save className="size-3.5" /> Save
          </Button>
          <Button size="icon" variant="ghost" disabled={busy} onClick={() => onRemove(ex.id)}>
            <Trash2 className="text-destructive size-4" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
        <Input type="number" placeholder="Sets" value={sets} onChange={(e) => setSets(e.target.value)} />
        <Input type="number" placeholder="Min" value={minReps} onChange={(e) => setMinReps(e.target.value)} />
        <Input type="number" placeholder="Max" value={maxReps} onChange={(e) => setMaxReps(e.target.value)} />
        <Input type="number" placeholder={`Wt (${ex.weightUnit})`} value={weight} onChange={(e) => setWeight(e.target.value)} />
        <Input type="number" placeholder="Rest (s)" value={rest} onChange={(e) => setRest(e.target.value)} />
        <Input type="number" placeholder="Dur (s)" value={dur} onChange={(e) => setDur(e.target.value)} />
      </div>

      {orig && Object.keys(orig).length > 0 ? (
        <div className="text-muted-foreground text-[11px]">
          Original template prescription: sets={String(orig.sets ?? "—")}, reps=
          {String(orig.minReps ?? "—")}–{String(orig.maxReps ?? "—")}, wt=
          {String(orig.targetWeight ?? "—")}, dur={String(orig.targetDurationSeconds ?? "—")}s, rest=
          {String(orig.restSeconds ?? "—")}s
        </div>
      ) : null}
    </div>
  );
}

function CustomizeSnapshotPage() {
  const { assignmentId } = Route.useParams();
  const qc = useQueryClient();
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const q = useQuery({
    queryKey: assignmentKeys.detail(assignmentId),
    queryFn: () => getProgramAssignmentFn({ data: { assignmentId } }),
  });

  const exQ = useQuery({
    queryKey: exerciseKeys.list({ status: "active", pageSize: 100 }),
    queryFn: () => listExercisesFn({ data: { status: "active", pageSize: 100 } }),
  });

  const [changeReason, setChangeReason] = useState("");
  const [targetSessionId, setTargetSessionId] = useState("");
  const [newExerciseId, setNewExerciseId] = useState("");

  const invalidate = () => void qc.invalidateQueries({ queryKey: assignmentKeys.detail(assignmentId) });

  const updateMut = useMutation({
    mutationFn: (vars: {
      snapshotExerciseId: string;
      measurementType: SnapshotEx["measurementType"];
      sets: number | null;
      minReps: number | null;
      maxReps: number | null;
      targetWeight: number | null;
      restSeconds: number | null;
      targetDurationSeconds: number | null;
    }) =>
      updateSnapshotExerciseFn({
        data: {
          assignmentId,
          snapshotExerciseId: vars.snapshotExerciseId,
          measurementType: vars.measurementType as "reps_weight",
          sets: vars.sets,
          minReps: vars.minReps,
          maxReps: vars.maxReps,
          targetWeight: vars.targetWeight,
          weightUnit: "kg",
          restSeconds: vars.restSeconds,
          targetDurationSeconds: vars.targetDurationSeconds,
          changeReason: changeReason.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success("Snapshot exercise updated and audited.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const addMut = useMutation({
    mutationFn: () => {
      const exMeta = (exQ.data?.items ?? []).find((x) => x.id === newExerciseId);
      const mt = exMeta?.defaultMeasurementType ?? "reps_weight";
      return addSnapshotExerciseFn({
        data: {
          assignmentId,
          snapshotSessionId: targetSessionId,
          exerciseId: newExerciseId,
          measurementType: mt as "reps_weight",
          sets: mt === "reps_weight" || mt === "reps_only" ? 3 : null,
          minReps: mt === "reps_weight" || mt === "reps_only" ? 8 : null,
          maxReps: mt === "reps_weight" || mt === "reps_only" ? 12 : null,
          targetDurationSeconds: mt === "duration" || mt === "distance_duration" ? 60 : null,
          targetRounds: mt === "rounds_duration" ? 3 : null,
          targetRpe: mt === "rpe_duration" ? 7 : null,
          weightUnit: "kg",
          changeReason: changeReason.trim() || undefined,
        },
      });
    },
    onSuccess: () => {
      toast.success("Exercise added to member snapshot.");
      setNewExerciseId("");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const removeMut = useMutation({
    mutationFn: (snapshotExerciseId: string) =>
      removeSnapshotExerciseFn({
        data: {
          assignmentId,
          snapshotExerciseId,
          changeReason: changeReason.trim() || undefined,
        },
      }),
    onSuccess: () => {
      toast.success("Exercise removed from member snapshot.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const reorderMut = useMutation({
    mutationFn: (vars: { snapshotSessionId: string; orderedIds: string[] }) =>
      reorderSnapshotExercisesFn({ data: { assignmentId, ...vars } }),
    onSuccess: () => {
      toast.success("Order updated.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;

  const handleDragEnd = (sessionId: string, ids: string[], event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    reorderMut.mutate({ snapshotSessionId: sessionId, orderedIds: arrayMove(ids, oldIndex, newIndex) });
  };

  return (
    <ProtectedRoute permission="training_programs.assignments.customize" screenCode="SCR-ASN-04">
      <div className="space-y-6">
        <PageHeader
          title={p ? `Customize Snapshot — ${p.programName}` : "Customize Snapshot"}
          description="Edits apply ONLY to this member's independent snapshot and never modify the original template. Every change is audited."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/program-assignments/$assignmentId" params={{ assignmentId }}>
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back to Program
              </Link>
            </Button>
          }
        />

        <Card>
          <CardContent className="grid gap-3 pt-6 md:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-xs">Change Reason (Audit)</Label>
              <Input
                placeholder="e.g. Adjusted for knee recovery"
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Add Exercise to Session</Label>
              <Select value={targetSessionId} onValueChange={setTargetSessionId}>
                <SelectTrigger>
                  <SelectValue placeholder="Session" />
                </SelectTrigger>
                <SelectContent>
                  {(p?.weeks ?? []).flatMap((w) =>
                    w.sessions.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        W{w.weekNumber} D{s.dayNumber}: {s.name}
                      </SelectItem>
                    )),
                  )}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Exercise</Label>
              <Select value={newExerciseId} onValueChange={setNewExerciseId}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose exercise" />
                </SelectTrigger>
                <SelectContent>
                  {(exQ.data?.items ?? []).map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                className="w-full"
                disabled={!targetSessionId || !newExerciseId || addMut.isPending}
                onClick={() => addMut.mutate()}
              >
                <Plus className="size-4" /> Add to Snapshot
              </Button>
            </div>
          </CardContent>
        </Card>

        {(p?.weeks ?? []).map((w) => (
          <Card key={w.id}>
            <CardHeader>
              <CardTitle className="text-base">
                Week {w.weekNumber}: {w.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {w.sessions.map((s) => {
                const ids = s.exercises.map((e) => e.id);
                return (
                  <div key={s.id} className="bg-muted/30 space-y-2 rounded-md border p-3">
                    <div className="font-medium">
                      Day {s.dayNumber}: {s.name}
                    </div>
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={(ev) => handleDragEnd(s.id, ids, ev)}
                    >
                      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                        <div className="space-y-2">
                          {s.exercises.map((ex) => (
                            <SortableSnapshotRow
                              key={ex.id}
                              ex={ex}
                              busy={updateMut.isPending || removeMut.isPending}
                              onRemove={(id) => removeMut.mutate(id)}
                              onSave={(id, patch) =>
                                updateMut.mutate({
                                  snapshotExerciseId: id,
                                  measurementType: ex.measurementType,
                                  ...patch,
                                })
                              }
                            />
                          ))}
                        </div>
                      </SortableContext>
                    </DndContext>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>
    </ProtectedRoute>
  );
}
