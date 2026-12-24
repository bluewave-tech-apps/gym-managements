import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { usePermission } from "@/hooks/use-permission";
import { getErrorMessage } from "@/lib/errors";
import { exerciseKeys } from "@/lib/query-keys";
import {
  createExerciseFn,
  listExerciseCatalogsFn,
} from "@/server/functions/training-exercises";

export const Route = createFileRoute("/_app/exercises/new")({
  head: () => ({ meta: [{ title: `New Exercise · ${APP_NAME}` }] }),
  component: NewExercisePage,
});

function NewExercisePage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canManageGlobal = usePermission("training_programs.exercises.manage_global");

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [equipmentId, setEquipmentId] = useState("none");
  const [exerciseType, setExerciseType] = useState("strength");
  const [difficultyLevel, setDifficultyLevel] = useState("all_levels");
  const [defaultMeasurementType, setDefaultMeasurementType] = useState("reps_weight");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [safetyInstructions, setSafetyInstructions] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [isGlobal, setIsGlobal] = useState(false);
  const [primaryMuscles, setPrimaryMuscles] = useState<string[]>([]);
  const [secondaryMuscles, setSecondaryMuscles] = useState<string[]>([]);

  const catalogsQ = useQuery({
    queryKey: exerciseKeys.catalogs(),
    queryFn: () => listExerciseCatalogsFn({ data: {} }),
  });

  const mut = useMutation({
    mutationFn: () =>
      createExerciseFn({
        data: {
          code: code.trim().toLowerCase(),
          name: name.trim(),
          nameAr: nameAr.trim() || null,
          categoryId,
          equipmentId: equipmentId === "none" ? null : equipmentId,
          exerciseType: exerciseType as "strength",
          difficultyLevel: difficultyLevel as "all_levels",
          defaultMeasurementType: defaultMeasurementType as "reps_weight",
          description: description.trim() || null,
          instructions: instructions.trim() || null,
          safetyInstructions: safetyInstructions.trim() || null,
          videoUrl: videoUrl.trim() || null,
          isGlobal: canManageGlobal && isGlobal,
          primaryMuscleGroupIds: primaryMuscles,
          secondaryMuscleGroupIds: secondaryMuscles,
        },
      }),
    onSuccess: (res) => {
      toast.success("Exercise created.");
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
      void navigate({ to: "/exercises/$exerciseId", params: { exerciseId: res.id } });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const toggle = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <ProtectedRoute
      anyOf={["training_programs.exercises.create", "training_programs.create"]}
      screenCode="SCR-EX-02"
    >
      <div className="space-y-6">
        <PageHeader
          title="New Exercise"
          description="Add a gym custom exercise or (for system admins) a global exercise."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/exercises">
                <ArrowLeft className="size-4 rtl:rotate-180" />
                Back
              </Link>
            </Button>
          }
        />

        <Card>
          <CardContent className="space-y-6 pt-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Code *</Label>
                <Input
                  placeholder="incline_db_press"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Name (English) *</Label>
                <Input
                  placeholder="Incline Dumbbell Press"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Name (Arabic)</Label>
                <Input dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Category *</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    {(catalogsQ.data?.categories ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Equipment</Label>
                <Select value={equipmentId} onValueChange={setEquipmentId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None / Unspecified</SelectItem>
                    {(catalogsQ.data?.equipment ?? []).map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Exercise Type</Label>
                <Select value={exerciseType} onValueChange={setExerciseType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="strength">Strength</SelectItem>
                    <SelectItem value="cardio">Cardio</SelectItem>
                    <SelectItem value="bodyweight">Bodyweight</SelectItem>
                    <SelectItem value="mobility">Mobility</SelectItem>
                    <SelectItem value="flexibility">Flexibility</SelectItem>
                    <SelectItem value="plyometric">Plyometric</SelectItem>
                    <SelectItem value="balance">Balance</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Difficulty Level</Label>
                <Select value={difficultyLevel} onValueChange={setDifficultyLevel}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="beginner">Beginner</SelectItem>
                    <SelectItem value="intermediate">Intermediate</SelectItem>
                    <SelectItem value="advanced">Advanced</SelectItem>
                    <SelectItem value="all_levels">All levels</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Default Measurement Type</Label>
                <Select value={defaultMeasurementType} onValueChange={setDefaultMeasurementType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="reps_weight">Sets, Reps & Weight</SelectItem>
                    <SelectItem value="reps_only">Sets & Reps Only</SelectItem>
                    <SelectItem value="duration">Duration</SelectItem>
                    <SelectItem value="distance_duration">Distance & Duration</SelectItem>
                    <SelectItem value="rounds_duration">Rounds & Duration</SelectItem>
                    <SelectItem value="rpe_duration">RPE & Duration</SelectItem>
                    <SelectItem value="custom">Custom</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Primary Muscle Groups * (select at least one)</Label>
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  {(catalogsQ.data?.muscleGroups ?? []).map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={primaryMuscles.includes(m.id)}
                        onCheckedChange={() => toggle(primaryMuscles, m.id, setPrimaryMuscles)}
                      />
                      {m.name}
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label>Secondary Muscle Groups</Label>
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  {(catalogsQ.data?.muscleGroups ?? []).map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={secondaryMuscles.includes(m.id)}
                        onCheckedChange={() => toggle(secondaryMuscles, m.id, setSecondaryMuscles)}
                      />
                      {m.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Description</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>External Demo Video URL (https://)</Label>
                <Input
                  placeholder="https://..."
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Instructions</Label>
                <Textarea
                  rows={4}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Safety Instructions</Label>
                <Textarea
                  rows={4}
                  value={safetyInstructions}
                  onChange={(e) => setSafetyInstructions(e.target.value)}
                />
              </div>
            </div>

            {canManageGlobal ? (
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={isGlobal} onCheckedChange={(v) => setIsGlobal(v === true)} />
                Create as Global System Exercise (readable by all gyms)
              </label>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button variant="outline" asChild>
                <Link to="/exercises">Cancel</Link>
              </Button>
              <Button
                disabled={
                  mut.isPending || !code.trim() || !name.trim() || !categoryId || primaryMuscles.length === 0
                }
                onClick={() => mut.mutate()}
              >
                {mut.isPending ? "Saving..." : "Create Exercise"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
