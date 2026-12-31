import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { sessionQueryOptions } from "@/features/auth/queries";
import { membershipSettingsQueryOptions } from "@/features/members/queries";
import { membershipSettingsSchema } from "@/features/members/schemas";
import { OrgCurrencyControl } from "@/features/organization/components/org-currency-control";
import { organizationDetailsQueryOptions } from "@/features/organization/queries";
import { updateOrgSettingsSchema } from "@/features/organization/schemas";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { membershipKeys, organizationKeys } from "@/lib/query-keys";
import { updateMembershipSettingsFn } from "@/server/functions/members";
import { updateOrganizationSettingsFn } from "@/server/functions/organization";
import { useOrganizationStore } from "@/stores/organization-store";

export const Route = createFileRoute("/_app/settings/organization")({
  head: () => ({ meta: [{ title: `Settings · ${APP_NAME}` }] }),
  component: () => (
    <ProtectedRoute permission="settings.manage">
      <SettingsOrganizationPage />
    </ProtectedRoute>
  ),
});

interface OrgSecurityDraft {
  allowEmployeeSelfRegistration: boolean;
  requireMfaForPrivileged: boolean;
  requireMfaForAllStaff: boolean;
  passwordMinLength: number;
  passwordRequireComplexity: boolean;
  invitationTtlHours: number;
  sessionIdleTimeoutMinutes: number;
  auditRetentionDays: number;
  defaultLocale: "en" | "ar";
}

function SettingsOrganizationPage() {
  useDocumentTitle("org.settings.pageTitle");
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const activeOrgId = useOrganizationStore((s) => s.organizationId);
  const query = useQuery(organizationDetailsQueryOptions(activeOrgId));

  React.useEffect(() => {
    if (query.data) {
      useOrganizationStore.getState().syncFromDetails(query.data);
    }
  }, [query.data]);

  const [draft, setDraft] = React.useState<OrgSecurityDraft | null>(null);

  React.useEffect(() => {
    setDraft(null);
  }, [activeOrgId]);

  const s = query.data?.organization_settings;
  const baseValues: OrgSecurityDraft = {
    allowEmployeeSelfRegistration: s?.allow_employee_self_registration ?? false,
    requireMfaForPrivileged: s?.require_mfa_for_privileged ?? true,
    requireMfaForAllStaff: s?.require_mfa_for_all_staff ?? true,
    passwordMinLength: s?.password_min_length ?? 10,
    passwordRequireComplexity: s?.password_require_complexity ?? true,
    invitationTtlHours: s?.invitation_ttl_hours ?? 168,
    sessionIdleTimeoutMinutes: s?.session_idle_timeout_minutes ?? 60,
    auditRetentionDays: s?.audit_retention_days ?? 2555,
    defaultLocale: s?.default_locale === "ar" ? "ar" : "en",
  };
  const form = draft ?? baseValues;
  const patchDraft = (patch: Partial<OrgSecurityDraft>) => {
    setDraft((prev) => ({ ...(prev ?? baseValues), ...patch }));
  };

  const selfReg = form.allowEmployeeSelfRegistration;
  const mfaPriv = form.requireMfaForPrivileged;
  const mfaStaff = form.requireMfaForAllStaff;
  const pwMin = form.passwordMinLength;
  const pwComplex = form.passwordRequireComplexity;
  const inviteTtl = form.invitationTtlHours;
  const idleMin = form.sessionIdleTimeoutMinutes;
  const retentionDays = form.auditRetentionDays;
  const defaultLocale = form.defaultLocale;

  const setSelfReg = (v: boolean) => patchDraft({ allowEmployeeSelfRegistration: v });
  const setMfaPriv = (v: boolean) => patchDraft({ requireMfaForPrivileged: v });
  const setMfaStaff = (v: boolean) => patchDraft({ requireMfaForAllStaff: v });
  const setPwMin = (v: number) => patchDraft({ passwordMinLength: v });
  const setPwComplex = (v: boolean) => patchDraft({ passwordRequireComplexity: v });
  const setInviteTtl = (v: number) => patchDraft({ invitationTtlHours: v });
  const setIdleMin = (v: number) => patchDraft({ sessionIdleTimeoutMinutes: v });
  const setRetentionDays = (v: number) => patchDraft({ auditRetentionDays: v });

  const saveMutation = useMutation({
    mutationFn: updateOrganizationSettingsFn,
    onSuccess: async (updated) => {
      setDraft(null);
      if (query.data) {
        useOrganizationStore.getState().syncFromDetails({
          ...query.data,
          organization_settings: updated,
        });
      }
      toast.success(t("org.settings.savedToast"));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: organizationKeys.details(activeOrgId) }),
        queryClient.invalidateQueries({ queryKey: sessionQueryOptions.queryKey }),
      ]);
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-64 w-full" />;
  if (query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }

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
      toast.error(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : t("org.settings.invalidValues"),
      );
      return;
    }
    saveMutation.mutate({ data: parsed.data });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("org.settings.pageTitle")}
        description={t("org.settings.subtitle")}
      />
      {query.data ? (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>
              {t("organization.currency.cardTitle", "Regional & Default Currency")}
            </CardTitle>
            <CardDescription>
              {t(
                "organization.currency.cardDescription",
                "Sets the default currency for new membership plans, cash shifts, discounts, and financial reports across this organization.",
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OrgCurrencyControl
              id="org-settings-currency"
              currentCurrencyCode={query.data.currency_code}
            />
          </CardContent>
        </Card>
      ) : null}
      <form onSubmit={handleSave}>
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle>{t("org.settings.securityCardTitle")}</CardTitle>
            <CardDescription>
              {t("org.settings.securityCardDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <Label htmlFor="set-self-reg">
                  {t("org.settings.allowSelfReg")}
                </Label>
                <p className="text-xs text-muted-foreground">
                  {t("org.settings.allowSelfRegHint")}
                </p>
              </div>
              <Switch
                id="set-self-reg"
                checked={selfReg}
                onCheckedChange={setSelfReg}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="set-mfa-priv">
                {t("org.settings.requireMfaPriv")}
              </Label>
              <Switch
                id="set-mfa-priv"
                checked={mfaPriv}
                onCheckedChange={setMfaPriv}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="set-mfa-staff">
                {t("org.settings.requireMfaStaff")}
              </Label>
              <Switch
                id="set-mfa-staff"
                checked={mfaStaff}
                onCheckedChange={setMfaStaff}
              />
            </div>
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="set-pw-complex">
                {t("org.settings.requirePwComplexity")}
              </Label>
              <Switch
                id="set-pw-complex"
                checked={pwComplex}
                onCheckedChange={setPwComplex}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="set-pw-min">
                  {t("org.settings.pwMinLength")}
                </Label>
                <Input
                  id="set-pw-min"
                  dir="ltr"
                  type="number"
                  min={8}
                  max={128}
                  value={pwMin}
                  onChange={(e) => setPwMin(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-invite-ttl">
                  {t("org.settings.inviteTtlHours")}
                </Label>
                <Input
                  id="set-invite-ttl"
                  dir="ltr"
                  type="number"
                  min={1}
                  max={720}
                  value={inviteTtl}
                  onChange={(e) => setInviteTtl(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-idle">
                  {t("org.settings.sessionIdleTimeout")}
                </Label>
                <Input
                  id="set-idle"
                  dir="ltr"
                  type="number"
                  min={5}
                  max={1440}
                  value={idleMin}
                  onChange={(e) => setIdleMin(Number(e.target.value))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="set-retention">
                  {t("org.settings.auditRetentionDays")}
                </Label>
                <Input
                  id="set-retention"
                  dir="ltr"
                  type="number"
                  min={365}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                />
              </div>
            </div>

            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? t("common.saving")
                : t("org.settings.saveButton")}
            </Button>
          </CardContent>
        </Card>
      </form>

      <MembershipLifecycleSettingsCard />

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t("org.settings.accessCardTitle")}</CardTitle>
          <CardDescription>
            {t("org.settings.accessCardDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link to="/access/policies">
              {t("org.settings.openAccessPolicies")}
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function MembershipLifecycleSettingsCard() {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const query = useQuery(membershipSettingsQueryOptions);
  const ms = query.data;

  const [requireNatId, setRequireNatId] = React.useState(false);
  const [requireVerified, setRequireVerified] = React.useState(false);
  const [dupPhone, setDupPhone] = React.useState<"allow" | "warn" | "block">(
    "block",
  );
  const [dupNatId, setDupNatId] = React.useState<"allow" | "warn" | "block">(
    "block",
  );
  const [branchMode, setBranchMode] = React.useState<
    "all_branches" | "home_branch_only" | "selected_branches"
  >("all_branches");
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
      toast.success(t("org.settings.membershipSavedToast"));
      await queryClient.invalidateQueries({
        queryKey: membershipKeys.membershipSettings(),
      });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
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
      toast.error(
        parsed.error.issues[0]
          ? translateValidationError(parsed.error.issues[0], locale)
          : t("org.settings.invalidMembershipValues"),
      );
      return;
    }
    saveMutation.mutate({ data: parsed.data });
  };

  return (
    <form onSubmit={handleSubmit}>
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{t("org.settings.membershipCardTitle")}</CardTitle>
          <CardDescription>
            {t("org.settings.membershipCardDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ms-natid">
              {t("org.settings.requireNationalId")}
            </Label>
            <Switch
              id="ms-natid"
              checked={requireNatId}
              onCheckedChange={setRequireNatId}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ms-verified">
              {t("org.settings.requireVerifiedAccount")}
            </Label>
            <Switch
              id="ms-verified"
              checked={requireVerified}
              onCheckedChange={setRequireVerified}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ms-autoqr">{t("org.settings.autoIssueQr")}</Label>
            <Switch
              id="ms-autoqr"
              checked={autoQr}
              onCheckedChange={setAutoQr}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>{t("org.settings.dupPhonePolicy")}</Label>
              <Select
                value={dupPhone}
                onValueChange={(v) => setDupPhone(v as "allow" | "warn" | "block")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">
                    {t("org.settings.policyBlock")}
                  </SelectItem>
                  <SelectItem value="warn">
                    {t("org.settings.policyWarn")}
                  </SelectItem>
                  <SelectItem value="allow">
                    {t("org.settings.policyAllow")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t("org.settings.dupNatIdPolicy")}</Label>
              <Select
                value={dupNatId}
                onValueChange={(v) => setDupNatId(v as "allow" | "warn" | "block")}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="block">
                    {t("org.settings.policyBlock")}
                  </SelectItem>
                  <SelectItem value="warn">
                    {t("org.settings.policyWarn")}
                  </SelectItem>
                  <SelectItem value="allow">
                    {t("org.settings.policyAllow")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>{t("org.settings.branchAccessMode")}</Label>
              <Select
                value={branchMode}
                onValueChange={(v) => setBranchMode(v as typeof branchMode)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all_branches">
                    {t("org.settings.branchModeAll")}
                  </SelectItem>
                  <SelectItem value="selected_branches">
                    {t("org.settings.branchModeSelected")}
                  </SelectItem>
                  <SelectItem value="home_branch_only">
                    {t("org.settings.branchModeHome")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-tax">{t("org.settings.defaultTaxRate")}</Label>
              <Input
                id="ms-tax"
                dir="ltr"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={taxRate}
                onChange={(e) => setTaxRate(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-disc">
                {t("org.settings.maxAutoDiscount")}
              </Label>
              <Input
                id="ms-disc"
                dir="ltr"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={maxDiscount}
                onChange={(e) => setMaxDiscount(Number(e.target.value))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-exp">
                {t("org.settings.expiringSoonDays")}
              </Label>
              <Input
                id="ms-exp"
                dir="ltr"
                type="number"
                min={1}
                max={60}
                value={expiringDays}
                onChange={(e) => setExpiringDays(Number(e.target.value))}
              />
            </div>
          </div>

          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending
              ? t("common.saving")
              : t("org.settings.saveMembershipButton")}
          </Button>
        </CardContent>
      </Card>
    </form>
  );
}
