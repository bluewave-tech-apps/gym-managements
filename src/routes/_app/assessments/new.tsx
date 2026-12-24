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
import { getErrorMessage } from "@/lib/errors";
import { assessmentKeys } from "@/lib/query-keys";
import {
  createAssessmentFn,
  listAssessmentFormOptionsFn,
} from "@/server/functions/training-assessments";

export const Route = createFileRoute("/_app/assessments/new")({
  head: () => ({ meta: [{ title: `New Assessment · ${APP_NAME}` }] }),
  component: NewAssessmentPage,
});

const DAYS = [
  { n: 1, label: "Mon" },
  { n: 2, label: "Tue" },
  { n: 3, label: "Wed" },
  { n: 4, label: "Thu" },
  { n: 5, label: "Fri" },
  { n: 6, label: "Sat" },
  { n: 7, label: "Sun" },
];

function NewAssessmentPage() {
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
    { code: "weight_kg", label: "Body Weight", category: "physical", value: "", unit: "kg" },
    { code: "height_cm", label: "Height", category: "physical", value: "", unit: "cm" },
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
      toast.success(`Created assessment ${res.assessmentNumber}.`);
      void qc.invalidateQueries({ queryKey: assessmentKeys.all() });
      void navigate({ to: "/assessments/$assessmentId", params: { assessmentId: res.id } });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <ProtectedRoute permission="training_programs.assessments.create" screenCode="SCR-ASM-02">
      <div className="space-y-6">
        <PageHeader
          title="New Member Assessment"
          description="Record member baseline metrics, goals, and schedule preferences before assigning a program."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/assessments">
                <ArrowLeft className="size-4 rtl:rotate-180" /> Back
              </Link>
            </Button>
          }
        />

        <Card>
          <CardContent className="space-y-6 pt-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Member *</Label>
                <Select
                  value={memberId}
                  onValueChange={(v) => {
                    setMemberId(v);
                    const m = (optsQ.data?.members ?? []).find((x) => x.id === v);
                    if (m?.preferredBranchId && !branchId) setBranchId(m.preferredBranchId);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select member" />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.members ?? []).map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.fullName} ({m.memberNumber})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Branch *</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select branch" />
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
                <Label>Assessment Date *</Label>
                <Input
                  type="date"
                  value={assessmentDate}
                  onChange={(e) => setAssessmentDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Fitness Level *</Label>
                <Select value={fitnessLevel} onValueChange={setFitnessLevel}>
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
              <div className="space-y-1.5">
                <Label>Primary Goal *</Label>
                <Select value={primaryGoalId} onValueChange={setPrimaryGoalId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select primary goal" />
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
                <Label>Preferred Session Duration (min)</Label>
                <Input
                  type="number"
                  min={10}
                  max={300}
                  value={prefDuration}
                  onChange={(e) => setPrefDuration(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Preferred Training Days</Label>
              <div className="flex flex-wrap gap-3">
                {DAYS.map((d) => (
                  <label key={d.n} className="flex items-center gap-1.5 text-sm">
                    <Checkbox
                      checked={prefDays.includes(d.n)}
                      onCheckedChange={() =>
                        setPrefDays((prev) =>
                          prev.includes(d.n) ? prev.filter((x) => x !== d.n) : [...prev, d.n],
                        )
                      }
                    />
                    {d.label}
                  </label>
                ))}
              </div>
            </div>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-sm">Measurements & Fitness Metrics</CardTitle>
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
                  <Plus className="size-4" /> Add Metric
                </Button>
              </CardHeader>
              <CardContent className="space-y-2">
                {metrics.map((m, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <Input
                      className="col-span-4"
                      placeholder="Label"
                      value={m.label}
                      onChange={(e) =>
                        setMetrics((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                        )
                      }
                    />
                    <Input
                      className="col-span-3"
                      placeholder="Value"
                      value={m.value}
                      onChange={(e) =>
                        setMetrics((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)),
                        )
                      }
                    />
                    <Input
                      className="col-span-3"
                      placeholder="Unit (kg, cm, %)"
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
                <Label>Training Experience</Label>
                <Textarea
                  value={trainingExperience}
                  onChange={(e) => setTrainingExperience(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Trainer Notes</Label>
                <Textarea value={trainerNotes} onChange={(e) => setTrainerNotes(e.target.value)} />
              </div>
              <div className="space-y-1.5 md:col-span-2">
                <Label>Recommendations</Label>
                <Textarea
                  value={recommendations}
                  onChange={(e) => setRecommendations(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button asChild variant="outline">
                <Link to="/assessments">Cancel</Link>
              </Button>
              <Button
                disabled={mut.isPending || !branchId || !memberId || !primaryGoalId}
                onClick={() => mut.mutate()}
              >
                {mut.isPending ? "Saving..." : "Save Draft Assessment"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
