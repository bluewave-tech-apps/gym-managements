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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { usePermission } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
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
  const { t, locale } = useI18n();
  useDocumentTitle("exercises.new.pageTitle");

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
      toast.success(t("exercises.new.createdToast"));
      void qc.invalidateQueries({ queryKey: exerciseKeys.all() });
      void navigate({ to: "/exercises/$exerciseId", params: { exerciseId: res.id } });
    },
    onError: (err) => toast.error(translateValidationError(getLocalizedErrorMessage(err, locale), locale)),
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
          title={t("exercises.new.title")}
          description={t("exercises.new.description")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/exercises">
                <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                {t("exercises.new.back")}
              </Link>
            </Button>
          }
        />

        <Card>
          <CardContent className="space-y-6 pt-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("exercises.new.code")}</Label>
                <Input
                  dir="ltr"
                  placeholder={t("exercises.new.codePlaceholder")}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.nameEn")}</Label>
                <Input
                  dir="ltr"
                  placeholder={t("exercises.new.nameEnPlaceholder")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.nameAr")}</Label>
                <Input dir="rtl" value={nameAr} onChange={(e) => setNameAr(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.category")}</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("exercises.new.categoryPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(catalogsQ.data?.categories ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {locale === "ar" && c.nameAr ? c.nameAr : c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.equipment")}</Label>
                <Select value={equipmentId} onValueChange={setEquipmentId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("exercises.new.equipmentNone")}</SelectItem>
                    {(catalogsQ.data?.equipment ?? []).map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {locale === "ar" && e.nameAr ? e.nameAr : e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.exerciseType")}</Label>
                <Select value={exerciseType} onValueChange={setExerciseType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="strength">{t("exercises.type.strength")}</SelectItem>
                    <SelectItem value="cardio">{t("exercises.type.cardio")}</SelectItem>
                    <SelectItem value="bodyweight">{t("exercises.type.bodyweight")}</SelectItem>
                    <SelectItem value="mobility">{t("exercises.type.mobility")}</SelectItem>
                    <SelectItem value="flexibility">{t("exercises.type.flexibility")}</SelectItem>
                    <SelectItem value="plyometric">{t("exercises.type.plyometric")}</SelectItem>
                    <SelectItem value="balance">{t("exercises.type.balance")}</SelectItem>
                    <SelectItem value="other">{t("exercises.type.other")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.difficultyLevel")}</Label>
                <Select value={difficultyLevel} onValueChange={setDifficultyLevel}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="beginner">{t("exercises.difficulty.beginner")}</SelectItem>
                    <SelectItem value="intermediate">{t("exercises.difficulty.intermediate")}</SelectItem>
                    <SelectItem value="advanced">{t("exercises.difficulty.advanced")}</SelectItem>
                    <SelectItem value="all_levels">{t("exercises.difficulty.all_levels")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.measurementType")}</Label>
                <Select value={defaultMeasurementType} onValueChange={setDefaultMeasurementType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="reps_weight">{t("exercises.measurement.reps_weight")}</SelectItem>
                    <SelectItem value="reps_only">{t("exercises.measurement.reps_only")}</SelectItem>
                    <SelectItem value="duration">{t("exercises.measurement.duration")}</SelectItem>
                    <SelectItem value="distance_duration">{t("exercises.measurement.distance_duration")}</SelectItem>
                    <SelectItem value="rounds_duration">{t("exercises.measurement.rounds_duration")}</SelectItem>
                    <SelectItem value="rpe_duration">{t("exercises.measurement.rpe_duration")}</SelectItem>
                    <SelectItem value="custom">{t("exercises.measurement.custom")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("exercises.new.primaryMuscles")}</Label>
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  {(catalogsQ.data?.muscleGroups ?? []).map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={primaryMuscles.includes(m.id)}
                        onCheckedChange={() => toggle(primaryMuscles, m.id, setPrimaryMuscles)}
                      />
                      {locale === "ar" && m.nameAr ? m.nameAr : m.name}
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.secondaryMuscles")}</Label>
                <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                  {(catalogsQ.data?.muscleGroups ?? []).map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={secondaryMuscles.includes(m.id)}
                        onCheckedChange={() => toggle(secondaryMuscles, m.id, setSecondaryMuscles)}
                      />
                      {locale === "ar" && m.nameAr ? m.nameAr : m.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("exercises.new.descriptionLabel")}</Label>
                <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.videoUrl")}</Label>
                <Input
                  dir="ltr"
                  placeholder={t("exercises.new.videoUrlPlaceholder")}
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.instructions")}</Label>
                <Textarea
                  rows={4}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("exercises.new.safetyInstructions")}</Label>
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
                {t("exercises.new.createGlobal")}
              </label>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button variant="outline" asChild>
                <Link to="/exercises">{t("exercises.new.cancel")}</Link>
              </Button>
              <Button
                disabled={
                  mut.isPending || !code.trim() || !name.trim() || !categoryId || primaryMuscles.length === 0
                }
                onClick={() => mut.mutate()}
              >
                {mut.isPending ? t("exercises.new.saving") : t("exercises.new.submit")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
