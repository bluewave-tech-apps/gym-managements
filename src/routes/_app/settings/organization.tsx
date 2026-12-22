import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { updateOrgSettingsSchema } from "@/features/organization/schemas";
import { getErrorMessage } from "@/lib/errors";
import {
  getOrganizationDetailsFn,
  updateOrganizationSettingsFn,
} from "@/server/functions/organization";

export const Route = createFileRoute("/_app/settings/organization")({
  head: () => ({ meta: [{ title: `Settings · ${APP_NAME}` }] }),
  component: SettingsOrganizationPage,
});

function SettingsOrganizationPage() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["organization", "details"],
    queryFn: () => getOrganizationDetailsFn({ data: {} }),
  });

  const s = query.data?.organization_settings;
  const [selfReg, setSelfReg] = React.useState(false);
  const [mfaPriv, setMfaPriv] = React.useState(true);
  const [mfaStaff, setMfaStaff] = React.useState(false);
  const [pwMin, setPwMin] = React.useState(10);
  const [pwComplex, setPwComplex] = React.useState(true);
  const [inviteTtl, setInviteTtl] = React.useState(168);
  const [idleMin, setIdleMin] = React.useState(60);
  const [retentionDays, setRetentionDays] = React.useState(2555);
  const [defaultLocale, setDefaultLocale] = React.useState<"en" | "ar">("en");
  const [hydrated, setHydrated] = React.useState(false);

  if (s && !hydrated) {
    setSelfReg(s.allow_employee_self_registration);
    setMfaPriv(s.require_mfa_for_privileged);
    setMfaStaff(s.require_mfa_for_all_staff);
    setPwMin(s.password_min_length);
    setPwComplex(s.password_require_complexity);
    setInviteTtl(s.invitation_ttl_hours);
    setIdleMin(s.session_idle_timeout_minutes);
    setRetentionDays(s.audit_retention_days);
    setDefaultLocale(s.default_locale === "ar" ? "ar" : "en");
    setHydrated(true);
  }

  const saveMutation = useMutation({
    mutationFn: updateOrganizationSettingsFn,
    onSuccess: async () => {
      toast.success("Organization settings saved");
      await queryClient.invalidateQueries({ queryKey: ["organization"] });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = updateOrgSettingsSchema.safeParse({
      allowEmployeeSelfRegistration: selfReg,
      requireMfaForPrivileged: mfaPriv,
      requireMfaForAllStaff: mfaStaff,
      passwordMinLength: Number(pwMin),
      passwordRequireComplexity: pwComplex,
      invitationTtlHours: Number(inviteTtl),
      sessionIdleTimeoutMinutes: Number(idleMin),
      auditRetentionDays: Number(retentionDays),
      defaultLocale,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check settings values.");
      return;
    }
    saveMutation.mutate({ data: parsed.data });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Settings"
        description="Configure authentication, MFA, password, invitation, session, and retention policies."
      />
      <form onSubmit={handleSave}>
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>Security & Governance Policies</CardTitle>
            <CardDescription>Persisted in typed table public.organization_settings.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="set-self-reg">Allow employee self-registration</Label>
                <p className="text-xs text-muted-foreground">Requests stay pending with zero access until approved.</p>
              </div>
              <Switch id="set-self-reg" checked={selfReg} onCheckedChange={setSelfReg} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="set-mfa-priv">Require MFA for privileged roles</Label>
              <Switch id="set-mfa-priv" checked={mfaPriv} onCheckedChange={setMfaPriv} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="set-mfa-staff">Require MFA for all staff</Label>
              <Switch id="set-mfa-staff" checked={mfaStaff} onCheckedChange={setMfaStaff} />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="set-pw-complex">Require password complexity</Label>
              <Switch id="set-pw-complex" checked={pwComplex} onCheckedChange={setPwComplex} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="set-pw-min">Password minimum length</Label>
                <Input id="set-pw-min" type="number" min={8} max={128} value={pwMin} onChange={(e) => setPwMin(Number(e.target.value))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-invite-ttl">Invitation TTL (hours)</Label>
                <Input id="set-invite-ttl" type="number" min={1} max={720} value={inviteTtl} onChange={(e) => setInviteTtl(Number(e.target.value))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-idle">Session idle timeout (min)</Label>
                <Input id="set-idle" type="number" min={5} max={1440} value={idleMin} onChange={(e) => setIdleMin(Number(e.target.value))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-retention">Audit retention (days)</Label>
                <Input id="set-retention" type="number" min={365} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} />
              </div>
            </div>

            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? "Saving…" : "Save settings"}
            </Button>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
