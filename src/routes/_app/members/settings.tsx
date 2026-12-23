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
import { getErrorMessage } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { membershipKeys } from "@/lib/query-keys";
import { updateMembershipSettingsFn } from "@/server/functions/members";

export const Route = createFileRoute("/_app/members/settings")({
  head: () => ({ meta: [{ title: `Members Settings · ${APP_NAME}` }] }),
  component: MembersSettingsPage,
});

function MembersSettingsPage() {
  const qc = useQueryClient();
  const { t } = useI18n();
  const q = useQuery(membershipSettingsQueryOptions);
  const [form, setForm] = React.useState<Awaited<ReturnType<typeof import("@/server/functions/members").getMembershipSettingsFn>> | null>(null);

  React.useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);

  const save = useMutation({
    mutationFn: () => {
      if (!form) throw new Error("Settings not loaded");
      const { organizationId: _org, ...rest } = form;
      return updateMembershipSettingsFn({ data: rest });
    },
    onSuccess: async () => {
      toast.success("Members settings saved");
      await qc.invalidateQueries({ queryKey: membershipKeys.membershipSettings() });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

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
          title={t("members.settings", "Members Management Settings")}
          description="Configure code generation, duplicate policies, minor guardian rules, medical module, consents, and operational toggles."
          actions={
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/members">
                  <ArrowLeft className="size-4 rtl:rotate-180" />
                  {t("common.back", "Back")}
                </Link>
              </Button>
              <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
                <Save className="size-4" />
                {save.isPending ? "Saving…" : "Save Settings"}
              </Button>
            </div>
          }
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Member Codes & Identity</CardTitle>
              <CardDescription>Atomic sequential numbering format per organization.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle("autoGenerateMemberCode", "Automatic Member Code Generation", "Allocates concurrency-safe sequential codes via DB counter.")}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Prefix</Label>
                  <Input
                    value={form.memberCodePrefix}
                    onChange={(e) => setForm({ ...form, memberCodePrefix: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Format Template</Label>
                  <Input
                    value={form.memberCodeFormat}
                    onChange={(e) => setForm({ ...form, memberCodeFormat: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Minor Age Threshold</Label>
                  <Input
                    type="number"
                    min={12}
                    max={25}
                    value={form.minorAgeThreshold}
                    onChange={(e) => setForm({ ...form, minorAgeThreshold: Number(e.target.value) })}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Default Country ISO</Label>
                  <Input
                    maxLength={2}
                    value={form.defaultCountryCode}
                    onChange={(e) => setForm({ ...form, defaultCountryCode: e.target.value.toUpperCase() })}
                  />
                </div>
              </div>
              {toggle("requireNationalId", "Require National ID", "Mandatory during registration and updates.")}
              {toggle("requireDateOfBirth", "Require Date of Birth", "Mandatory during registration.")}
              {toggle("requireProfilePhoto", "Require Profile Photo", "Require photo upload during registration wizard.")}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Policies, Privacy & Features</CardTitle>
              <CardDescription>Control duplicates, guardians, medical records, consents, and bulk tools.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle("duplicateDetectionEnabled", "Duplicate Detection Enabled", "Check national ID, phone, email, and name+DOB on registration.")}
              {toggle("allowSharedPhones", "Allow Shared Phone Numbers", "Warn instead of hard blocking when family members share a phone.")}
              {toggle("guardianRequiredForMinors", "Guardian Required for Minors", "Enforce guardian details & consent below minor age threshold.")}
              {toggle("medicalProfileEnabled", "Medical Profile Enabled", "Still restricted to members.view_medical / members.update_medical.")}
              {toggle("memberAgreementRequired", "Member Agreement Required", "Must be accepted during registration.")}
              {toggle("privacyConsentRequired", "Privacy Consent Required", "Must be accepted during registration.")}
              {toggle("enableMemberTags", "Enable Member Tags", "Show and allow assigning classification tags.")}
              {toggle("enableMemberNotes", "Enable Member Notes", "Allow internal & restricted notes.")}
              {toggle("enableImport", "Enable CSV / Excel Import", "Allow bulk member imports.")}
              {toggle("enableExport", "Enable CSV / Excel Export", "Allow permission-gated exports.")}
              {toggle("enableMemberMerge", "Enable Member Merge", "Allow transactional duplicate resolution.")}
            </CardContent>
          </Card>
        </div>
      </div>
    </ProtectedRoute>
  );
}
