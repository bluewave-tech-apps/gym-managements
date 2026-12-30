import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Lock, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n/index";
import { schedulingKeys } from "@/lib/query-keys";
import { listBranchesFn } from "@/server/functions/organization";
import {
  deleteBranchSchedulingOverrideFn,
  getEffectiveSchedulingSettingsFn,
  updateSchedulingSettingsFn,
} from "@/server/functions/scheduling-settings";
import type { EffectiveSchedulingSettings } from "@/server/scheduling/types";

export const Route = createFileRoute("/_app/scheduling/settings")({
  head: () => ({ meta: [{ title: `Scheduling Settings · ${APP_NAME}` }] }),
  component: SchedulingSettingsPage,
});

function ToggleRow({
  label,
  checked,
  onChange,
  disabled,
  locked,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  locked?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-4 py-1.5">
      <div className="flex items-center gap-2 text-sm">
        <span>{label}</span>
        {locked && (
          <Badge variant="outline" className="gap-1 text-[10px]">
            <Lock className="size-2.5" aria-hidden="true" />
            {t("scheduling.settings.orgLocked")}
          </Badge>
        )}
      </div>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

function SchedulingSettingsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("scheduling.settings.title");
  const qc = useQueryClient();
  const [branchId, setBranchId] = React.useState<string>("org");
  const isBranchScope = branchId !== "org";

  const branchesQ = useQuery({ queryKey: ["branches", "list"], queryFn: () => listBranchesFn({ data: { page: 1, pageSize: 100 } }) });
  const q = useQuery({
    queryKey: schedulingKeys.settings(isBranchScope ? branchId : null),
    queryFn: () => getEffectiveSchedulingSettingsFn({ data: { branchId: isBranchScope ? branchId : null } }),
  });

  const [form, setForm] = React.useState<EffectiveSchedulingSettings | null>(null);
  React.useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);

  const saveM = useMutation({
    mutationFn: () => {
      if (!form) throw new Error(t("scheduling.settings.noSettingsLoaded"));
      const base = {
        branchId: isBranchScope ? branchId : null,
        isEnabled: form.isEnabled,
        defaultDurationMinutes: form.defaultDurationMinutes,
        defaultCapacity: form.defaultCapacity,
        defaultGenerationHorizonDays: form.defaultGenerationHorizonDays,
        timezoneSource: form.timezoneSource,
        allowOneTimeSessions: form.allowOneTimeSessions,
        allowRecurringSchedules: form.allowRecurringSchedules,
        allowManualSessions: form.allowManualSessions,
        allowReplacementSessions: form.allowReplacementSessions,
        defaultPublishAsDraft: form.defaultPublishAsDraft,
        defaultRecurrenceWindowDays: form.defaultRecurrenceWindowDays,
        maxRecurrenceHorizonDays: form.maxRecurrenceHorizonDays,
        allowedRecurrenceTypes: form.allowedRecurrenceTypes,
        maxOccurrencesPerRequest: form.maxOccurrencesPerRequest,
        autoGenerationEnabled: form.autoGenerationEnabled,
        autoGenerationIntervalMinutes: form.autoGenerationIntervalMinutes,
        requirePrimaryTrainer: form.requirePrimaryTrainer,
        allowMultipleTrainers: form.allowMultipleTrainers,
        allowAssistantTrainers: form.allowAssistantTrainers,
        enforceTrainerAvailability: form.enforceTrainerAvailability,
        enforceTrainerBranchAssignment: form.enforceTrainerBranchAssignment,
        trainerBufferMinutes: form.trainerBufferMinutes,
        trainerConflictWarningPolicy: form.trainerConflictWarningPolicy,
        requireFacilityAssignment: form.requireFacilityAssignment,
        enforceFacilityCapacity: form.enforceFacilityCapacity,
        enforceFacilityCompatibility: form.enforceFacilityCompatibility,
        setupBufferMinutes: form.setupBufferMinutes,
        cleanupBufferMinutes: form.cleanupBufferMinutes,
        enforceFacilityMaintenance: form.enforceFacilityMaintenance,
        defaultCapacitySource: form.defaultCapacitySource,
        allowSessionSpecificCapacity: form.allowSessionSpecificCapacity,
        maxCapacityOverridePolicy: form.maxCapacityOverridePolicy,
        requireCapacityOverrideApproval: form.requireCapacityOverrideApproval,
        preventCapacityBelowBookings: form.preventCapacityBelowBookings,
        defaultBookingOpenMinutesBefore: form.defaultBookingOpenMinutesBefore,
        defaultBookingCloseMinutesBefore: form.defaultBookingCloseMinutesBefore,
        defaultBookingImpactPolicy: form.defaultBookingImpactPolicy,
        notifyMembersOnChange: form.notifyMembersOnChange,
        requireConfirmationForMaterialChanges: form.requireConfirmationForMaterialChanges,
        notifyWaitlistOnCancelOrCapacity: form.notifyWaitlistOnCancelOrCapacity,
        cancellationReasonRequired: form.cancellationReasonRequired,
        minCancellationNoticeMinutes: form.minCancellationNoticeMinutes,
        requireLateCancellationApproval: form.requireLateCancellationApproval,
        notifyStaffOnCancel: form.notifyStaffOnCancel,
        requireApprovalForCriticalChanges: form.requireApprovalForCriticalChanges,
        allowWarningOverrides: form.allowWarningOverrides,
        ...(isBranchScope
          ? {}
          : {
              allowOrgWideScheduling: form.allowOrgWideScheduling,
              allowCrossBranchTrainers: form.allowCrossBranchTrainers,
              allowCrossBranchClasses: form.allowCrossBranchClasses,
              allowSharedFacilities: form.allowSharedFacilities,
              enableAuditLog: form.enableAuditLog,
              restrictCrossBranchVisibility: form.restrictCrossBranchVisibility,
            }),
      };
      return updateSchedulingSettingsFn({ data: base });
    },
    onSuccess: async () => {
      toast.success(
        isBranchScope
          ? t("scheduling.settings.toastBranchSaved")
          : t("scheduling.settings.toastOrgSaved"),
      );
      await qc.invalidateQueries({ queryKey: schedulingKeys.settings(isBranchScope ? branchId : null) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const resetM = useMutation({
    mutationFn: () => deleteBranchSchedulingOverrideFn({ data: { branchId } }),
    onSuccess: async () => {
      toast.success(t("scheduling.settings.toastReverted"));
      await qc.invalidateQueries({ queryKey: schedulingKeys.settings(branchId) });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const set = <K extends keyof EffectiveSchedulingSettings>(key: K, val: EffectiveSchedulingSettings[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: val } : prev));

  return (
    <ProtectedRoute permission="class_scheduling.manage_settings" screenCode="SCR-SCH-14">
      <div className="space-y-6">
        <PageHeader
          title={t("scheduling.settings.title")}
          description={t("scheduling.settings.subtitle")}
          actions={
            <div className="flex items-center gap-2">
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="org">{t("scheduling.settings.orgDefault")}</SelectItem>
                  {(branchesQ.data?.items ?? []).map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {t("scheduling.settings.branchOverrideOption", { name: b.name })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isBranchScope && form?.hasBranchOverride && (
                <Button size="sm" variant="outline" onClick={() => resetM.mutate()} disabled={resetM.isPending}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  {t("scheduling.settings.revertToOrg")}
                </Button>
              )}
              <Button size="sm" onClick={() => saveM.mutate()} disabled={!form || saveM.isPending}>
                <Save className="size-4" aria-hidden="true" />
                {saveM.isPending ? t("common.saving") : t("common.save")}
              </Button>
            </div>
          }
        />

        {form && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.general")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.enableClassScheduling")} checked={form.isEnabled} onChange={(v) => set("isEnabled", v)} />
                <ToggleRow label={t("scheduling.settings.allowOneTimeSessions")} checked={form.allowOneTimeSessions} onChange={(v) => set("allowOneTimeSessions", v)} />
                <ToggleRow label={t("scheduling.settings.allowRecurringSchedules")} checked={form.allowRecurringSchedules} onChange={(v) => set("allowRecurringSchedules", v)} />
                <ToggleRow label={t("scheduling.settings.allowManualSessions")} checked={form.allowManualSessions} onChange={(v) => set("allowManualSessions", v)} />
                <ToggleRow label={t("scheduling.settings.allowReplacementSessions")} checked={form.allowReplacementSessions} onChange={(v) => set("allowReplacementSessions", v)} />
                <ToggleRow label={t("scheduling.settings.defaultPublishAsDraft")} checked={form.defaultPublishAsDraft} onChange={(v) => set("defaultPublishAsDraft", v)} />
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <div><Label className="text-xs">{t("scheduling.settings.defaultDurationM")}</Label><Input type="number" value={form.defaultDurationMinutes} onChange={(e) => set("defaultDurationMinutes", Number(e.target.value))} /></div>
                  <div><Label className="text-xs">{t("scheduling.settings.defaultCapacity")}</Label><Input type="number" value={form.defaultCapacity} onChange={(e) => set("defaultCapacity", Number(e.target.value))} /></div>
                  <div><Label className="text-xs">{t("scheduling.settings.horizonDays")}</Label><Input type="number" value={form.defaultGenerationHorizonDays} onChange={(e) => set("defaultGenerationHorizonDays", Number(e.target.value))} /></div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.recurrence")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.autoGenerationEnabled")} checked={form.autoGenerationEnabled} onChange={(v) => set("autoGenerationEnabled", v)} />
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div><Label className="text-xs">{t("scheduling.settings.defaultWindowDays")}</Label><Input type="number" value={form.defaultRecurrenceWindowDays} onChange={(e) => set("defaultRecurrenceWindowDays", Number(e.target.value))} /></div>
                  <div><Label className="text-xs">{t("scheduling.settings.maxHorizonDays")}</Label><Input type="number" value={form.maxRecurrenceHorizonDays} onChange={(e) => set("maxRecurrenceHorizonDays", Number(e.target.value))} /></div>
                  <div><Label className="text-xs">{t("scheduling.settings.maxOccurrencesPerRun")}</Label><Input type="number" value={form.maxOccurrencesPerRequest} onChange={(e) => set("maxOccurrencesPerRequest", Number(e.target.value))} /></div>
                  <div><Label className="text-xs">{t("scheduling.settings.autoGenIntervalMin")}</Label><Input type="number" value={form.autoGenerationIntervalMinutes} onChange={(e) => set("autoGenerationIntervalMinutes", Number(e.target.value))} /></div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.trainer")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.requirePrimaryTrainer")} checked={form.requirePrimaryTrainer} onChange={(v) => set("requirePrimaryTrainer", v)} />
                <ToggleRow label={t("scheduling.settings.allowMultipleTrainers")} checked={form.allowMultipleTrainers} onChange={(v) => set("allowMultipleTrainers", v)} />
                <ToggleRow label={t("scheduling.settings.allowAssistantTrainers")} checked={form.allowAssistantTrainers} onChange={(v) => set("allowAssistantTrainers", v)} />
                <ToggleRow label={t("scheduling.settings.enforceTrainerAvailability")} checked={form.enforceTrainerAvailability} onChange={(v) => set("enforceTrainerAvailability", v)} />
                <ToggleRow label={t("scheduling.settings.enforceTrainerBranchAssignment")} checked={form.enforceTrainerBranchAssignment} onChange={(v) => set("enforceTrainerBranchAssignment", v)} />
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div><Label className="text-xs">{t("scheduling.settings.trainerBufferMin")}</Label><Input type="number" value={form.trainerBufferMinutes} onChange={(e) => set("trainerBufferMinutes", Number(e.target.value))} /></div>
                  <div>
                    <Label className="text-xs">{t("scheduling.settings.conflictWarningPolicy")}</Label>
                    <Select value={form.trainerConflictWarningPolicy} onValueChange={(v) => set("trainerConflictWarningPolicy", v as "block" | "warn")}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="block">{t("scheduling.settings.policy.block")}</SelectItem>
                        <SelectItem value="warn">{t("scheduling.settings.policy.warn")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.facility")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.requireFacilityAssignment")} checked={form.requireFacilityAssignment} onChange={(v) => set("requireFacilityAssignment", v)} />
                <ToggleRow label={t("scheduling.settings.enforceFacilityCapacity")} checked={form.enforceFacilityCapacity} onChange={(v) => set("enforceFacilityCapacity", v)} />
                <ToggleRow label={t("scheduling.settings.enforceFacilityCompatibility")} checked={form.enforceFacilityCompatibility} onChange={(v) => set("enforceFacilityCompatibility", v)} />
                <ToggleRow label={t("scheduling.settings.enforceFacilityMaintenance")} checked={form.enforceFacilityMaintenance} onChange={(v) => set("enforceFacilityMaintenance", v)} />
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div><Label className="text-xs">{t("scheduling.settings.setupBufferMin")}</Label><Input type="number" value={form.setupBufferMinutes} onChange={(e) => set("setupBufferMinutes", Number(e.target.value))} /></div>
                  <div><Label className="text-xs">{t("scheduling.settings.cleanupBufferMin")}</Label><Input type="number" value={form.cleanupBufferMinutes} onChange={(e) => set("cleanupBufferMinutes", Number(e.target.value))} /></div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.capacity")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.allowSessionSpecificCapacity")} checked={form.allowSessionSpecificCapacity} onChange={(v) => set("allowSessionSpecificCapacity", v)} />
                <ToggleRow label={t("scheduling.settings.requireCapacityOverrideApproval")} checked={form.requireCapacityOverrideApproval} onChange={(v) => set("requireCapacityOverrideApproval", v)} />
                <ToggleRow label={t("scheduling.settings.preventCapacityBelowBookings")} checked={form.preventCapacityBelowBookings} onChange={(v) => set("preventCapacityBelowBookings", v)} />
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div>
                    <Label className="text-xs">{t("scheduling.settings.defaultCapacitySource")}</Label>
                    <Select value={form.defaultCapacitySource} onValueChange={(v) => set("defaultCapacitySource", v as "class" | "facility" | "custom")}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="class">{t("scheduling.settings.capacitySource.class")}</SelectItem>
                        <SelectItem value="facility">{t("scheduling.settings.capacitySource.facility")}</SelectItem>
                        <SelectItem value="custom">{t("scheduling.settings.capacitySource.custom")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">{t("scheduling.settings.overridePolicy")}</Label>
                    <Select value={form.maxCapacityOverridePolicy} onValueChange={(v) => set("maxCapacityOverridePolicy", v as "block" | "warn_with_permission" | "require_approval")}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="block">{t("scheduling.settings.overridePolicy.block")}</SelectItem>
                        <SelectItem value="warn_with_permission">{t("scheduling.settings.overridePolicy.warn_with_permission")}</SelectItem>
                        <SelectItem value="require_approval">{t("scheduling.settings.overridePolicy.require_approval")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.booking")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.notifyMembersOnChange")} checked={form.notifyMembersOnChange} onChange={(v) => set("notifyMembersOnChange", v)} />
                <ToggleRow label={t("scheduling.settings.requireConfirmationMaterial")} checked={form.requireConfirmationForMaterialChanges} onChange={(v) => set("requireConfirmationForMaterialChanges", v)} />
                <ToggleRow label={t("scheduling.settings.notifyWaitlistOnCancel")} checked={form.notifyWaitlistOnCancelOrCapacity} onChange={(v) => set("notifyWaitlistOnCancelOrCapacity", v)} />
                <div className="space-y-2 pt-2">
                  <div>
                    <Label className="text-xs">{t("scheduling.settings.defaultBookingImpactPolicy")}</Label>
                    <Select value={form.defaultBookingImpactPolicy} onValueChange={(v) => set("defaultBookingImpactPolicy", v as EffectiveSchedulingSettings["defaultBookingImpactPolicy"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PRESERVE_AND_NOTIFY">{t("scheduling.impactPolicy.PRESERVE_AND_NOTIFY")}</SelectItem>
                        <SelectItem value="REQUIRE_CONFIRMATION">{t("scheduling.impactPolicy.REQUIRE_CONFIRMATION")}</SelectItem>
                        <SelectItem value="CANCEL_AND_NOTIFY">{t("scheduling.impactPolicy.CANCEL_AND_NOTIFY")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><Label className="text-xs">{t("scheduling.settings.openBeforeMin")}</Label><Input type="number" value={form.defaultBookingOpenMinutesBefore} onChange={(e) => set("defaultBookingOpenMinutesBefore", Number(e.target.value))} /></div>
                    <div><Label className="text-xs">{t("scheduling.settings.closeBeforeMin")}</Label><Input type="number" value={form.defaultBookingCloseMinutesBefore} onChange={(e) => set("defaultBookingCloseMinutesBefore", Number(e.target.value))} /></div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.cancellation")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow label={t("scheduling.settings.cancellationReasonRequired")} checked={form.cancellationReasonRequired} onChange={(v) => set("cancellationReasonRequired", v)} />
                <ToggleRow label={t("scheduling.settings.requireLateCancelApproval")} checked={form.requireLateCancellationApproval} onChange={(v) => set("requireLateCancellationApproval", v)} />
                <ToggleRow label={t("scheduling.settings.notifyStaffOnCancel")} checked={form.notifyStaffOnCancel} onChange={(v) => set("notifyStaffOnCancel", v)} />
                <div className="pt-2">
                  <Label className="text-xs">{t("scheduling.settings.minNoticeMinutes")}</Label>
                  <Input type="number" value={form.minCancellationNoticeMinutes} onChange={(e) => set("minCancellationNoticeMinutes", Number(e.target.value))} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">{t("scheduling.settings.section.crossBranch")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <ToggleRow locked disabled={isBranchScope} label={t("scheduling.settings.allowOrgWideScheduling")} checked={form.allowOrgWideScheduling} onChange={(v) => set("allowOrgWideScheduling", v)} />
                <ToggleRow locked disabled={isBranchScope} label={t("scheduling.settings.allowCrossBranchTrainers")} checked={form.allowCrossBranchTrainers} onChange={(v) => set("allowCrossBranchTrainers", v)} />
                <ToggleRow locked disabled={isBranchScope} label={t("scheduling.settings.allowCrossBranchClasses")} checked={form.allowCrossBranchClasses} onChange={(v) => set("allowCrossBranchClasses", v)} />
                <ToggleRow locked disabled={isBranchScope} label={t("scheduling.settings.allowSharedFacilities")} checked={form.allowSharedFacilities} onChange={(v) => set("allowSharedFacilities", v)} />
                <ToggleRow locked disabled={isBranchScope} label={t("scheduling.settings.enableAuditLog")} checked={form.enableAuditLog} onChange={(v) => set("enableAuditLog", v)} />
                <ToggleRow locked disabled={isBranchScope} label={t("scheduling.settings.restrictCrossBranchVisibility")} checked={form.restrictCrossBranchVisibility} onChange={(v) => set("restrictCrossBranchVisibility", v)} />
                <ToggleRow label={t("scheduling.settings.requireApprovalCriticalChanges")} checked={form.requireApprovalForCriticalChanges} onChange={(v) => set("requireApprovalForCriticalChanges", v)} />
                <ToggleRow label={t("scheduling.settings.allowWarningOverrides")} checked={form.allowWarningOverrides} onChange={(v) => set("allowWarningOverrides", v)} />
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ProtectedRoute>
  );
}
