import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Save } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { membershipSettingsQueryOptions } from "@/features/members/queries";
import { MembersTourMenu } from "@/features/members/onboarding/members-tour-menu";
import { MEMBERS_TOURS } from "@/features/members/onboarding/members-tours";
import { useModuleTour } from "@/components/onboarding/use-module-tour";
import { updateMembershipSettingsSchema } from "@/features/members/schemas-extended";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { membershipKeys } from "@/lib/query-keys";
import { updateMembershipSettingsFn } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/settings")({
  head: () => ({ meta: [{ title: `Members Settings · ${APP_NAME}` }] }),
  component: MembersSettingsPage,
});

function MembersSettingsPage() {
  const qc = useQueryClient();
  const { t, locale } = useI18n();
  useDocumentTitle("members.settings");
  const q = useQuery(membershipSettingsQueryOptions);
  const [form, setForm] = React.useState<Awaited<
    ReturnType<typeof import("@/server/functions/members").getMembershipSettingsFn>
  > | null>(null);
  const tour = useModuleTour({
    definition: MEMBERS_TOURS["members-settings"],
    ready: !q.isLoading && Boolean(form),
  });

  React.useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);

  const save = useMutation({
    mutationFn: (payload: typeof updateMembershipSettingsSchema._output) =>
      updateMembershipSettingsFn({ data: payload }),
    onSuccess: async () => {
      toast.success(t("members.settings.savedToast"));
      await qc.invalidateQueries({ queryKey: membershipKeys.membershipSettings() });
    },
    onError: (e) => toast.error(getLocalizedErrorMessage(e, locale)),
  });

  const handleSave = () => {
    if (!form) {
      toast.error(t("members.settings.notLoaded"));
      return;
    }
    const parsed = updateMembershipSettingsSchema.safeParse({
      autoGenerateMemberCode: form.autoGenerateMemberCode,
      memberCodePrefix: form.memberCodePrefix,
      memberCodeFormat: form.memberCodeFormat,
      minorAgeThreshold: form.minorAgeThreshold,
      defaultCountryCode: form.defaultCountryCode,
      requireNationalId: form.requireNationalId,
      requireDateOfBirth: form.requireDateOfBirth,
      requireProfilePhoto: form.requireProfilePhoto,
      duplicateDetectionEnabled: form.duplicateDetectionEnabled,
      allowSharedPhones: form.allowSharedPhones,
      guardianRequiredForMinors: form.guardianRequiredForMinors,
      medicalProfileEnabled: form.medicalProfileEnabled,
      memberAgreementRequired: form.memberAgreementRequired,
      privacyConsentRequired: form.privacyConsentRequired,
      enableMemberTags: form.enableMemberTags,
      enableMemberNotes: form.enableMemberNotes,
      enableImport: form.enableImport,
      enableExport: form.enableExport,
      enableMemberMerge: form.enableMemberMerge,
    });
    if (!parsed.success) {
      toast.error(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : t("org.settings.invalidMembershipValues"),
      );
      return;
    }
    save.mutate(parsed.data);
  };

  if (q.isLoading || !form) return <Skeleton className="h-96 w-full" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const toggle = (key: keyof typeof form, label: string, hint: string) => (
    <div className="flex items-center justify-between gap-4 rounded-md border p-3">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch
        checked={Boolean(form[key])}
        onCheckedChange={(v) => setForm((prev) => (prev ? { ...prev, [key]: v } : prev))}
      />
    </div>
  );

  return (
    <ProtectedRoute permission="settings.view" screenCode="SCR-MEM-09">
      <div className="space-y-6">
        <PageHeader
          title={t("members.settings")}
          description={t("members.settings.description")}
          actions={
            <div className="flex gap-2">
              <MembersTourMenu
                currentTourId="members-settings"
                userId={tour.userId}
                onStartCurrent={() => tour.startTour({ startIndex: 0 })}
              />
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back")}
                </Link>
              </Button>
              <Button
                size="sm"
                data-tour="members-settings-save"
                disabled={save.isPending}
                onClick={handleSave}
              >
                <Save className="size-4" />
                {save.isPending ? t("members.settings.saving") : t("members.settings.saveButton")}
              </Button>
            </div>
          }
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card data-tour="members-settings-identity">
            <CardHeader>
              <CardTitle className="text-base">{t("members.settings.identityTitle")}</CardTitle>
              <CardDescription>{t("members.settings.identityDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "autoGenerateMemberCode",
                t("members.settings.autoCode"),
                t("members.settings.autoCodeHint"),
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("members.settings.prefix")}</Label>
                  <Input
                    dir="ltr"
                    value={form.memberCodePrefix}
                    onChange={(e) =>
                      setForm({ ...form, memberCodePrefix: e.target.value.toUpperCase() })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("members.settings.formatTemplate")}</Label>
                  <Input
                    dir="ltr"
                    value={form.memberCodeFormat}
                    onChange={(e) => setForm({ ...form, memberCodeFormat: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("members.settings.minorAgeThreshold")}</Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={12}
                    max={25}
                    value={form.minorAgeThreshold}
                    onChange={(e) =>
                      setForm({ ...form, minorAgeThreshold: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("members.settings.defaultCountryIso")}</Label>
                  <Input
                    dir="ltr"
                    maxLength={2}
                    value={form.defaultCountryCode}
                    onChange={(e) =>
                      setForm({ ...form, defaultCountryCode: e.target.value.toUpperCase() })
                    }
                  />
                </div>
              </div>
              {toggle(
                "requireNationalId",
                t("members.settings.requireNationalId"),
                t("members.settings.requireNationalIdHint"),
              )}
              {toggle(
                "requireDateOfBirth",
                t("members.settings.requireDob"),
                t("members.settings.requireDobHint"),
              )}
              {toggle(
                "requireProfilePhoto",
                t("members.settings.requirePhoto"),
                t("members.settings.requirePhotoHint"),
              )}
            </CardContent>
          </Card>

          <Card data-tour="members-settings-policies">
            <CardHeader>
              <CardTitle className="text-base">{t("members.settings.policiesTitle")}</CardTitle>
              <CardDescription>{t("members.settings.policiesDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "duplicateDetectionEnabled",
                t("members.settings.dupDetection"),
                t("members.settings.dupDetectionHint"),
              )}
              {toggle(
                "allowSharedPhones",
                t("members.settings.allowSharedPhones"),
                t("members.settings.allowSharedPhonesHint"),
              )}
              {toggle(
                "guardianRequiredForMinors",
                t("members.settings.guardianRequired"),
                t("members.settings.guardianRequiredHint"),
              )}
              {toggle(
                "medicalProfileEnabled",
                t("members.settings.medicalEnabled"),
                t("members.settings.medicalEnabledHint"),
              )}
              {toggle(
                "memberAgreementRequired",
                t("members.settings.agreementRequired"),
                t("members.settings.agreementRequiredHint"),
              )}
              {toggle(
                "privacyConsentRequired",
                t("members.settings.privacyRequired"),
                t("members.settings.privacyRequiredHint"),
              )}
              {toggle(
                "enableMemberTags",
                t("members.settings.enableTags"),
                t("members.settings.enableTagsHint"),
              )}
              {toggle(
                "enableMemberNotes",
                t("members.settings.enableNotes"),
                t("members.settings.enableNotesHint"),
              )}
              {toggle(
                "enableImport",
                t("members.settings.enableImport"),
                t("members.settings.enableImportHint"),
              )}
              {toggle(
                "enableExport",
                t("members.settings.enableExport"),
                t("members.settings.enableExportHint"),
              )}
              {toggle(
                "enableMemberMerge",
                t("members.settings.enableMerge"),
                t("members.settings.enableMergeHint"),
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </ProtectedRoute>
  );
}
