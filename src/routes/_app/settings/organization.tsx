import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { membershipSettingsQueryOptions } from "@/features/members/queries";
import { membershipSettingsSchema } from "@/features/members/schemas";
import { updateOrgSettingsSchema } from "@/features/organization/schemas";
import { getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import { updateMembershipSettingsFn } from "@/server/functions/members";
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

      <MembershipLifecycleSettingsCard />

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Attendance &amp; QR Access Policies</CardTitle>
          <CardDescription>
            Manage QR check-in rules, static/dynamic credential policies, duplicate intervals (default 5 min),
            check-out rules, auto-checkout, and scanner device authentication (org defaults + branch overrides).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link to="/access/policies">Open Attendance &amp; QR Policies</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function MembershipLifecycleSettingsCard() {
  const queryClient = useQueryClient();
  const query = useQuery(membershipSettingsQueryOptions);
  const ms = query.data;

  const [requireNatId, setRequireNatId] = React.useState(false);
  const [requireVerified, setRequireVerified] = React.useState(false);
  const [dupPhone, setDupPhone] = React.useState<"allow" | "warn" | "block">("block");
  const [dupNatId, setDupNatId] = React.useState<"allow" | "warn" | "block">("block");
  const [branchMode, setBranchMode] = React.useState<"all_branches" | "home_branch_only" | "selected_branches">("all_branches");
  const [taxRate, setTaxRate] = React.useState(0);
  const [maxDiscount, setMaxDiscount] = React.useState(10);
  const [expiringDays, setExpiringDays] = React.useState(7);
  const [autoQr, setAutoQr] = React.useState(true);
  const [hydrated, setHydrated] = React.useState(false);

  if (ms && !hydrated) {
    setRequireNatId(ms.requireNationalId);
    setRequireVerified(ms.requireVerifiedAccountForActiveMember);
    setDupPhone(ms.duplicatePhonePolicy);
    setDupNatId(ms.duplicateNationalIdPolicy);
    setBranchMode(ms.multiBranchAccessMode);
    setTaxRate(ms.defaultTaxRatePercent);
    setMaxDiscount(ms.maxAutoDiscountPercent);
    setExpiringDays(ms.expiringSoonDays);
    setAutoQr(ms.qrAutoIssueOnMemberCreate);
    setHydrated(true);
  }

  const saveMutation = useMutation({
    mutationFn: updateMembershipSettingsFn,
    onSuccess: async () => {
      toast.success("Membership lifecycle settings saved");
      await queryClient.invalidateQueries({ queryKey: membershipKeys.membershipSettings() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (!ms) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = membershipSettingsSchema.safeParse({
      requireNationalId: requireNatId,
      requireVerifiedAccountForActiveMember: requireVerified,
      duplicatePhonePolicy: dupPhone,
      duplicateNationalIdPolicy: dupNatId,
      multiBranchAccessMode: branchMode,
      defaultTaxRatePercent: Number(taxRate),
      maxAutoDiscountPercent: Number(maxDiscount),
      expiringSoonDays: Number(expiringDays),
      qrAutoIssueOnMemberCreate: autoQr,
      memberCodePrefix: ms.memberCodePrefix,
      subscriptionCodePrefix: ms.subscriptionCodePrefix,
      paymentCodePrefix: ms.paymentCodePrefix,
      refundCodePrefix: ms.refundCodePrefix,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check membership settings.");
      return;
    }
    saveMutation.mutate({ data: parsed.data });
  };

  return (
    <form onSubmit={handleSubmit}>
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Membership Lifecycle Policies</CardTitle>
          <CardDescription>
            Duplicate detection, walk-in activation, multi-branch access, tax, and discount approval threshold.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ms-natid">Require National ID on registration</Label>
            <Switch id="ms-natid" checked={requireNatId} onCheckedChange={setRequireNatId} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ms-verified">Require verified Auth account for active members</Label>
            <Switch id="ms-verified" checked={requireVerified} onCheckedChange={setRequireVerified} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ms-autoqr">Auto-issue QR credential on member registration</Label>
            <Switch id="ms-autoqr" checked={autoQr} onCheckedChange={setAutoQr} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Duplicate phone policy</Label>
              <Select value={dupPhone} onValueChange={(v) => setDupPhone(v as "allow" | "warn" | "block")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">Block</SelectItem>
                  <SelectItem value="warn">Warn</SelectItem>
                  <SelectItem value="allow">Allow</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Duplicate National ID policy</Label>
              <Select value={dupNatId} onValueChange={(v) => setDupNatId(v as "allow" | "warn" | "block")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">Block</SelectItem>
                  <SelectItem value="warn">Warn</SelectItem>
                  <SelectItem value="allow">Allow</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Multi-branch access mode</Label>
              <Select value={branchMode} onValueChange={(v) => setBranchMode(v as typeof branchMode)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all_branches">All Branches</SelectItem>
                  <SelectItem value="selected_branches">Selected Plan Branches</SelectItem>
                  <SelectItem value="home_branch_only">Home Branch Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-tax">Default tax rate (%)</Label>
              <Input id="ms-tax" type="number" min={0} max={100} step="0.01" value={taxRate} onChange={(e) => setTaxRate(Number(e.target.value))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-disc">Max auto-discount (%) before approval</Label>
              <Input id="ms-disc" type="number" min={0} max={100} step="0.01" value={maxDiscount} onChange={(e) => setMaxDiscount(Number(e.target.value))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-exp">Expiring soon window (days)</Label>
              <Input id="ms-exp" type="number" min={1} max={60} value={expiringDays} onChange={(e) => setExpiringDays(Number(e.target.value))} />
            </div>
          </div>

          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Saving…" : "Save membership settings"}
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
