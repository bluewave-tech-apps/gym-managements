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
import { financialSettingsQueryOptions } from "@/features/finance/queries";
import { getErrorMessage } from "@/lib/errors";
import { financeKeys } from "@/lib/query-keys";
import { getFinancialSettingsFn, updateFinancialSettingsFn } from "@/server/functions/financial-settings";

export const Route = createFileRoute("/_app/settings/financial")({
  head: () => ({ meta: [{ title: `Financial Settings · ${APP_NAME}` }] }),
  component: FinancialSettingsPage,
});

type SettingsState = Awaited<ReturnType<typeof getFinancialSettingsFn>>;

function FinancialSettingsPage() {
  const qc = useQueryClient();
  const q = useQuery(financialSettingsQueryOptions);
  const [draft, setDraft] = React.useState<SettingsState | null>(null);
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
      if (!form) throw new Error("Not loaded");
      const { organizationId: _o, defaultCurrencyCode: _c, organizationTimezone: _t, ...payload } = form;
      return updateFinancialSettingsFn({ data: payload });
    },
    onSuccess: async () => {
      toast.success("Financial settings saved.");
      setDraft(null);
      await qc.invalidateQueries({ queryKey: financeKeys.settings() });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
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
          title="Financial Settings"
          description={`Unified policies (Organization default currency: ${form.defaultCurrencyCode}, timezone: ${form.organizationTimezone}). Shared tax & discount fields stay synchronized with membership_settings.`}
          actions={
            <PermissionGuard permission="financial_settings.update">
              <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
                <Save className="size-4" aria-hidden="true" />
                {save.isPending ? "Saving…" : "Save Settings"}
              </Button>
            </PermissionGuard>
          }
        />

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Refund Policies</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {toggle("refundsEnabled", "Refunds Enabled", "Master switch for all refund requests.")}
              {toggle("allowRefundAfterActivation", "Allow After Subscription Activation", "Permit refunds once a subscription is active.")}
              {toggle("refundApprovalRequired", "Require Manager Approval", "Route refunds through maker-checker approvals.")}
              {toggle("enforceRefundSod", "Enforce Separation of Duties", "Requester cannot approve or reject their own refund.")}
              {toggle("allowCashRefund", "Allow Cash Refunds", "Requires an active open cash shift.")}
              {toggle("allowBankTransferRefund", "Allow Bank Transfer Refunds", "Permit refunding bank transfers.")}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label className="text-xs">Min Approval Levels</Label><Input type="number" min={1} max={5} value={form.refundMinApprovalLevels} onChange={(e) => setForm({ ...form, refundMinApprovalLevels: Number(e.target.value) })} /></div>
                <div className="space-y-1"><Label className="text-xs">Allowed Window (Days)</Label><Input type="number" min={0} placeholder="Unlimited" value={form.refundAllowedDays ?? ""} onChange={(e) => setForm({ ...form, refundAllowedDays: e.target.value === "" ? null : Number(e.target.value) })} /></div>
                <div className="space-y-1"><Label className="text-xs">Max Refundable Amount</Label><Input type="number" min={0} step="0.01" placeholder="No cap" value={form.maxRefundableAmount ?? ""} onChange={(e) => setForm({ ...form, maxRefundableAmount: e.target.value === "" ? null : Number(e.target.value) })} /></div>
                <div className="space-y-1">
                  <Label className="text-xs">Cancellation Refund Mode</Label>
                  <Select value={form.refundPolicyMode} onValueChange={(v) => setForm({ ...form, refundPolicyMode: v as SettingsState["refundPolicyMode"] })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual_override">Manual Override</SelectItem>
                      <SelectItem value="full">Full Refund</SelectItem>
                      <SelectItem value="prorated_by_days">Prorated by Days</SelectItem>
                      <SelectItem value="no_refund">No Refund</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Cash Shifts & Bank Transfers</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {toggle("requireOpenShiftForCash", "Require Open Shift for Cash", "Block cash payments without an active register shift.")}
              {toggle("requireReconciliationApprovalAlways", "Always Require Reconciliation Approval", "Even when closing variance is zero.")}
              {toggle("enforceReconciliationSod", "Enforce Reconciliation SoD", "Submitter cannot approve their own closing count.")}
              {toggle("enforceTransferSod", "Enforce Bank Transfer SoD", "Recorder cannot confirm or reject the same transfer.")}
              {toggle("requireTransferProof", "Require Bank Transfer Proof", "Mandatory PDF/image upload on transfer submission.")}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label className="text-xs">Cash Difference Threshold</Label><Input type="number" min={0} step="0.01" value={form.cashDifferenceApprovalThreshold} onChange={(e) => setForm({ ...form, cashDifferenceApprovalThreshold: Number(e.target.value) })} /></div>
                <div className="space-y-1">
                  <Label className="text-xs">Duplicate Transfer Ref Policy</Label>
                  <Select value={form.duplicateTransferRefPolicy} onValueChange={(v) => setForm({ ...form, duplicateTransferRefPolicy: v as "allow" | "warn" | "block" })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="block">Block Duplicates</SelectItem>
                      <SelectItem value="warn">Warn Only</SelectItem>
                      <SelectItem value="allow">Allow</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1"><Label className="text-xs">Default Tax Rate (%)</Label><Input type="number" min={0} max={100} step="0.01" value={form.defaultTaxRatePercent} onChange={(e) => setForm({ ...form, defaultTaxRatePercent: Number(e.target.value) })} /></div>
                <div className="space-y-1"><Label className="text-xs">Max Auto Discount (%)</Label><Input type="number" min={0} max={100} step="0.01" value={form.maxAutoDiscountPercent} onChange={(e) => setForm({ ...form, maxAutoDiscountPercent: Number(e.target.value) })} /></div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Document Numbering</CardTitle></CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs">Scope</Label>
                <Select value={form.numberingScope} onValueChange={(v) => setForm({ ...form, numberingScope: v as "organization" | "branch" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="organization">Organization-wide</SelectItem>
                    <SelectItem value="branch">Per Branch</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Reset Period</Label>
                <Select value={form.numberingResetPeriod} onValueChange={(v) => setForm({ ...form, numberingResetPeriod: v as "yearly" | "never" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="yearly">Yearly (Fiscal Year)</SelectItem>
                    <SelectItem value="never">Continuous</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1"><Label className="text-xs">Payment Prefix</Label><Input value={form.paymentCodePrefix} onChange={(e) => setForm({ ...form, paymentCodePrefix: e.target.value.toUpperCase() })} /></div>
              <div className="space-y-1"><Label className="text-xs">Invoice Prefix</Label><Input value={form.invoiceCodePrefix} onChange={(e) => setForm({ ...form, invoiceCodePrefix: e.target.value.toUpperCase() })} /></div>
              <div className="space-y-1"><Label className="text-xs">Receipt Prefix</Label><Input value={form.receiptCodePrefix} onChange={(e) => setForm({ ...form, receiptCodePrefix: e.target.value.toUpperCase() })} /></div>
              <div className="space-y-1"><Label className="text-xs">Refund Prefix</Label><Input value={form.refundCodePrefix} onChange={(e) => setForm({ ...form, refundCodePrefix: e.target.value.toUpperCase() })} /></div>
              <div className="space-y-1"><Label className="text-xs">Credit Note Prefix</Label><Input value={form.creditNoteCodePrefix} onChange={(e) => setForm({ ...form, creditNoteCodePrefix: e.target.value.toUpperCase() })} /></div>
              <div className="space-y-1"><Label className="text-xs">Cash Shift Prefix</Label><Input value={form.cashShiftCodePrefix} onChange={(e) => setForm({ ...form, cashShiftCodePrefix: e.target.value.toUpperCase() })} /></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Future E-Invoicing (Integration-Ready)</CardTitle>
              <CardDescription>Not active in V1. Does not claim Egyptian ETA compliance.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {toggle("einvoiceEnabled", "E-Invoicing Integration Flag", "Placeholder switch for future provider integration.")}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label className="text-xs">Tax Registration Number (TRN)</Label><Input value={form.taxRegistrationNumber ?? ""} onChange={(e) => setForm({ ...form, taxRegistrationNumber: e.target.value || null })} /></div>
                <div className="space-y-1"><Label className="text-xs">Tax Office Code</Label><Input value={form.taxOfficeCode ?? ""} onChange={(e) => setForm({ ...form, taxOfficeCode: e.target.value || null })} /></div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </ProtectedRoute>
  );
}
