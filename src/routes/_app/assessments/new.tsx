import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { assessmentKeys } from "@/lib/query-keys";
import {
  createAssessmentFn,
  listAssessmentFormOptionsFn,
} from "@/server/functions/training-assessments";

export const Route = createFileRoute("/_app/assessments/new")({
  head: () => ({ meta: [{ title: `New Assessment · ${APP_NAME}` }] }),
  component: NewAssessmentPage,
});

const DAY_NUMBERS = [1, 2, 3, 4, 5, 6, 7] as const;

function NewAssessmentPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("assessments.new.pageTitle");

  const qc = useQueryClient();
  const navigate = useNavigate();

  const optsQ = useQuery({
    queryKey: ["assessments", "options"],
    queryFn: () => listAssessmentFormOptionsFn({ data: {} }),
  });

  const [branchId, setBranchId] = useState("");
  const [memberId, setMemberId] = useState("");
  const [assessmentDate, setAssessmentDate] = useState(new Date().toISOString().slice(0, 10));
  const [fitnessLevel, setFitnessLevel] = useState("beginner");
  const [primaryGoalId, setPrimaryGoalId] = useState("");
  const [trainingExperience, setTrainingExperience] = useState("");
  const [prefDays, setPrefDays] = useState<number[]>([1, 3, 5]);
  const [prefDuration, setPrefDuration] = useState("60");
  const [trainerNotes, setTrainerNotes] = useState("");
  const [recommendations, setRecommendations] = useState("");
  const [metrics, setMetrics] = useState<
    Array<{ code: string; label: string; category: string; value: string; unit: string }>
  >([
    {
      code: "weight_kg",
      label: t("assessments.new.metrics.bodyWeight"),
      category: "physical",
      value: "",
      unit: "kg",
    },
    {
      code: "height_cm",
      label: t("assessments.new.metrics.height"),
      category: "physical",
      value: "",
      unit: "cm",
    },
  ]);

  const mut = useMutation({
    mutationFn: () =>
      createAssessmentFn({
        data: {
          branchId,
          memberId,
          assessmentDate,
          fitnessLevel: fitnessLevel as "beginner",
          primaryGoalId,
          trainingExperience: trainingExperience.trim() || null,
          preferredTrainingDays: prefDays,
          preferredSessionDurationMinutes: Number(prefDuration) || null,
          trainerNotes: trainerNotes.trim() || null,
          recommendations: recommendations.trim() || null,
          secondaryGoalIds: [],
          metrics: metrics
            .filter((m) => m.value.trim() !== "")
            .map((m) => ({
              metricCategory: m.category as "physical",
              metricCode: m.code.trim() || "metric",
              label: m.label.trim() || m.code,
              numericValue: Number.isNaN(Number(m.value)) ? null : Number(m.value),
              textValue: Number.isNaN(Number(m.value)) ? m.value : null,
              unit: m.unit || null,
            })),
        },
      }),
    onSuccess: (res) => {
      toast.success(t("assessments.new.toast.created", { number: res.assessmentNumber }));
      void qc.invalidateQueries({ queryKey: assessmentKeys.all() });
      void navigate({ to: "/assessments/$assessmentId", params: { assessmentId: res.id } });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  return (
    <ProtectedRoute permission="training_programs.assessments.create" screenCode="SCR-ASM-02">
      <div className="space-y-6">
        <PageHeader
          title={t("assessments.new.title")}
          description={t("assessments.new.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/assessments">
                <ArrowLeft className="size-4 rtl:rotate-180" /> {t("assessments.action.back")}
              </Link>
            </Button>
          }
        />

        <Card>
          <CardContent className="space-y-6 pt-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.member")}</Label>
                <Select
                  value={memberId}
                  onValueChange={(v) => {
                    setMemberId(v);
                    const m = (optsQ.data?.members ?? []).find((x) => x.id === v);
                    if (m?.preferredBranchId && !branchId) setBranchId(m.preferredBranchId);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("assessments.new.field.memberPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.members ?? []).map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.fullName} (<span dir="ltr">{m.memberNumber}</span>)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.branch")}</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("assessments.new.field.branchPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.branches ?? []).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.date")}</Label>
                <Input
                  type="date"
                  dir="ltr"
                  value={assessmentDate}
                  onChange={(e) => setAssessmentDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.fitnessLevel")}</Label>
                <Select value={fitnessLevel} onValueChange={setFitnessLevel}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="beginner">{t("assessments.level.beginner")}</SelectItem>
                    <SelectItem value="intermediate">
                      {t("assessments.level.intermediate")}
                    </SelectItem>
                    <SelectItem value="advanced">{t("assessments.level.advanced")}</SelectItem>
                    <SelectItem value="all_levels">{t("assessments.level.all_levels")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.primaryGoal")}</Label>
                <Select value={primaryGoalId} onValueChange={setPrimaryGoalId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("assessments.new.field.primaryGoalPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.goals ?? []).map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.sessionDuration")}</Label>
                <Input
                  type="number"
                  dir="ltr"
                  min={10}
                  max={300}
                  value={prefDuration}
                  onChange={(e) => setPrefDuration(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>{t("assessments.new.field.preferredDays")}</Label>
              <div className="flex flex-wrap gap-3">
                {DAY_NUMBERS.map((dayNum) => (
                  <label key={dayNum} className="flex items-center gap-1.5 text-sm">
                    <Checkbox
                      checked={prefDays.includes(dayNum)}
                      onCheckedChange={() =>
                        setPrefDays((prev) =>
                          prev.includes(dayNum)
                            ? prev.filter((x) => x !== dayNum)
                            : [...prev, dayNum],
                        )
                      }
                    />
                    {t(`assessments.day.${dayNum}`)}
                  </label>
                ))}
              </div>
            </div>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-sm">{t("assessments.new.metrics.title")}</CardTitle>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setMetrics((prev) => [
                      ...prev,
                      { code: "metric", label: "", category: "physical", value: "", unit: "" },
                    ])
                  }
                >
                  <Plus className="size-4" /> {t("assessments.action.addMetric")}
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {metrics.map((m, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <Input
                      className="col-span-4"
                      placeholder={t("assessments.new.metrics.labelPlaceholder")}
                      value={m.label}
                      onChange={(e) =>
                        setMetrics((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                        )
                      }
                    />
                    <Input
                      className="col-span-3"
                      dir="ltr"
                      placeholder={t("assessments.new.metrics.valuePlaceholder")}
                      value={m.value}
                      onChange={(e) =>
                        setMetrics((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)),
                        )
                      }
                    />
                    <Input
                      className="col-span-3"
                      dir="ltr"
                      placeholder={t("assessments.new.metrics.unitPlaceholder")}
                      value={m.unit}
                      onChange={(e) =>
                        setMetrics((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)),
                        )
                      }
                    />
                    <Button
                      className="col-span-2"
                      size="icon"
                      variant="ghost"
                      aria-label={t("assessments.action.removeMetric")}
                      onClick={() => setMetrics((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="text-destructive size-4" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.experience")}</Label>
                <Textarea
                  value={trainingExperience}
                  onChange={(e) => setTrainingExperience(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t("assessments.new.field.trainerNotes")}</Label>
                <Textarea value={trainerNotes} onChange={(e) => setTrainerNotes(e.target.value)} />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label>{t("assessments.new.field.recommendations")}</Label>
                <Textarea
                  value={recommendations}
                  onChange={(e) => setRecommendations(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button asChild variant="outline">
                <Link to="/assessments">{t("assessments.action.cancel")}</Link>
              </Button>
              <Button
                disabled={mut.isPending || !branchId || !memberId || !primaryGoalId}
                onClick={() => mut.mutate()}
              >
                {mut.isPending ? t("assessments.action.saving") : t("assessments.action.saveDraft")}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
