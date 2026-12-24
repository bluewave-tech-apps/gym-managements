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
import { getErrorMessage } from "@/lib/errors";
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

const STEPS = [
  "Select Member",
  "Approved Assessment",
  "Program & Version",
  "Primary Trainer",
  "Supporting Trainers",
  "Select Branch",
  "Manual Start Date",
  "Review Snapshot & Conflicts",
  "Confirm Assignment",
];

function AssignProgramWizardPage() {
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
      if (!selectedVersion) throw new Error("Select a published program version.");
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
      toast.success(`Assigned program ${res.assignmentNumber} (${res.status}).`);
      void qc.invalidateQueries({ queryKey: assignmentKeys.all() });
      void navigate({
        to: "/program-assignments/$assignmentId",
        params: { assignmentId: res.id },
      });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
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
          title="Assign Training Program"
          description="9-step wizard to clone an immutable published program version into a personalized member snapshot."
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to="/program-assignments">
                <ArrowLeft className="size-4 rtl:rotate-180" /> Cancel
              </Link>
            </Button>
          }
        />

        <div className="flex flex-wrap gap-1.5">
          {STEPS.map((label, idx) => (
            <Badge
              key={label}
              variant={idx === step ? "default" : idx < step ? "secondary" : "outline"}
              className="text-xs"
            >
              {idx + 1}. {label}
            </Badge>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Step {step + 1} of {STEPS.length}: {STEPS[step]}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 0 ? (
              <div className="max-w-md space-y-2">
                <Label>Active Member *</Label>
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
                    <SelectValue placeholder="Choose a member..." />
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
            ) : null}

            {step === 1 ? (
              <div className="space-y-3">
                {(asmQ.data ?? []).length === 0 ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="size-4" />
                    <AlertTitle>No valid approved assessment found</AlertTitle>
                    <AlertDescription>
                      This member needs an approved, non-expired assessment before a program can be
                      assigned.{" "}
                      <Link to="/assessments/new" className="underline">
                        Create an assessment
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
                          {a.assessmentNumber} · {a.primaryGoal ?? "General"}
                        </div>
                        <div className="text-muted-foreground text-xs">
                          Level: {a.fitnessLevel} · Date: {a.assessmentDate} · Expires:{" "}
                          {a.expiresAt ? a.expiresAt.slice(0, 10) : "Never"}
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
                      {v.programName} — V{v.versionNumber} ({v.title})
                    </div>
                    <div className="text-muted-foreground text-xs">
                      {v.durationWeeks} weeks · Days {v.trainingDays.join(", ") || "TBD"} ·{" "}
                      {v.goals.join(", ") || "—"}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}

            {step === 3 ? (
              <div className="max-w-md space-y-2">
                <Label>Primary Trainer (Mandatory) *</Label>
                <Select
                  value={primaryTrainerId}
                  onValueChange={(v) => {
                    setPrimaryTrainerId(v);
                    setSupportingTrainerIds((prev) => prev.filter((x) => x !== v));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose primary trainer..." />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.trainers ?? []).map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {step === 4 ? (
              <div className="space-y-2">
                <Label>Supporting Trainers (Optional)</Label>
                <div className="grid gap-2 md:grid-cols-2">
                  {(optsQ.data?.trainers ?? [])
                    .filter((t) => t.id !== primaryTrainerId)
                    .map((t) => (
                      <label
                        key={t.id}
                        className="flex items-center gap-2 rounded-md border p-3 text-sm"
                      >
                        <Checkbox
                          checked={supportingTrainerIds.includes(t.id)}
                          onCheckedChange={() =>
                            setSupportingTrainerIds((prev) =>
                              prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                            )
                          }
                        />
                        {t.name}
                      </label>
                    ))}
                </div>
              </div>
            ) : null}

            {step === 5 ? (
              <div className="max-w-md space-y-2">
                <Label>Branch *</Label>
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose branch..." />
                  </SelectTrigger>
                  <SelectContent>
                    {(optsQ.data?.branches ?? []).map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {step === 6 ? (
              <div className="max-w-md space-y-3">
                <div className="space-y-1.5">
                  <Label>Manual Start Date *</Label>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    Future start dates create a <strong>Scheduled</strong> program. Today or past
                    start dates activate immediately.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>Assignment Notes</Label>
                  <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
            ) : null}

            {step === 7 || step === 8 ? (
              <div className="space-y-4">
                <div className="grid gap-3 rounded-md border p-4 text-sm md:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">Member: </span>
                    <strong>{selectedMember?.fullName}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Assessment: </span>
                    <strong>{selectedAsm?.assessmentNumber}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Program Snapshot: </span>
                    <strong>
                      {selectedVersion?.programName} (V{selectedVersion?.versionNumber})
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Duration: </span>
                    <strong>{selectedVersion?.durationWeeks} weeks</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Start → Planned End: </span>
                    <strong>
                      {startDate} → {previewQ.data?.plannedEndDate ?? "..."}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Initial Status: </span>
                    <Badge className="capitalize">{previewQ.data?.initialStatus ?? "..."}</Badge>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Primary Trainer: </span>
                    <strong>{selectedPrimary?.name}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Branch: </span>
                    <strong>{selectedBranch?.name}</strong>
                  </div>
                </div>

                {(previewQ.data?.existingActiveCount ?? 0) > 0 ? (
                  <Alert>
                    <AlertTitle>
                      Member already has {previewQ.data?.existingActiveCount} active/scheduled
                      program(s)
                    </AlertTitle>
                    <AlertDescription>
                      Multiple active programs are allowed. Existing programs will NOT be cancelled:{" "}
                      {previewQ.data?.existingActivePrograms.map((p) => p.programName).join(", ")}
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
                        <AlertTitle>{w.code.replace(/_/g, " ")}</AlertTitle>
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
                <ArrowLeft className="size-4 rtl:rotate-180" /> Previous
              </Button>
              {step < STEPS.length - 1 ? (
                <Button
                  disabled={!canProceed()}
                  onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                >
                  Next <ArrowRight className="size-4 rtl:rotate-180" />
                </Button>
              ) : (
                <Button disabled={assignMut.isPending} onClick={() => assignMut.mutate()}>
                  <CheckCircle2 className="size-4" />
                  {assignMut.isPending ? "Assigning Snapshot..." : "Confirm Assignment"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
