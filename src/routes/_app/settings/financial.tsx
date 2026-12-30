import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Save } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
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
import { financialSettingsQueryOptionsForOrg } from "@/features/finance/queries";
import { OrgCurrencyControl } from "@/features/organization/components/org-currency-control";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { getFinancialSettingsFn, updateFinancialSettingsFn } from "@/server/functions/financial-settings";
import { useOrganizationStore } from "@/stores/organization-store";

export const Route = createFileRoute("/_app/settings/financial")({
  head: () => ({ meta: [{ title: `Financial Settings · ${APP_NAME}` }] }),
  component: FinancialSettingsPage,
});

type SettingsState = Awaited<ReturnType<typeof getFinancialSettingsFn>>;

function FinancialSettingsPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.settings.title", "Financial Settings");

  const qc = useQueryClient();
  const activeOrgId = useOrganizationStore((s) => s.organizationId);
  const q = useQuery(financialSettingsQueryOptionsForOrg(activeOrgId));
  const [draft, setDraft] = React.useState<SettingsState | null>(null);

  React.useEffect(() => {
    setDraft(null);
  }, [activeOrgId]);

  const form = draft ?? q.data ?? null;

  const setForm = (
    updater: SettingsState | ((prev: SettingsState | null) => SettingsState | null),
  ) => {
    setDraft((prev) => {
      const current = prev ?? q.data ?? null;
      return typeof updater === "function" ? updater(current) : updater;
    });
  };

  const save = useMutation({
    mutationFn: () => {
      if (!form) throw new Error(t("finance.common.noneSelected", "Not loaded"));
      const { organizationId: _o, defaultCurrencyCode: _c, organizationTimezone: _t, ...payload } = form;
      return updateFinancialSettingsFn({ data: payload });
    },
    onSuccess: async () => {
      toast.success(t("finance.settings.savedToast", "Financial settings saved."));
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["financial_settings"] });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (q.isPending || !form) return <Skeleton className="h-96 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const toggle = (key: keyof SettingsState, label: string, hint: string) => (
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
    <ProtectedRoute permission="financial_settings.view" screenCode="SCR-FIN-02">
      <div className="space-y-6">
        <PageHeader
          title={t("finance.settings.title", "Financial Settings")}
          description={t(
            "finance.settings.description",
            {
              currency: form.defaultCurrencyCode,
              timezone: form.organizationTimezone,
            },
            `Unified policies (Organization default currency: ${form.defaultCurrencyCode}, timezone: ${form.organizationTimezone}). Shared tax & discount fields stay synchronized with membership settings.`,
          )}
          actions={
            <PermissionGuard permission="financial_settings.update">
              <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
                <Save className="size-4" aria-hidden="true" />
                {save.isPending
                  ? t("finance.settings.savingBtn", "Saving…")
                  : t("finance.settings.saveBtn", "Save Settings")}
              </Button>
            </PermissionGuard>
          }
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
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
              id="financial-settings-currency"
              currentCurrencyCode={form.defaultCurrencyCode}
            />
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.settings.refunds.title", "Refund Policies")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "refundsEnabled",
                t("finance.settings.refunds.enabled", "Refunds Enabled"),
                t("finance.settings.refunds.enabledHint", "Master switch for all refund requests."),
              )}
              {toggle(
                "allowRefundAfterActivation",
                t(
                  "finance.settings.refunds.afterActivation",
                  "Allow After Subscription Activation",
                ),
                t(
                  "finance.settings.refunds.afterActivationHint",
                  "Permit refunds once a subscription is active.",
                ),
              )}
              {toggle(
                "refundApprovalRequired",
                t("finance.settings.refunds.approvalRequired", "Require Manager Approval"),
                t(
                  "finance.settings.refunds.approvalRequiredHint",
                  "Route refunds through maker-checker approvals.",
                ),
              )}
              {toggle(
                "enforceRefundSod",
                t("finance.settings.refunds.enforceSod", "Enforce Separation of Duties"),
                t(
                  "finance.settings.refunds.enforceSodHint",
                  "Requester cannot approve or reject their own refund.",
                ),
              )}
              {toggle(
                "allowCashRefund",
                t("finance.settings.refunds.allowCash", "Allow Cash Refunds"),
                t("finance.settings.refunds.allowCashHint", "Requires an active open cash shift."),
              )}
              {toggle(
                "allowBankTransferRefund",
                t("finance.settings.refunds.allowBank", "Allow Bank Transfer Refunds"),
                t(
                  "finance.settings.refunds.allowBankHint",
                  "Permit refunding bank transfers.",
                ),
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.refunds.minApprovalLevels", "Min Approval Levels")}
                  </Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={1}
                    max={5}
                    value={form.refundMinApprovalLevels}
                    onChange={(e) =>
                      setForm({ ...form, refundMinApprovalLevels: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.refunds.allowedDays", "Allowed Window (Days)")}
                  </Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    placeholder={t("finance.settings.refunds.unlimited", "Unlimited")}
                    value={form.refundAllowedDays ?? ""}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        refundAllowedDays: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.refunds.maxAmount", "Max Refundable Amount")}
                  </Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder={t("finance.settings.refunds.noCap", "No cap")}
                    value={form.maxRefundableAmount ?? ""}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        maxRefundableAmount: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.refunds.modeLabel", "Cancellation Refund Mode")}
                  </Label>
                  <Select
                    value={form.refundPolicyMode}
                    onValueChange={(v) =>
                      setForm({ ...form, refundPolicyMode: v as SettingsState["refundPolicyMode"] })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual_override">
                        {t("finance.settings.refunds.mode.manual_override", "Manual Override")}
                      </SelectItem>
                      <SelectItem value="full">
                        {t("finance.settings.refunds.mode.full", "Full Refund")}
                      </SelectItem>
                      <SelectItem value="prorated_by_days">
                        {t("finance.settings.refunds.mode.prorated_by_days", "Prorated by Days")}
                      </SelectItem>
                      <SelectItem value="no_refund">
                        {t("finance.settings.refunds.mode.no_refund", "No Refund")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.settings.cashBank.title", "Cash Shifts & Bank Transfers")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "requireOpenShiftForCash",
                t("finance.settings.cashBank.requireShift", "Require Open Shift for Cash"),
                t(
                  "finance.settings.cashBank.requireShiftHint",
                  "Block cash payments without an active register shift.",
                ),
              )}
              {toggle(
                "requireReconciliationApprovalAlways",
                t(
                  "finance.settings.cashBank.alwaysReconApproval",
                  "Always Require Reconciliation Approval",
                ),
                t(
                  "finance.settings.cashBank.alwaysReconApprovalHint",
                  "Even when closing variance is zero.",
                ),
              )}
              {toggle(
                "enforceReconciliationSod",
                t("finance.settings.cashBank.enforceReconSod", "Enforce Reconciliation SoD"),
                t(
                  "finance.settings.cashBank.enforceReconSodHint",
                  "Submitter cannot approve their own closing count.",
                ),
              )}
              {toggle(
                "enforceTransferSod",
                t("finance.settings.cashBank.enforceTransferSod", "Enforce Bank Transfer SoD"),
                t(
                  "finance.settings.cashBank.enforceTransferSodHint",
                  "Recorder cannot confirm or reject the same transfer.",
                ),
              )}
              {toggle(
                "requireTransferProof",
                t("finance.settings.cashBank.requireProof", "Require Bank Transfer Proof"),
                t(
                  "finance.settings.cashBank.requireProofHint",
                  "Mandatory PDF/image upload on transfer submission.",
                ),
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.cashBank.diffThreshold", "Cash Difference Threshold")}
                  </Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.cashDifferenceApprovalThreshold}
                    onChange={(e) =>
                      setForm({ ...form, cashDifferenceApprovalThreshold: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.cashBank.dupRefPolicy", "Duplicate Transfer Ref Policy")}
                  </Label>
                  <Select
                    value={form.duplicateTransferRefPolicy}
                    onValueChange={(v) =>
                      setForm({
                        ...form,
                        duplicateTransferRefPolicy: v as "allow" | "warn" | "block",
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="block">
                        {t("finance.settings.cashBank.dupRef.block", "Block Duplicates")}
                      </SelectItem>
                      <SelectItem value="warn">
                        {t("finance.settings.cashBank.dupRef.warn", "Warn Only")}
                      </SelectItem>
                      <SelectItem value="allow">
                        {t("finance.settings.cashBank.dupRef.allow", "Allow")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.cashBank.defaultTax", "Default Tax Rate (%)")}
                  </Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={form.defaultTaxRatePercent}
                    onChange={(e) =>
                      setForm({ ...form, defaultTaxRatePercent: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.cashBank.maxAutoDiscount", "Max Auto Discount (%)")}
                  </Label>
                  <Input
                    dir="ltr"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={form.maxAutoDiscountPercent}
                    onChange={(e) =>
                      setForm({ ...form, maxAutoDiscountPercent: Number(e.target.value) })
                    }
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.settings.numbering.title", "Document Numbering")}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">{t("finance.settings.numbering.scope", "Scope")}</Label>
                <Select
                  value={form.numberingScope}
                  onValueChange={(v) =>
                    setForm({ ...form, numberingScope: v as "organization" | "branch" })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="organization">
                      {t("finance.settings.numbering.scope.organization", "Organization-wide")}
                    </SelectItem>
                    <SelectItem value="branch">
                      {t("finance.settings.numbering.scope.branch", "Per Branch")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.resetPeriod", "Reset Period")}
                </Label>
                <Select
                  value={form.numberingResetPeriod}
                  onValueChange={(v) =>
                    setForm({ ...form, numberingResetPeriod: v as "yearly" | "never" })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yearly">
                      {t("finance.settings.numbering.reset.yearly", "Yearly (Fiscal Year)")}
                    </SelectItem>
                    <SelectItem value="never">
                      {t("finance.settings.numbering.reset.never", "Continuous")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.paymentPrefix", "Payment Prefix")}
                </Label>
                <Input
                  dir="ltr"
                  value={form.paymentCodePrefix}
                  onChange={(e) =>
                    setForm({ ...form, paymentCodePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.invoicePrefix", "Invoice Prefix")}
                </Label>
                <Input
                  dir="ltr"
                  value={form.invoiceCodePrefix}
                  onChange={(e) =>
                    setForm({ ...form, invoiceCodePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.receiptPrefix", "Receipt Prefix")}
                </Label>
                <Input
                  dir="ltr"
                  value={form.receiptCodePrefix}
                  onChange={(e) =>
                    setForm({ ...form, receiptCodePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.refundPrefix", "Refund Prefix")}
                </Label>
                <Input
                  dir="ltr"
                  value={form.refundCodePrefix}
                  onChange={(e) =>
                    setForm({ ...form, refundCodePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.creditNotePrefix", "Credit Note Prefix")}
                </Label>
                <Input
                  dir="ltr"
                  value={form.creditNoteCodePrefix}
                  onChange={(e) =>
                    setForm({ ...form, creditNoteCodePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">
                  {t("finance.settings.numbering.cashShiftPrefix", "Cash Shift Prefix")}
                </Label>
                <Input
                  dir="ltr"
                  value={form.cashShiftCodePrefix}
                  onChange={(e) =>
                    setForm({ ...form, cashShiftCodePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.settings.einvoice.title", "Future E-Invoicing (Integration-Ready)")}
              </CardTitle>
              <CardDescription>
                {t(
                  "finance.settings.einvoice.description",
                  "Not active in V1. Does not claim Egyptian ETA compliance.",
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle(
                "einvoiceEnabled",
                t("finance.settings.einvoice.flagLabel", "E-Invoicing Integration Flag"),
                t(
                  "finance.settings.einvoice.flagHint",
                  "Placeholder switch for future provider integration.",
                ),
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.einvoice.trn", "Tax Registration Number (TRN)")}
                  </Label>
                  <Input
                    dir="ltr"
                    value={form.taxRegistrationNumber ?? ""}
                    onChange={(e) =>
                      setForm({ ...form, taxRegistrationNumber: e.target.value || null })
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">
                    {t("finance.settings.einvoice.taxOfficeCode", "Tax Office Code")}
                  </Label>
                  <Input
                    dir="ltr"
                    value={form.taxOfficeCode ?? ""}
                    onChange={(e) => setForm({ ...form, taxOfficeCode: e.target.value || null })}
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
