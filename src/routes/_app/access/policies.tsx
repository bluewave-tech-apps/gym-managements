import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, MapPin, QrCode, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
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
import { accessPolicyUpdateSchema } from "@/features/access/schemas";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useAuthorization } from "@/hooks/use-permission";
import { AppError } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { translateValidationError } from "@/lib/i18n/validation";
import { membershipKeys } from "@/lib/query-keys";
import {
  deleteBranchAccessPolicyOverrideFn,
  getAccessPolicyFn,
  upsertAccessPolicyFn,
} from "@/server/functions/access";
import {
  listBranchQrCodesFn,
  updateBranchGeofenceFn,
} from "@/server/functions/branch-qr-admin";

export const Route = createFileRoute("/_app/access/policies")({
  head: () => ({ meta: [{ title: `Attendance & QR Policies · ${APP_NAME}` }] }),
  component: AccessPoliciesPage,
});

type PolicyState = Awaited<ReturnType<typeof getAccessPolicyFn>>;
type PolicyNumericField =
  | "dynamicQrTtlSeconds"
  | "duplicateWindowMinutes"
  | "autoCheckoutAfterHours"
  | "staleSessionWarningHours"
  | "failedAttemptAlertThreshold"
  | "failedAttemptWindowMinutes";
type PolicyDraft = Omit<PolicyState, PolicyNumericField> & {
  [K in PolicyNumericField]: number | "";
};

const REQUIRED_NUMERIC_KEYS: Record<PolicyNumericField, string> = {
  dynamicQrTtlSeconds: "access.policies.dynamicQrTtlSeconds",
  duplicateWindowMinutes: "access.policies.duplicateWindowMinutes",
  autoCheckoutAfterHours: "access.policies.autoCheckoutAfterHours",
  staleSessionWarningHours: "access.policies.staleSessionWarningHours",
  failedAttemptAlertThreshold: "access.policies.failedAttemptAlertThreshold",
  failedAttemptWindowMinutes: "access.policies.failedAttemptWindowMinutes",
};

function parseNumericInput(raw: string): number | "" {
  if (raw.trim() === "") return "";
  const value = Number(raw);
  return Number.isFinite(value) ? value : "";
}

function AccessPoliciesPage() {
  useDocumentTitle("access.policies.title");
  const auth = useAuthorization();
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const [branchScope, setBranchScope] = React.useState<string>("org_default");
  const branchId = branchScope === "org_default" ? null : branchScope;

  const q = useQuery({
    queryKey: membershipKeys.access.policies(branchId),
    queryFn: () => getAccessPolicyFn({ data: { branchId } }),
  });

  const [draft, setDraft] = React.useState<{ scope: string; value: PolicyDraft } | null>(null);
  const form: PolicyDraft | null =
    draft && draft.scope === branchScope ? draft.value : (q.data ?? null);
  const setForm: React.Dispatch<React.SetStateAction<PolicyDraft | null>> = React.useCallback(
    (updater) => {
      setDraft((prev) => {
        const base = prev && prev.scope === branchScope ? prev.value : (q.data ?? null);
        const next = typeof updater === "function" ? updater(base) : updater;
        return next ? { scope: branchScope, value: next } : null;
      });
    },
    [branchScope, q.data],
  );

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!form) throw new Error(t("access.policies.notLoaded"));
      for (const [key, labelKey] of Object.entries(REQUIRED_NUMERIC_KEYS) as [
        PolicyNumericField,
        string,
      ][]) {
        if (typeof form[key] !== "number" || !Number.isFinite(form[key])) {
          throw AppError.validation(t("access.policies.invalidNumber", { field: t(labelKey) }));
        }
      }
      const parsed = accessPolicyUpdateSchema.safeParse({
        branchId,
        attendanceEnabled: form.attendanceEnabled,
        qrCheckinEnabled: form.qrCheckinEnabled,
        allowStaticQr: form.allowStaticQr,
        allowDynamicQr: form.allowDynamicQr,
        dynamicQrTtlSeconds: form.dynamicQrTtlSeconds,
        requireActiveSubscription: form.requireActiveSubscription,
        blockFrozenSubscriptions: form.blockFrozenSubscriptions,
        blockExpiredSubscriptions: form.blockExpiredSubscriptions,
        duplicateEntryPolicy: form.duplicateEntryPolicy,
        duplicateWindowMinutes: form.duplicateWindowMinutes,
        qrTtlMinutes: form.qrTtlMinutes ?? null,
        manualCheckinEnabled: form.manualCheckinEnabled,
        manualCheckoutEnabled: form.manualCheckoutEnabled,
        requireCheckout: form.requireCheckout,
        autoCheckoutEnabled: form.autoCheckoutEnabled,
        autoCheckoutAfterHours: form.autoCheckoutAfterHours,
        enforceDeviceAuth: form.enforceDeviceAuth,
        allowMultipleOpenSessions: form.allowMultipleOpenSessions,
        staleSessionWarningHours: form.staleSessionWarningHours,
        attendanceTimezone: form.attendanceTimezone || null,
        failedAttemptAlertThreshold: form.failedAttemptAlertThreshold,
        failedAttemptWindowMinutes: form.failedAttemptWindowMinutes,
        selfCheckinEnabled: form.selfCheckinEnabled,
        selfCheckinVerificationMode: form.selfCheckinVerificationMode,
        selfCheckinChallengeTtlSeconds: form.selfCheckinChallengeTtlSeconds,
        selfCheckinMaxGpsAccuracyM: form.selfCheckinMaxGpsAccuracyM,
        selfCheckinCooldownMinutes: form.selfCheckinCooldownMinutes,
        selfCheckinAllowCheckoutToggle: form.selfCheckinAllowCheckoutToggle,
        selfCheckinPendingExpiryMinutes: form.selfCheckinPendingExpiryMinutes,
        allowedPublicCidrs: form.allowedPublicCidrs,
      });
      if (!parsed.success) {
        const { fieldErrors, formErrors } = parsed.error.flatten();
        const firstIssue = parsed.error.issues[0];
        const fieldKey = firstIssue
          ? REQUIRED_NUMERIC_KEYS[firstIssue.path[0] as PolicyNumericField]
          : undefined;
        const translatedIssue = firstIssue ? translateValidationError(firstIssue, locale) : "";
        const summary = firstIssue
          ? `${fieldKey ? t(fieldKey) : (firstIssue.path.join(".") || t("access.policies.title"))}: ${translatedIssue}`
          : (formErrors[0] ? translateValidationError(formErrors[0], locale) : t("access.policies.invalidSettings"));
        throw AppError.validation(summary, fieldErrors);
      }
      return upsertAccessPolicyFn({ data: parsed.data });
    },
    onSuccess: async () => {
      toast.success(branchId ? t("access.policies.savedBranch") : t("access.policies.savedOrg"));
      setDraft(null);
      await qc.invalidateQueries({ queryKey: membershipKeys.access.policies(branchId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const resetOverrideMutation = useMutation({
    mutationFn: () => deleteBranchAccessPolicyOverrideFn({ data: { branchId: branchId! } }),
    onSuccess: async () => {
      toast.success(t("access.policies.overrideRemoved"));
      setDraft(null);
      await qc.invalidateQueries({ queryKey: membershipKeys.access.policies(branchId) });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (q.isLoading || !form) return <Skeleton className="h-96 w-full" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const toggle = (key: keyof PolicyState, label: string, hint: string) => (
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
    <ProtectedRoute permission="settings.manage" screenCode="SCR-ACC-05">
      <div className="space-y-6">
        <PageHeader
          title={t("access.policies.title")}
          description={t("access.policies.subtitle")}
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/settings/organization">
                  <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                  {t("nav.segment.settings")}
                </Link>
              </Button>
              {branchId && form.isBranchOverride ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={resetOverrideMutation.isPending}
                  onClick={() => resetOverrideMutation.mutate()}
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  {t("access.policies.inheritOrgDefault")}
                </Button>
              ) : null}
              <Button
                size="sm"
                disabled={saveMutation.isPending}
                onClick={() => saveMutation.mutate()}
              >
                <Save className="size-4" aria-hidden="true" />
                {saveMutation.isPending ? t("common.saving") : t("access.policies.save")}
              </Button>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <Label className="text-sm">{t("access.policies.scopeLabel")}</Label>
          <Select value={branchScope} onValueChange={setBranchScope}>
            <SelectTrigger className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="org_default">{t("access.policies.orgDefault")}</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {t("access.policies.branchOverrideOption", { name: b.name })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {branchId ? (
            <span className="text-xs text-muted-foreground">
              {form.isBranchOverride
                ? t("access.policies.overrideActive")
                : t("access.policies.inheritingDefault")}
            </span>
          ) : null}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("access.policies.cardCredentialsTitle")}
              </CardTitle>
              <CardDescription>{t("access.policies.cardCredentialsDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "attendanceEnabled",
                t("access.policies.attendanceEnabled"),
                t("access.policies.attendanceEnabledHint"),
              )}
              {toggle(
                "qrCheckinEnabled",
                t("access.policies.qrCheckinEnabled"),
                t("access.policies.qrCheckinEnabledHint"),
              )}
              {toggle(
                "allowDynamicQr",
                t("access.policies.allowDynamicQr"),
                t("access.policies.allowDynamicQrHint"),
              )}
              {toggle(
                "allowStaticQr",
                t("access.policies.allowStaticQr"),
                t("access.policies.allowStaticQrHint"),
              )}
              {toggle(
                "manualCheckinEnabled",
                t("access.policies.manualCheckinEnabled"),
                t("access.policies.manualCheckinEnabledHint"),
              )}
              {toggle(
                "manualCheckoutEnabled",
                t("access.policies.manualCheckoutEnabled"),
                t("access.policies.manualCheckoutEnabledHint"),
              )}
              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("access.policies.dynamicQrTtlSeconds")}</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={15}
                    max={600}
                    value={form.dynamicQrTtlSeconds}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) => (prev ? { ...prev, dynamicQrTtlSeconds: next } : prev));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("access.policies.attendanceTimezone")}</Label>
                  <Input
                    dir="ltr"
                    placeholder={t("access.policies.attendanceTimezonePlaceholder")}
                    value={form.attendanceTimezone ?? ""}
                    onChange={(e) => {
                      const next = e.target.value || null;
                      setForm((prev) => (prev ? { ...prev, attendanceTimezone: next } : prev));
                    }}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("access.policies.cardRulesTitle")}</CardTitle>
              <CardDescription>{t("access.policies.cardRulesDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "requireActiveSubscription",
                t("access.policies.requireActiveSubscription"),
                t("access.policies.requireActiveSubscriptionHint"),
              )}
              {toggle(
                "blockFrozenSubscriptions",
                t("access.policies.blockFrozenSubscriptions"),
                t("access.policies.blockFrozenSubscriptionsHint"),
              )}
              {toggle(
                "blockExpiredSubscriptions",
                t("access.policies.blockExpiredSubscriptions"),
                t("access.policies.blockExpiredSubscriptionsHint"),
              )}
              {toggle(
                "requireCheckout",
                t("access.policies.requireCheckout"),
                t("access.policies.requireCheckoutHint"),
              )}
              {toggle(
                "autoCheckoutEnabled",
                t("access.policies.autoCheckoutEnabled"),
                t("access.policies.autoCheckoutEnabledHint"),
              )}
              {toggle(
                "enforceDeviceAuth",
                t("access.policies.enforceDeviceAuth"),
                t("access.policies.enforceDeviceAuthHint"),
              )}

              <div className="grid gap-3 pt-1 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">{t("access.policies.duplicateWindowMinutes")}</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={1440}
                    value={form.duplicateWindowMinutes}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) => (prev ? { ...prev, duplicateWindowMinutes: next } : prev));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("access.policies.duplicateEntryPolicy")}</Label>
                  <Select
                    value={form.duplicateEntryPolicy}
                    onValueChange={(v) =>
                      setForm((prev) =>
                        prev
                          ? { ...prev, duplicateEntryPolicy: v as PolicyState["duplicateEntryPolicy"] }
                          : prev,
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="block_open_session">
                        {t("access.enum.duplicatePolicy.block_open_session")}
                      </SelectItem>
                      <SelectItem value="warn">
                        {t("access.enum.duplicatePolicy.warn")}
                      </SelectItem>
                      <SelectItem value="allow">
                        {t("access.enum.duplicatePolicy.allow")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">{t("access.policies.autoCheckoutAfterHours")}</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={1}
                    max={48}
                    value={form.autoCheckoutAfterHours}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) => (prev ? { ...prev, autoCheckoutAfterHours: next } : prev));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("access.policies.staleSessionWarningHours")}
                  </Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={1}
                    max={48}
                    value={form.staleSessionWarningHours}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) => (prev ? { ...prev, staleSessionWarningHours: next } : prev));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("access.policies.failedAttemptAlertThreshold")}
                  </Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={2}
                    max={100}
                    value={form.failedAttemptAlertThreshold}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) =>
                        prev ? { ...prev, failedAttemptAlertThreshold: next } : prev,
                      );
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("access.policies.failedAttemptWindowMinutes")}
                  </Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={1}
                    max={1440}
                    value={form.failedAttemptWindowMinutes}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) =>
                        prev ? { ...prev, failedAttemptWindowMinutes: next } : prev,
                      );
                    }}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Device-Free Self Check-in & Geofence Settings */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{t("admin.sci.geofence.title")}</CardTitle>
                  <CardDescription>{t("admin.sci.geofence.desc")}</CardDescription>
                </div>
                <Button variant="outline" size="sm" asChild className="gap-1.5">
                  <Link to="/access/branch-qr">
                    <QrCode className="size-4" aria-hidden="true" />
                    {t("admin.sci.manageQr")}
                  </Link>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                {toggle(
                  "selfCheckinEnabled",
                  "Enable Member Self Check-in",
                  "Allow members to scan the printed entrance QR code using their own phone.",
                )}
                {toggle(
                  "selfCheckinAllowCheckoutToggle",
                  "Allow Check-Out Toggle",
                  "If already checked in at the same branch, show a Check-Out button.",
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <Label className="text-xs">Verification Mode</Label>
                  <Select
                    value={form.selfCheckinVerificationMode}
                    onValueChange={(v) =>
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              selfCheckinVerificationMode: v as PolicyState["selfCheckinVerificationMode"],
                            }
                          : prev,
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="frictionless">{t("checkin.mode.frictionless")}</SelectItem>
                      <SelectItem value="balanced">{t("checkin.mode.balanced")}</SelectItem>
                      <SelectItem value="strict">{t("checkin.mode.strict")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Challenge TTL (sec)</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={30}
                    max={600}
                    value={form.selfCheckinChallengeTtlSeconds}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setForm((prev) =>
                          prev ? { ...prev, selfCheckinChallengeTtlSeconds: val } : prev,
                        );
                      }
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Max GPS Accuracy (m)</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={20}
                    max={500}
                    value={form.selfCheckinMaxGpsAccuracyM}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setForm((prev) =>
                          prev ? { ...prev, selfCheckinMaxGpsAccuracyM: val } : prev,
                        );
                      }
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Cooldown Window (min)</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={1440}
                    value={form.selfCheckinCooldownMinutes}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setForm((prev) =>
                          prev ? { ...prev, selfCheckinCooldownMinutes: val } : prev,
                        );
                      }
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Pending Expiry (min)</Label>
                  <Input
                    type="number"
                    dir="ltr"
                    min={5}
                    max={240}
                    value={form.selfCheckinPendingExpiryMinutes}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setForm((prev) =>
                          prev ? { ...prev, selfCheckinPendingExpiryMinutes: val } : prev,
                        );
                      }
                    }}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                  <Label className="text-xs">Allowed Branch Public IP CIDRs (comma-separated)</Label>
                  <Input
                    dir="ltr"
                    placeholder="203.0.113.10/32, 198.51.100.0/24"
                    value={(form.allowedPublicCidrs ?? []).join(", ")}
                    onChange={(e) => {
                      const next = e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean);
                      setForm((prev) => (prev ? { ...prev, allowedPublicCidrs: next } : prev));
                    }}
                  />
                </div>
              </div>

              {branchId ? <BranchGeofenceEditor branchId={branchId} /> : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </ProtectedRoute>
  );
}

function BranchGeofenceEditor({ branchId }: { branchId: string }) {
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["access", "branch-qr"],
    queryFn: () => listBranchQrCodesFn(),
  });
  const branch = q.data?.branches.find((b) => b.id === branchId);

  const [lat, setLat] = React.useState("");
  const [lng, setLng] = React.useState("");
  const [radius, setRadius] = React.useState("150");

  React.useEffect(() => {
    if (!branch) return;
    setLat(branch.latitude !== null ? String(branch.latitude) : "");
    setLng(branch.longitude !== null ? String(branch.longitude) : "");
    setRadius(String(branch.geofenceRadiusMeters ?? 150));
  }, [branch]);

  const saveGeo = useMutation({
    mutationFn: () =>
      updateBranchGeofenceFn({
        data: {
          branchId,
          latitude: lat.trim() ? Number(lat) : null,
          longitude: lng.trim() ? Number(lng) : null,
          geofenceRadiusMeters: Number(radius) || 150,
        },
      }),
    onSuccess: () => {
      toast.success(t("admin.sci.geofence.saveBranch"));
      void qc.invalidateQueries({ queryKey: ["access", "branch-qr"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setLat(pos.coords.latitude.toFixed(6));
      setLng(pos.coords.longitude.toFixed(6));
    });
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Branch Geofence Coordinates</p>
        <Button type="button" variant="outline" size="sm" onClick={handleUseMyLocation} className="gap-1.5">
          <MapPin className="size-3.5" aria-hidden="true" />
          {t("admin.sci.geofence.useLocation")}
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label className="text-xs">Latitude</Label>
          <Input dir="ltr" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="30.044420" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Longitude</Label>
          <Input dir="ltr" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="31.235712" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Geofence Radius (m)</Label>
          <Input dir="ltr" type="number" min={25} max={2000} value={radius} onChange={(e) => setRadius(e.target.value)} />
        </div>
      </div>
      <Button type="button" size="sm" disabled={saveGeo.isPending} onClick={() => saveGeo.mutate()}>
        {t("admin.sci.geofence.saveBranch")}
      </Button>
    </div>
  );
}
