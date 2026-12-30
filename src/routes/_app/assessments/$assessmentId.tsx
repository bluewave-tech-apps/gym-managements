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
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDate,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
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
  const { t, locale } = useI18n();
  useDocumentTitle("assessments.detail.pageTitle");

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
      toast.success(t("assessments.detail.toast.submitted"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const approveMut = useMutation({
    mutationFn: () => approveAssessmentFn({ data: { assessmentId } }),
    onSuccess: () => {
      toast.success(t("assessments.detail.toast.approved"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const rejectMut = useMutation({
    mutationFn: () => rejectAssessmentFn({ data: { assessmentId, reason: rejectReason.trim() } }),
    onSuccess: () => {
      toast.success(t("assessments.detail.toast.rejected"));
      invalidate();
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const reassessMut = useMutation({
    mutationFn: () => createReassessmentFn({ data: { sourceAssessmentId: assessmentId } }),
    onSuccess: (res) => {
      toast.success(t("assessments.detail.toast.reassessed"));
      invalidate();
      void navigate({ to: "/assessments/$assessmentId", params: { assessmentId: res.id } });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;

  return (
    <ProtectedRoute permission="training_programs.assessments.view" screenCode="SCR-ASM-03">
      <div className="space-y-6">
        <PageHeader
          title={
            a
              ? t("assessments.detail.titleWithCode", { number: a.assessmentNumber })
              : t("assessments.detail.defaultTitle")
          }
          description={
            a ? `${a.memberName} (${a.memberNumber}) · ${a.branchName}` : t("common.loading")
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/assessments">
                  <ArrowLeft className="size-4 rtl:rotate-180" /> {t("assessments.action.back")}
                </Link>
              </Button>
              {a?.status === "draft" ? (
                <PermissionGuard permission="training_programs.assessments.submit">
                  <Button
                    size="sm"
                    disabled={submitMut.isPending}
                    onClick={() => submitMut.mutate()}
                  >
                    <Send className="size-4 rtl:rotate-180" /> {t("assessments.action.submit")}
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
                    <RefreshCw className="size-4" /> {t("assessments.action.reassess")}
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
                <AlertTitle>{t("assessments.detail.medical.title")}</AlertTitle>
                <AlertDescription>
                  {a.medicalSummary.notesPreview ?? t("assessments.detail.medical.defaultNotes")} ·{" "}
                  {t("assessments.detail.medical.clearance", {
                    status: formatStatusLabel(
                      a.medicalSummary.clearanceStatus ?? "unknown",
                      locale,
                      "assessments.clearance",
                    ),
                  })}
                </AlertDescription>
              </Alert>
            ) : null}

            {a.status === "submitted" ? (
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
                  <PermissionGuard permission="training_programs.assessments.approve">
                    <Button disabled={approveMut.isPending} onClick={() => approveMut.mutate()}>
                      <CheckCircle2 className="size-4" /> {t("assessments.action.approve")}
                    </Button>
                  </PermissionGuard>
                  <PermissionGuard permission="training_programs.assessments.reject">
                    <div className="flex flex-1 gap-2">
                      <Input
                        placeholder={t("assessments.detail.rejectPlaceholder")}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                      />
                      <Button
                        variant="destructive"
                        disabled={rejectMut.isPending || rejectReason.trim().length < 3}
                        onClick={() => rejectMut.mutate()}
                      >
                        <XCircle className="size-4" /> {t("assessments.action.reject")}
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
                    {t("assessments.detail.summaryTitle")}
                    <Badge variant={a.status === "approved" ? "default" : "outline"}>
                      {formatStatusLabel(a.status, locale, "assessments.status")}
                    </Badge>
                    {a.isValidForAssignment ? (
                      <Badge variant="secondary">
                        {t("assessments.badge.validForAssignment")}
                      </Badge>
                    ) : a.isExpired ? (
                      <Badge variant="destructive">{t("assessments.badge.expired")}</Badge>
                    ) : null}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div>
                    <span className="text-muted-foreground">{t("assessments.detail.goals")} </span>
                    {a.goals
                      .map(
                        (g) =>
                          `${g.name} (${formatStatusLabel(g.priority, locale, "assessments.priority")})`,
                      )
                      .join(", ") || "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assessments.detail.experience")}{" "}
                    </span>
                    {a.trainingExperience ?? "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assessments.detail.trainerNotes")}{" "}
                    </span>
                    {a.trainerNotes ?? "—"}
                  </div>
                  <div>
                    <span className="text-muted-foreground">
                      {t("assessments.detail.recommendations")}{" "}
                    </span>
                    {a.recommendations ?? "—"}
                  </div>
                  {a.rejectionReason ? (
                    <div className="text-destructive">
                      {t("assessments.detail.rejectionReason", { reason: a.rejectionReason })}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card className="h-fit">
                <CardHeader>
                  <CardTitle className="text-base">
                    {t("assessments.detail.validityTitle")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {t("assessments.detail.field.date")}
                    </span>
                    <span dir="ltr">{formatLocaleDate(a.assessmentDate, locale)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {t("assessments.detail.field.fitnessLevel")}
                    </span>
                    <span>
                      {formatStatusLabel(a.fitnessLevel, locale, "assessments.level")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {t("assessments.detail.field.expires")}
                    </span>
                    <span dir={a.expiresAt ? "ltr" : undefined}>
                      {a.expiresAt
                        ? formatLocaleDate(a.expiresAt.slice(0, 10), locale)
                        : t("assessments.detail.field.noExpiry")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {t("assessments.detail.field.programsAssigned")}
                    </span>
                    <span dir="ltr">{formatLocaleNumber(a.assignmentCount, locale)}</span>
                  </div>
                  {a.metrics.length > 0 ? (
                    <div className="space-y-1 border-t pt-2">
                      {a.metrics.map((m) => (
                        <div key={m.id} className="flex justify-between">
                          <span className="text-muted-foreground">{m.label}</span>
                          <span dir="ltr">
                            {m.numericValue !== null && m.numericValue !== undefined
                              ? formatLocaleNumber(m.numericValue, locale)
                              : m.textValue}{" "}
                            {m.unit ?? ""}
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
