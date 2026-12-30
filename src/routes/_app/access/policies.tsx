import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, RotateCcw, Save } from "lucide-react";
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
import { useAuthorization } from "@/hooks/use-permission";
import { useI18n } from "@/lib/i18n";
import { accessPolicyUpdateSchema } from "@/features/access/schemas";
import { AppError, getErrorMessage } from "@/lib/errors";
import { membershipKeys } from "@/lib/query-keys";
import {
  deleteBranchAccessPolicyOverrideFn,
  getAccessPolicyFn,
  upsertAccessPolicyFn,
} from "@/server/functions/access";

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

const REQUIRED_NUMERIC_LABELS: Record<PolicyNumericField, string> = {
  dynamicQrTtlSeconds: "Dynamic QR TTL (seconds)",
  duplicateWindowMinutes: "Duplicate Window (minutes)",
  autoCheckoutAfterHours: "Auto Check-Out After (hours)",
  staleSessionWarningHours: "Stale Warning (hours)",
  failedAttemptAlertThreshold: "Denial Alert Threshold",
  failedAttemptWindowMinutes: "Alert Window (minutes)",
};

function parseNumericInput(raw: string): number | "" {
  if (raw.trim() === "") return "";
  const value = Number(raw);
  return Number.isFinite(value) ? value : "";
}

function AccessPoliciesPage() {
  const auth = useAuthorization();
  const { t } = useI18n();
  const qc = useQueryClient();
  const [branchScope, setBranchScope] = React.useState<string>("org_default");
  const branchId = branchScope === "org_default" ? null : branchScope;

  const q = useQuery({
    queryKey: membershipKeys.access.policies(branchId),
    queryFn: () => getAccessPolicyFn({ data: { branchId } }),
  });

  const [draft, setDraft] = React.useState<{ scope: string; value: PolicyDraft } | null>(null);
  const form: PolicyDraft | null = draft && draft.scope === branchScope ? draft.value : (q.data ?? null);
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
      if (!form) throw new Error("Policy not loaded");
      for (const [key, label] of Object.entries(REQUIRED_NUMERIC_LABELS) as [PolicyNumericField, string][]) {
        if (typeof form[key] !== "number" || !Number.isFinite(form[key])) {
          throw AppError.validation(`${label} must be a valid number.`);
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
      });
      if (!parsed.success) {
        const { fieldErrors, formErrors } = parsed.error.flatten();
        const firstIssue = parsed.error.issues[0];
        const summary = firstIssue
          ? `${REQUIRED_NUMERIC_LABELS[firstIssue.path[0] as PolicyNumericField] ?? (firstIssue.path.join(".") || "Policy")}: ${firstIssue.message}`
          : (formErrors[0] ?? "Invalid access policy settings.");
        throw AppError.validation(summary, fieldErrors);
      }
      return upsertAccessPolicyFn({ data: parsed.data });
    },
    onSuccess: async () => {
      toast.success(branchId ? "Branch override saved" : "Organization attendance policy saved");
      setDraft(null);
      await qc.invalidateQueries({ queryKey: membershipKeys.access.policies(branchId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const resetOverrideMutation = useMutation({
    mutationFn: () => deleteBranchAccessPolicyOverrideFn({ data: { branchId: branchId! } }),
    onSuccess: async () => {
      toast.success("Branch override removed — inheriting organization defaults");
      setDraft(null);
      await qc.invalidateQueries({ queryKey: membershipKeys.access.policies(branchId) });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
                  <ArrowLeft className="size-4 rtl:rotate-180" />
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
                  Inherit Org Default
                </Button>
              ) : null}
              <Button size="sm" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
                <Save className="size-4" aria-hidden="true" />
                {saveMutation.isPending ? t("common.saving") : t("access.policies.save")}
              </Button>
            </div>
          }
        />

        <div className="flex items-center gap-3">
          <Label className="text-sm">Policy Scope:</Label>
          <Select value={branchScope} onValueChange={setBranchScope}>
            <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="org_default">Organization Default</SelectItem>
              {auth.accessibleBranches.map((b) => (
                <SelectItem key={b.id} value={b.id}>Branch Override: {b.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {branchId ? (
            <span className="text-xs text-muted-foreground">
              {form.isBranchOverride ? "Custom branch override active" : "Currently inheriting org default"}
            </span>
          ) : null}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Attendance & QR Credentials</CardTitle>
              <CardDescription>Control entry methods and hybrid QR policies.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle("attendanceEnabled", "Enable Attendance Module", "Master switch for all check-ins.")}
              {toggle("qrCheckinEnabled", "Enable QR Check-In", "Allow members to check in via QR scan.")}
              {toggle("allowDynamicQr", "Allow Dynamic QR (Primary)", "Short-lived HMAC-signed single-use QR codes.")}
              {toggle("allowStaticQr", "Allow Static QR Cards", "Physical printed cards (revocable bearer tokens).")}
              {toggle("manualCheckinEnabled", "Allow Manual Check-In", "Still enforces all eligibility rules.")}
              {toggle("manualCheckoutEnabled", "Allow Manual Check-Out", "Allow staff to close open sessions.")}
              <div className="grid gap-3 sm:grid-cols-2 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs">Dynamic QR TTL (seconds)</Label>
                  <Input
                    type="number"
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
                  <Label className="text-xs">Attendance Timezone (optional)</Label>
                  <Input
                    placeholder="Branch timezone (e.g. Africa/Cairo)"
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
              <CardTitle className="text-base">Eligibility, Duplicates & Devices</CardTitle>
              <CardDescription>Authoritative server-side enforcement rules.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle("requireActiveSubscription", "Require Active Subscription", "Block members with no active paid plan.")}
              {toggle("blockFrozenSubscriptions", "Block Frozen Subscriptions", "Deny access while subscription is frozen.")}
              {toggle("blockExpiredSubscriptions", "Block Expired Subscriptions", "Deny access after subscription end date.")}
              {toggle("requireCheckout", "Require Check-Out", "Flag sessions that remain open past warning hours.")}
              {toggle("autoCheckoutEnabled", "Enable Auto Check-Out (Opt-In)", "pg_cron closes stale sessions and logs audit events.")}
              {toggle("enforceDeviceAuth", "Enforce Registered Device Auth", "Require verified device binding on every scan.")}

              <div className="grid gap-3 sm:grid-cols-2 pt-1">
                <div className="space-y-1">
                  <Label className="text-xs">Duplicate Window (minutes)</Label>
                  <Input
                    type="number"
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
                  <Label className="text-xs">Duplicate Entry Action</Label>
                  <Select
                    value={form.duplicateEntryPolicy}
                    onValueChange={(v) =>
                      setForm((prev) =>
                        prev ? { ...prev, duplicateEntryPolicy: v as PolicyState["duplicateEntryPolicy"] } : prev,
                      )
                    }
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="block_open_session">Block</SelectItem>
                      <SelectItem value="warn">Manual Review</SelectItem>
                      <SelectItem value="allow">Allow</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Auto Check-Out After (hours)</Label>
                  <Input
                    type="number"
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
                  <Label className="text-xs">Stale Warning (hours)</Label>
                  <Input
                    type="number"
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
                  <Label className="text-xs">Denial Alert Threshold</Label>
                  <Input
                    type="number"
                    min={2}
                    max={100}
                    value={form.failedAttemptAlertThreshold}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) => (prev ? { ...prev, failedAttemptAlertThreshold: next } : prev));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Alert Window (minutes)</Label>
                  <Input
                    type="number"
                    min={1}
                    max={1440}
                    value={form.failedAttemptWindowMinutes}
                    onChange={(e) => {
                      const next = parseNumericInput(e.target.value);
                      setForm((prev) => (prev ? { ...prev, failedAttemptWindowMinutes: next } : prev));
                    }}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </ProtectedRoute>
  );
}
