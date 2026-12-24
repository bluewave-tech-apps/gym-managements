import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CheckCircle2, RefreshCw, Send, ShieldAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/errors";
import { assessmentKeys } from "@/lib/query-keys";
import {
  approveAssessmentFn,
  createReassessmentFn,
  getAssessmentFn,
  rejectAssessmentFn,
  submitAssessmentFn,
} from "@/server/functions/training-assessments";

export const Route = createFileRoute("/_app/assessments/$assessmentId")({
  head: () => ({ meta: [{ title: `Assessment Details · ${APP_NAME}` }] }),
  component: AssessmentDetailPage,
});

function AssessmentDetailPage() {
  const { assessmentId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [rejectReason, setRejectReason] = useState("");

  const q = useQuery({
    queryKey: assessmentKeys.detail(assessmentId),
    queryFn: () => getAssessmentFn({ data: { assessmentId } }),
  });

  const invalidate = () => void qc.invalidateQueries({ queryKey: assessmentKeys.all() });

  const submitMut = useMutation({
    mutationFn: () => submitAssessmentFn({ data: { assessmentId } }),
    onSuccess: () => {
      toast.success("Assessment submitted for approval.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const approveMut = useMutation({
    mutationFn: () => approveAssessmentFn({ data: { assessmentId } }),
    onSuccess: () => {
      toast.success("Assessment approved.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const rejectMut = useMutation({
    mutationFn: () => rejectAssessmentFn({ data: { assessmentId, reason: rejectReason.trim() } }),
    onSuccess: () => {
      toast.success("Assessment rejected.");
      invalidate();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const reassessMut = useMutation({
    mutationFn: () => createReassessmentFn({ data: { sourceAssessmentId: assessmentId } }),
    onSuccess: (res) => {
      toast.success("Reassessment draft created.");
      invalidate();
      void navigate({ to: "/assessments/$assessmentId", params: { assessmentId: res.id } });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;

  return (
    <ProtectedRoute permission="training_programs.assessments.view" screenCode="SCR-ASM-03">
      <div className="space-y-6">
        <PageHeader
          title={a ? `Assessment ${a.assessmentNumber}` : "Assessment Details"}
          description={a ? `${a.memberName} (${a.memberNumber}) · ${a.branchName}` : "Loading..."}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/assessments">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> Back
                </Link>
              </Button>
              {a?.status === "draft" ? (
                <PermissionGuard permission="training_programs.assessments.submit">
                  <Button size="sm" disabled={submitMut.isPending} onClick={() => submitMut.mutate()}>
                    <Send className="size-4" /> Submit
                  </Button>
                </PermissionGuard>
              ) : null}
              {a?.status === "approved" || a?.status === "rejected" ? (
                <PermissionGuard permission="training_programs.assessments.create">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={reassessMut.isPending}
                    onClick={() => reassessMut.mutate()}
                  >
                    <RefreshCw className="size-4" /> New Reassessment
                  </Button>
                </PermissionGuard>
              ) : null}
            </div>
          }
        />

        {a ? (
          <div className="space-y-4">
            {a.medicalSummary.visible && a.medicalSummary.hasMedicalFlags ? (
              <Alert variant="destructive">
                <ShieldAlert className="size-4" />
                <AlertTitle>Medical Profile Flags (Read-Only Reference)</AlertTitle>
                <AlertDescription>
                  {a.medicalSummary.notesPreview ?? "Member has recorded medical flags."} · Clearance:{" "}
                  {a.medicalSummary.clearanceStatus ?? "unknown"}
                </AlertDescription>
              </Alert>
            ) : null}

            {a.status === "submitted" ? (
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
                  <PermissionGuard permission="training_programs.assessments.approve">
                    <Button disabled={approveMut.isPending} onClick={() => approveMut.mutate()}>
                      <CheckCircle2 className="size-4" /> Approve Assessment
                    </Button>
                  </PermissionGuard>
                  <PermissionGuard permission="training_programs.assessments.reject">
                    <div className="flex flex-1 gap-2">
                      <Input
                        placeholder="Rejection reason..."
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                      />
                      <Button
                        variant="destructive"
                        disabled={rejectMut.isPending || rejectReason.trim().length < 3}
                        onClick={() => rejectMut.mutate()}
                      >
                        <XCircle className="size-4" /> Reject
                      </Button>
                    </div>
                  </PermissionGuard>
                </CardContent>
              </Card>
            ) : null}

            <div className="grid gap-4 md:grid-cols-3">
              <Card className="md:col-span-2">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    Summary
                    <Badge variant={a.status === "approved" ? "default" : "outline"} className="capitalize">
                      {a.status}
                    </Badge>
                    {a.isValidForAssignment ? (
                      <Badge variant="secondary">Valid for Assignment</Badge>
                    ) : a.isExpired ? (
                      <Badge variant="destructive">Expired</Badge>
                    ) : null}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div>
                    <span className="text-muted-foreground">Goals: </span>
                    {a.goals.map((g) => `${g.name} (${g.priority})`).join(", ") || "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">Experience: </span>
                    {a.trainingExperience ?? "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">Trainer Notes: </span>
                    {a.trainerNotes ?? "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">Recommendations: </span>
                    {a.recommendations ?? "—"}
                  </div>
                  {a.rejectionReason ? (
                    <div className="text-destructive">Rejection Reason: {a.rejectionReason}</div>
                  ) : null}
                </CardContent>
              </Card>

              <Card className="h-fit">
                <CardHeader>
                  <CardTitle className="text-base">Validity & Metrics</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Date</span>
                    <span>{a.assessmentDate}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Fitness Level</span>
                    <span className="capitalize">{a.fitnessLevel.replace("_", " ")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Expires</span>
                    <span>{a.expiresAt ? a.expiresAt.slice(0, 10) : "No automatic expiry"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Programs Assigned</span>
                    <span>{a.assignmentCount}</span>
                  </div>
                  {a.metrics.length > 0 ? (
                    <div className="space-y-1 border-t pt-2">
                      {a.metrics.map((m) => (
                        <div key={m.id} className="flex justify-between">
                          <span className="text-muted-foreground">{m.label}</span>
                          <span>
                            {m.numericValue ?? m.textValue} {m.unit ?? ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
