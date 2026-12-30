import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { PageHeader } from "@/components/shared/page-header";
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
import { Switch } from "@/components/ui/switch";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { programKeys } from "@/lib/query-keys";
import {
  getTrainingSettingsFn,
  updateTrainingSettingsFn,
} from "@/server/functions/training-settings";
import type { EffectiveTrainingSettings } from "@/server/training-programs/settings";

export const Route = createFileRoute("/_app/settings/training-programs")({
  head: () => ({ meta: [{ title: `Training Settings · ${APP_NAME}` }] }),
  component: TrainingSettingsPage,
});

function TrainingSettingsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("training.settings.pageTitle");

  const qc = useQueryClient();
  const q = useQuery({
    queryKey: programKeys.settings(null),
    queryFn: () => getTrainingSettingsFn({ data: {} }),
  });
  const [form, setForm] = useState<EffectiveTrainingSettings | null>(null);

  useEffect(() => {
    if (q.data && !form) setForm(q.data);
  }, [q.data, form]);

  const mut = useMutation({
    mutationFn: () => {
      if (!form) throw new Error(t("training.settings.notLoaded"));
      const { notificationPreferences: _np, ...rest } = form;
      return updateTrainingSettingsFn({ data: rest });
    },
    onSuccess: () => {
      toast.success(t("training.settings.savedToast"));
      void qc.invalidateQueries({ queryKey: programKeys.settings(null) });
    },
    onError: (e) => toast.error(translateValidationError(getLocalizedErrorMessage(e, locale), locale)),
  });

  const toggle = (key: keyof EffectiveTrainingSettings) =>
    setForm((prev) => (prev ? { ...prev, [key]: !prev[key] } : prev));

  return (
    <ProtectedRoute permission="training_programs.settings.manage" screenCode="SCR-PRG-09">
      <div className="space-y-6">
        <PageHeader
          title={t("training.settings.title")}
          description={t("training.settings.description")}
          actions={
            <Button disabled={!form || mut.isPending} onClick={() => mut.mutate()}>
              <Save className="size-4" aria-hidden="true" />{" "}
              {mut.isPending ? t("training.settings.saving") : t("training.settings.save")}
            </Button>
          }
        />

        {form ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("training.settings.assessment.title")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="space-y-1">
                  <Label>{t("training.settings.assessment.validityMode")}</Label>
                  <Select
                    value={form.assessmentValidityMode}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        assessmentValidityMode: v as "no_expiry" | "days_from_approval",
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="no_expiry">{t("training.settings.assessment.noExpiry")}</SelectItem>
                      <SelectItem value="days_from_approval">
                        {t("training.settings.assessment.daysFromApproval")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {form.assessmentValidityMode === "days_from_approval" ? (
                  <div className="space-y-1">
                    <Label>{t("training.settings.assessment.validityDays")}</Label>
                    <Input
                      dir="ltr"
                      type="number"
                      min={1}
                      max={1825}
                      value={form.assessmentValidityDays ?? 90}
                      onChange={(e) =>
                        setForm({ ...form, assessmentValidityDays: Number(e.target.value) || 90 })
                      }
                    />
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.assessment.requireMakerChecker")}</Label>
                  <Switch
                    checked={form.requireAssessmentMakerChecker}
                    onCheckedChange={() => toggle("requireAssessmentMakerChecker")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.assessment.allowReassessment")}</Label>
                  <Switch
                    checked={form.allowReassessment}
                    onCheckedChange={() => toggle("allowReassessment")}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("training.settings.assignment.title")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.assignment.allowMultipleActive")}</Label>
                  <Switch
                    checked={form.allowMultipleActivePrograms}
                    onCheckedChange={() => toggle("allowMultipleActivePrograms")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.assignment.allowCrossBranch")}</Label>
                  <Switch
                    checked={form.allowCrossBranchAssignments}
                    onCheckedChange={() => toggle("allowCrossBranchAssignments")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.assignment.requireActiveMember")}</Label>
                  <Switch
                    checked={form.requireActiveMemberStatus}
                    onCheckedChange={() => toggle("requireActiveMemberStatus")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.assignment.blockOnConflicts")}</Label>
                  <Switch
                    checked={form.blockOnScheduleConflicts}
                    onCheckedChange={() => toggle("blockOnScheduleConflicts")}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("training.settings.customization.title")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.customization.enableSnapshot")}</Label>
                  <Switch
                    checked={form.enableSnapshotCustomization}
                    onCheckedChange={() => toggle("enableSnapshotCustomization")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.customization.requireReason")}</Label>
                  <Switch
                    checked={form.requireChangeReason}
                    onCheckedChange={() => toggle("requireChangeReason")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.customization.allowMemberLogging")}</Label>
                  <Switch
                    checked={form.allowMemberWorkoutLogging}
                    onCheckedChange={() => toggle("allowMemberWorkoutLogging")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.customization.enableTrainerReview")}</Label>
                  <Switch
                    checked={form.enableTrainerReview}
                    onCheckedChange={() => toggle("enableTrainerReview")}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("training.settings.lifecycle.title")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.lifecycle.enablePause")}</Label>
                  <Switch
                    checked={form.enableManualPause}
                    onCheckedChange={() => toggle("enableManualPause")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.lifecycle.requirePauseReason")}</Label>
                  <Switch
                    checked={form.requirePauseReason}
                    onCheckedChange={() => toggle("requirePauseReason")}
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <Label>{t("training.settings.lifecycle.enableExtension")}</Label>
                  <Switch
                    checked={form.enableExtension}
                    onCheckedChange={() => toggle("enableExtension")}
                  />
                </div>
                <div className="space-y-1">
                  <Label>{t("training.settings.lifecycle.maxExtensionDays")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={1}
                    max={365}
                    value={form.maxExtensionDays ?? 180}
                    onChange={(e) =>
                      setForm({ ...form, maxExtensionDays: Number(e.target.value) || 180 })
                    }
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </ProtectedRoute>
  );
}
