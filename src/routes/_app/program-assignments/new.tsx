import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { assessmentKeys, assignmentKeys } from "@/lib/query-keys";
import { listValidAssessmentsForMemberFn } from "@/server/functions/training-assessments";
import {
  createProgramAssignmentFn,
  listAssignmentWizardOptionsFn,
  previewAssignmentConflictsFn,
} from "@/server/functions/training-assignments";

export const Route = createFileRoute("/_app/program-assignments/new")({
  head: () => ({ meta: [{ title: `Assign Training Program · ${APP_NAME}` }] }),
  component: AssignProgramWizardPage,
});

const STEP_KEYS = [
  "assignments.wizard.step.selectMember",
  "assignments.wizard.step.approvedAssessment",
  "assignments.wizard.step.programVersion",
  "assignments.wizard.step.primaryTrainer",
  "assignments.wizard.step.supportingTrainers",
  "assignments.wizard.step.selectBranch",
  "assignments.wizard.step.startDate",
  "assignments.wizard.step.reviewConflicts",
  "assignments.wizard.step.confirm",
] as const;

function AssignProgramWizardPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("assignments.wizard.pageTitle");

  const qc = useQueryClient();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [memberId, setMemberId] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [primaryTrainerId, setPrimaryTrainerId] = useState("");
  const [supportingTrainerIds, setSupportingTrainerIds] = useState<string[]>([]);
  const [branchId, setBranchId] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [idempotencyKey] = useState(() => `asn-${crypto.randomUUID()}`);

  const optsQ = useQuery({
    queryKey: ["program_assignments", "wizard_options"],
    queryFn: () => listAssignmentWizardOptionsFn({ data: {} }),
  });

  const asmQ = useQuery({
    queryKey: assessmentKeys.validForMember(memberId),
    enabled: Boolean(memberId),
    queryFn: () => listValidAssessmentsForMemberFn({ data: { memberId } }),
  });

  const selectedVersion = (optsQ.data?.publishedVersions ?? []).find(
    (v) => v.versionId === versionId,
  );
  const selectedMember = (optsQ.data?.members ?? []).find((m) => m.id === memberId);
  const selectedAsm = (asmQ.data ?? []).find((a) => a.id === assessmentId);
  const selectedBranch = (optsQ.data?.branches ?? []).find((b) => b.id === branchId);
  const selectedPrimary = (optsQ.data?.trainers ?? []).find((t) => t.id === primaryTrainerId);

  const previewQ = useQuery({
    queryKey: ["program_assignments", "preview", memberId, versionId, startDate],
    enabled: step >= 7 && Boolean(memberId && versionId && startDate),
    queryFn: () =>
      previewAssignmentConflictsFn({
        data: { memberId, sourceVersionId: versionId, startDate },
      }),
  });

  const assignMut = useMutation({
    mutationFn: () => {
      if (!selectedVersion) throw new Error(t("assignments.wizard.error.selectVersion"));
      return createProgramAssignmentFn({
        data: {
          branchId,
          memberId,
          assessmentId,
          sourceProgramId: selectedVersion.programId,
          sourceVersionId: selectedVersion.versionId,
          primaryTrainerId,
          supportingTrainerIds,
          startDate,
          notes: notes.trim() || null,
          idempotencyKey,
        },
      });
    },
    onSuccess: (res) => {
      toast.success(
        t("assignments.wizard.toast.assigned", {
          number: res.assignmentNumber,
          status: formatStatusLabel(res.status, locale, "assignments.status"),
        }),
      );
      void qc.invalidateQueries({ queryKey: assignmentKeys.all() });
      void navigate({
        to: "/program-assignments/$assignmentId",
        params: { assignmentId: res.id },
      });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const canProceed = () => {
    switch (step) {
      case 0:
        return Boolean(memberId);
      case 1:
        return Boolean(assessmentId);
      case 2:
        return Boolean(versionId);
      case 3:
        return Boolean(primaryTrainerId);
      case 4:
        return true;
      case 5:
        return Boolean(branchId);
      case 6:
        return Boolean(startDate);
      default:
        return true;
    }
  };

  return (
    <ProtectedRoute permission="training_programs.assignments.create" screenCode="SCR-ASN-02">
      <div className="space-y-6">
        <PageHeader
          title={t("assignments.wizard.title")}
          description={t("assignments.wizard.subtitle")}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/program-assignments">
                <ArrowLeft className="size-4 rtl:rotate-180" /> {t("assignments.action.cancel")}
              </Link>
            </Button>
          }
        />

        <div className="flex flex-wrap gap-1.5">
          {STEP_KEYS.map((key, idx) => (
            <Badge
              key={key}
              variant={idx === step ? "default" : idx < step ? "secondary" : "outline"}
              className="text-xs"
            >
              {idx + 1}. {t(key)}
            </Badge>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("assignments.wizard.stepHeading", {
                current: step + 1,
                total: STEP_KEYS.length,
                label: t(STEP_KEYS[step] ?? STEP_KEYS[0]),
              })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 0 ? (
              <div className="max-w-md space-y-2">
                <Label>{t("assignments.wizard.field.activeMember")}</Label>
                <Select
                  value={memberId}
                  onValueChange={(v) => {
                    setMemberId(v);
                    setAssessmentId("");
                    const m = (optsQ.data?.members ?? []).find((x) => x.id === v);
                    if (m?.preferredBranchId && !branchId) setBranchId(m.preferredBranchId);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("assignments.wizard.field.activeMemberPlaceholder")} />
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
            ) : null}

            {step === 1 ? (
              <div className="space-y-3">
                {(asmQ.data ?? []).length === 0 ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertTitle>{t("assignments.wizard.noAssessment.title")}</AlertTitle>
                    <AlertDescription>
                      {t("assignments.wizard.noAssessment.description")}{" "}
                      <Link to="/assessments/new" className="underline">
                        {t("assignments.wizard.noAssessment.createLink")}
                      </Link>
                      .
                    </AlertDescription>
                  </Alert>
                ) : (
                  <div className="grid gap-2 md:grid-cols-2">
                    {(asmQ.data ?? []).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setAssessmentId(a.id)}
                        className={`rounded-md border p-3 text-start text-sm transition ${
                          assessmentId === a.id
                            ? "border-primary bg-primary/5 ring-primary ring-1"
                            : "hover:bg-muted/40"
                        }`}
                      >
                        <div className="font-medium">
                          <span dir="ltr">{a.assessmentNumber}</span> ·{" "}
                          {a.primaryGoal ?? t("assignments.wizard.generalGoal")}
                        </div>
                        <div className="text-muted-foreground text-xs">
                          {t("assignments.wizard.assessmentMeta", {
                            level: formatStatusLabel(a.fitnessLevel, locale, "assessments.level"),
                            date: formatLocaleDate(a.assessmentDate, locale),
                            expires: a.expiresAt
                              ? formatLocaleDate(a.expiresAt.slice(0, 10), locale)
                              : t("assignments.wizard.neverExpires"),
                          })}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {step === 2 ? (
              <div className="grid gap-2 md:grid-cols-2">
                {(optsQ.data?.publishedVersions ?? []).map((v) => (
                  <button
                    key={v.versionId}
                    type="button"
                    onClick={() => setVersionId(v.versionId)}
                    className={`rounded-md border p-3 text-start text-sm transition ${
                      versionId === v.versionId
                        ? "border-primary bg-primary/5 ring-primary ring-1"
                        : "hover:bg-muted/40"
                    }`}
                  >
                    <div className="font-medium">
                      {t("assignments.wizard.versionTitle", {
                        program: v.programName,
                        version: v.versionNumber,
                        title: v.title,
                      })}
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {t("assignments.wizard.versionMeta", {
                        weeks: formatLocaleNumber(v.durationWeeks, locale),
                        days: v.trainingDays.join(", ") || t("assignments.wizard.tbd"),
                        goals: v.goals.join(", ") || "—",
                      })}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 3 ? (
              <div className="max-w-md space-y-2">
                <Label>{t("assignments.wizard.field.primaryTrainer")}</Label>
                <Select
                  value={primaryTrainerId}
                  onValueChange={(v) => {
                    setPrimaryTrainerId(v);
                    setSupportingTrainerIds((prev) => prev.filter((x) => x !== v));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={t("assignments.wizard.field.primaryTrainerPlaceholder")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.trainers ?? []).map((tItem) => (
                      <SelectItem key={tItem.id} value={tItem.id}>
                        {tItem.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {step === 4 ? (
              <div className="space-y-2">
                <Label>{t("assignments.wizard.field.supportingTrainers")}</Label>
                <div className="grid gap-2 md:grid-cols-2">
                  {(optsQ.data?.trainers ?? [])
                    .filter((tItem) => tItem.id !== primaryTrainerId)
                    .map((tItem) => (
                      <label
                        key={tItem.id}
                        className="flex items-center gap-2 rounded-md border p-3 text-sm"
                      >
                        <Checkbox
                          checked={supportingTrainerIds.includes(tItem.id)}
                          onCheckedChange={() =>
                            setSupportingTrainerIds((prev) =>
                              prev.includes(tItem.id)
                                ? prev.filter((x) => x !== tItem.id)
                                : [...prev, tItem.id],
                            )
                          }
                        />
                        {tItem.name}
                      </label>
                    ))}
                </div>
              </div>
            ) : null}

            {step === 5 ? (
              <div className="max-w-md space-y-2">
                <Label>{t("assignments.wizard.field.branch")}</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("assignments.wizard.field.branchPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.branches ?? []).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} (<span dir="ltr">{b.code}</span>)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {step === 6 ? (
              <div className="max-w-md space-y-3">
                <div className="space-y-1.5">
                  <Label>{t("assignments.wizard.field.startDate")}</Label>
                  <Input
                    type="date"
                    dir="ltr"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    {t("assignments.wizard.field.startDateHelp")}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>{t("assignments.wizard.field.notes")}</Label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
            ) : null}

            {step === 7 || step === 8 ? (
              <div className="space-y-4">
                <div className="grid gap-3 rounded-md border p-4 text-sm md:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.member")}{" "}
                    </span>
                    <strong>{selectedMember?.fullName}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.assessment")}{" "}
                    </span>
                    <strong dir="ltr">{selectedAsm?.assessmentNumber}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.programSnapshot")}{" "}
                    </span>
                    <strong>
                      {selectedVersion?.programName}{" "}
                      <span dir="ltr">(V{selectedVersion?.versionNumber})</span>
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.duration")}{" "}
                    </span>
                    <strong>
                      {t("assignments.wizard.summary.weeksCount", {
                        weeks: formatLocaleNumber(selectedVersion?.durationWeeks, locale),
                      })}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.dates")}{" "}
                    </span>
                    <strong dir="ltr">
                      {formatLocaleDate(startDate, locale)} →{" "}
                      {previewQ.data?.plannedEndDate
                        ? formatLocaleDate(previewQ.data.plannedEndDate, locale)
                        : "..."}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.initialStatus")}{" "}
                    </span>
                    <Badge>
                      {previewQ.data?.initialStatus
                        ? formatStatusLabel(previewQ.data.initialStatus, locale, "assignments.status")
                        : "..."}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.primaryTrainer")}{" "}
                    </span>
                    <strong>{selectedPrimary?.name}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assignments.wizard.summary.branch")}{" "}
                    </span>
                    <strong>{selectedBranch?.name}</strong>
                  </div>
                </div>

                {(previewQ.data?.existingActiveCount ?? 0) > 0 ? (
                  <Alert>
                    <AlertTitle>
                      {t("assignments.wizard.activeOverlap.title", {
                        count: formatLocaleNumber(previewQ.data?.existingActiveCount ?? 0, locale),
                      })}
                    </AlertTitle>
                    <AlertDescription>
                      {t("assignments.wizard.activeOverlap.description", {
                        programs:
                          previewQ.data?.existingActivePrograms
                            .map((p) => p.programName)
                            .join(", ") ?? "",
                      })}
                    </AlertDescription>
                  </Alert>
                ) : null}

                {(previewQ.data?.warnings ?? []).length > 0 ? (
                  <div className="space-y-2">
                    {previewQ.data?.warnings.map((w, i) => (
                      <Alert
                        key={i}
                        variant={w.severity === "high" ? "destructive" : "default"}
                      >
                        <AlertTriangle className="size-4" />
                        <AlertTitle>
                          {formatStatusLabel(w.code, locale, "assignments.conflict")}
                        </AlertTitle>
                        <AlertDescription>{w.message}</AlertDescription>
                      </Alert>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex justify-between border-t pt-4">
              <Button
                variant="outline"
                disabled={step === 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                <ArrowLeft className="size-4 rtl:rotate-180" /> {t("assignments.action.previous")}
              </Button>
              {step < STEP_KEYS.length - 1 ? (
                <Button
                  disabled={!canProceed()}
                  onClick={() => setStep((s) => Math.min(STEP_KEYS.length - 1, s + 1))}
                >
                  {t("assignments.action.next")} <ArrowRight className="size-4 rtl:rotate-180" />
                </Button>
              ) : (
                <Button disabled={assignMut.isPending} onClick={() => assignMut.mutate()}>
                  <CheckCircle2 className="size-4" />
                  {assignMut.isPending
                    ? t("assignments.action.assigning")
                    : t("assignments.action.confirm")}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
