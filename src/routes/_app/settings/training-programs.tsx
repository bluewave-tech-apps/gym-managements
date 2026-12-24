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
import { getErrorMessage } from "@/lib/errors";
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
      if (!form) throw new Error("Settings not loaded.");
      const { notificationPreferences: _np, ...rest } = form;
      return updateTrainingSettingsFn({ data: rest });
    },
    onSuccess: () => {
      toast.success("Training program settings saved and audited.");
      void qc.invalidateQueries({ queryKey: programKeys.settings(null) });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const toggle = (key: keyof EffectiveTrainingSettings) =>
    setForm((prev) => (prev ? { ...prev, [key]: !prev[key] } : prev));

  return (
    <ProtectedRoute permission="training_programs.settings.manage" screenCode="SCR-PRG-09">
      <div className="space-y-6">
        <PageHeader
          title="Training Programs Settings"
          description="Organization-level policies for assessments, assignments, customization, workouts, and lifecycle controls."
          actions={
            <Button disabled={!form || mut.isPending} onClick={() => mut.mutate()}>
              <Save className="size-4" /> {mut.isPending ? "Saving..." : "Save Settings"}
            </Button>
          }
        />

        {form ? (
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Assessment Settings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="space-y-1">
                  <Label>Validity Mode</Label>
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
                      <SelectItem value="no_expiry">No automatic expiry (NULL)</SelectItem>
                      <SelectItem value="days_from_approval">Days from approval</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {form.assessmentValidityMode === "days_from_approval" ? (
                  <div className="space-y-1">
                    <Label>Validity Days</Label>
                    <Input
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
                <div className="flex items-center justify-between">
                  <Label>Require maker-checker (prevent self-approval)</Label>
                  <Switch
                    checked={form.requireAssessmentMakerChecker}
                    onCheckedChange={() => toggle("requireAssessmentMakerChecker")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Allow reassessment</Label>
                  <Switch
                    checked={form.allowReassessment}
                    onCheckedChange={() => toggle("allowReassessment")}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Assignment Settings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <Label>Allow multiple active programs per member</Label>
                  <Switch
                    checked={form.allowMultipleActivePrograms}
                    onCheckedChange={() => toggle("allowMultipleActivePrograms")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Allow cross-branch trainer assignments</Label>
                  <Switch
                    checked={form.allowCrossBranchAssignments}
                    onCheckedChange={() => toggle("allowCrossBranchAssignments")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Require active member status</Label>
                  <Switch
                    checked={form.requireActiveMemberStatus}
                    onCheckedChange={() => toggle("requireActiveMemberStatus")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Block assignments on conflict warnings</Label>
                  <Switch
                    checked={form.blockOnScheduleConflicts}
                    onCheckedChange={() => toggle("blockOnScheduleConflicts")}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Customization & Workouts</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <Label>Enable snapshot customization</Label>
                  <Switch
                    checked={form.enableSnapshotCustomization}
                    onCheckedChange={() => toggle("enableSnapshotCustomization")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Require change reason on edits</Label>
                  <Switch
                    checked={form.requireChangeReason}
                    onCheckedChange={() => toggle("requireChangeReason")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Allow member workout self-logging</Label>
                  <Switch
                    checked={form.allowMemberWorkoutLogging}
                    onCheckedChange={() => toggle("allowMemberWorkoutLogging")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Enable independent trainer reviews</Label>
                  <Switch
                    checked={form.enableTrainerReview}
                    onCheckedChange={() => toggle("enableTrainerReview")}
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pause, Resume & Extension</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="flex items-center justify-between">
                  <Label>Enable manual pause</Label>
                  <Switch
                    checked={form.enableManualPause}
                    onCheckedChange={() => toggle("enableManualPause")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Require pause reason</Label>
                  <Switch
                    checked={form.requirePauseReason}
                    onCheckedChange={() => toggle("requirePauseReason")}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label>Enable manual extension</Label>
                  <Switch
                    checked={form.enableExtension}
                    onCheckedChange={() => toggle("enableExtension")}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Max Extension Days</Label>
                  <Input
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
