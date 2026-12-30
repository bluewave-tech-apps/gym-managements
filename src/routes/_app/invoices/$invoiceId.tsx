import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Ban, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { APP_NAME } from "@/config/app";
import { PermissionGuard, ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { PrintableDocumentLayout } from "@/features/finance/components/printable-document-layout";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import { invoiceDetailsQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import {
  formatLocaleDateTime,
  formatLocaleNumber,
  formatStatusLabel,
  getLocalizedErrorMessage,
} from "@/lib/i18n-utils";
import { financeKeys } from "@/lib/query-keys";
import { voidInvoiceFn } from "@/server/functions/invoices";

export const Route = createFileRoute("/_app/invoices/$invoiceId")({
  head: () => ({ meta: [{ title: `Invoice Details · ${APP_NAME}` }] }),
  component: InvoiceDetailPage,
});

function InvoiceDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.invoices.detail.pageTitle", "Invoice Details");

  const { invoiceId } = Route.useParams();
  const queryClient = useQueryClient();
  const [voidOpen, setVoidOpen] = React.useState(false);
  const [voidReason, setVoidReason] = React.useState("");

  const query = useQuery(invoiceDetailsQueryOptions(invoiceId));

  const voidMutation = useMutation({
    mutationFn: () => voidInvoiceFn({ data: { invoiceId, reason: voidReason.trim() } }),
    onSuccess: async (res) => {
      toast.success(
        t(
          "finance.invoices.detail.voidedToast",
          { creditNoteNumber: res.creditNoteNumber ?? "" },
          `Invoice voided — Credit Note ${res.creditNoteNumber ?? ""} issued.`,
        ),
      );
      setVoidOpen(false);
      setVoidReason("");
      await queryClient.invalidateQueries({ queryKey: financeKeys.invoices.all() });
    },
    onError: (err) => toast.error(getLocalizedErrorMessage(err, locale)),
  });

  if (query.isPending) return <Skeleton className="h-96 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const inv = query.data;
  const taxColMode = inv.taxInclusive
    ? t("finance.invoices.detail.taxIncl", "Incl.")
    : t("finance.invoices.detail.taxExcl", "Excl.");
  const taxSummaryMode = inv.taxInclusive
    ? t("finance.invoices.detail.taxIncluded", "included")
    : t("finance.invoices.detail.taxAdded", "added");

  return (
    <ProtectedRoute permission="invoices.view_details" screenCode="SCR-INV-02">
      <div className="space-y-6">
        <div className="print:hidden">
          <PageHeader
            title={t(
              "finance.invoices.detail.title",
              { invoiceNumber: inv.invoiceNumber },
              `Invoice ${inv.invoiceNumber}`,
            )}
            description={t(
              "finance.invoices.detail.description",
              {
                date: formatLocaleDateTime(inv.issueDate, locale),
                paymentNumber: inv.payment.paymentNumber,
              },
              `Issued ${formatLocaleDateTime(inv.issueDate, locale)} · Payment ${inv.payment.paymentNumber}`,
            )}
            actions={
              <div className="flex flex-wrap gap-2">
                {inv.receipt ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to="/receipts/$receiptId" params={{ receiptId: inv.receipt.id }}>
                      <ReceiptText className="size-4" aria-hidden="true" />
                      {t(
                        "finance.invoices.detail.viewReceipt",
                        { receiptNumber: inv.receipt.receiptNumber },
                        `View Receipt ${inv.receipt.receiptNumber}`,
                      )}
                    </Link>
                  </Button>
                ) : null}
                {inv.status === "issued" ? (
                  <PermissionGuard permission="invoices.void">
                    <Button size="sm" variant="destructive" onClick={() => setVoidOpen(true)}>
                      <Ban className="size-4" aria-hidden="true" />
                      {t("finance.invoices.detail.voidBtn", "Void Invoice")}
                    </Button>
                  </PermissionGuard>
                ) : null}
                <Button asChild size="sm" variant="outline">
                  <Link to="/invoices">
                    <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                    {t("finance.invoices.detail.backBtn", "Invoices")}
                  </Link>
                </Button>
              </div>
            }
          />
        </div>

        <PrintableDocumentLayout
          kind="invoice"
          documentNumber={inv.invoiceNumber}
          status={inv.status}
          issuedAt={inv.issueDate}
          sellerSnapshot={inv.sellerSnapshot}
          buyerSnapshot={inv.buyerSnapshot}
          footerNote={t(
            "finance.invoices.detail.footerNote",
            "Official immutable invoice. Corrections are recorded strictly via Credit Notes.",
          )}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b text-start text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="py-2 text-start">
                    {t("finance.invoices.detail.col.lineNumber", "#")}
                  </th>
                  <th className="py-2 text-start">
                    {t("finance.invoices.detail.col.description", "Description")}
                  </th>
                  <th className="py-2 text-end">
                    {t("finance.invoices.detail.col.qty", "Qty")}
                  </th>
                  <th className="py-2 text-end">
                    {t("finance.invoices.detail.col.unitPrice", "Unit Price")}
                  </th>
                  <th className="py-2 text-end">
                    {t("finance.invoices.detail.col.discount", "Discount")}
                  </th>
                  <th className="py-2 text-end">
                    {t(
                      "finance.invoices.detail.col.tax",
                      { mode: taxColMode },
                      `Tax (${taxColMode})`,
                    )}
                  </th>
                  <th className="py-2 text-end">
                    {t("finance.invoices.detail.col.lineTotal", "Line Total")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {inv.items.map((item) => (
                  <tr key={item.id} className="border-b">
                    <td dir="ltr" className="py-2 font-mono text-xs text-start">
                      {formatLocaleNumber(item.lineNumber, locale)}
                    </td>
                    <td className="py-2">{item.description}</td>
                    <td dir="ltr" className="py-2 text-end font-mono text-xs">
                      {formatLocaleNumber(item.quantity, locale)}
                    </td>
                    <td className="py-2 text-end">
                      <MoneyDisplay
                        amount={item.unitPrice}
                        currencyCode={inv.currencyCode}
                        className="text-xs"
                      />
                    </td>
                    <td className="py-2 text-end">
                      <MoneyDisplay
                        amount={item.discountAmount}
                        currencyCode={inv.currencyCode}
                        className="text-xs"
                      />
                    </td>
                    <td className="py-2 text-end">
                      <MoneyDisplay
                        amount={item.taxAmount}
                        currencyCode={inv.currencyCode}
                        className="text-xs"
                      />
                      <span dir="ltr" className="block text-[11px] text-muted-foreground">
                        {formatLocaleNumber(item.taxRatePercent, locale)}%
                      </span>
                    </td>
                    <td className="py-2 text-end">
                      <MoneyDisplay
                        amount={item.lineTotal}
                        currencyCode={inv.currencyCode}
                        className="text-xs font-medium"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col items-end space-y-1 text-sm pt-2">
            <div className="flex w-64 justify-between">
              <span className="text-muted-foreground">
                {t("finance.invoices.detail.subtotal", "Subtotal:")}
              </span>
              <MoneyDisplay amount={inv.subtotalAmount} currencyCode={inv.currencyCode} />
            </div>
            <div className="flex w-64 justify-between">
              <span className="text-muted-foreground">
                {t("finance.invoices.detail.discount", "Discount:")}
              </span>
              <MoneyDisplay amount={`-${inv.discountAmount}`} currencyCode={inv.currencyCode} />
            </div>
            <div className="flex w-64 justify-between">
              <span className="text-muted-foreground">
                {t(
                  "finance.invoices.detail.taxSummary",
                  { mode: taxSummaryMode },
                  `Tax (${taxSummaryMode}):`,
                )}
              </span>
              <MoneyDisplay amount={inv.taxAmount} currencyCode={inv.currencyCode} />
            </div>
            <div className="flex w-64 justify-between border-t pt-2 text-base font-bold">
              <span>{t("finance.invoices.detail.total", "Total:")}</span>
              <MoneyDisplay amount={inv.totalAmount} currencyCode={inv.currencyCode} />
            </div>
          </div>

          <div className="rounded-md border p-3 text-xs grid gap-2 sm:grid-cols-3">
            <div>
              <span className="text-muted-foreground">
                {t("finance.invoices.detail.paymentRef", "Payment Ref:")}
              </span>{" "}
              <strong dir="ltr" className="font-mono inline-block">
                {inv.payment.paymentNumber}
              </strong>
            </div>
            <div>
              <span className="text-muted-foreground">
                {t("finance.invoices.detail.method", "Method:")}
              </span>{" "}
              {String(inv.paymentSnapshot.methodName ?? "—")}
            </div>
            <div>
              <span className="text-muted-foreground">
                {t("finance.invoices.detail.issuedBy", "Issued By:")}
              </span>{" "}
              {inv.issuedByName}
            </div>
          </div>

          {inv.voidReason ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              <strong>{t("finance.invoices.detail.voidedLabel", "Voided:")}</strong>{" "}
              {inv.voidReason} ({inv.voidedByName ?? ""} ·{" "}
              {inv.voidedAt ? formatLocaleDateTime(inv.voidedAt, locale) : ""})
            </div>
          ) : null}
        </PrintableDocumentLayout>

        <div className="grid gap-4 md:grid-cols-2 print:hidden">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.invoices.detail.creditNotesTitle", "Credit Notes")}
              </CardTitle>
              <CardDescription>
                {t(
                  "finance.invoices.detail.creditNotesDescription",
                  "Immutable reversal records tied to this invoice.",
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {inv.creditNotes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("finance.invoices.detail.noCreditNotes", "No credit notes issued.")}
                </p>
              ) : (
                inv.creditNotes.map((cn) => (
                  <div
                    key={cn.id}
                    className="flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <div>
                      <p dir="ltr" className="font-mono text-xs font-medium w-fit">
                        {cn.creditNoteNumber}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatStatusLabel(cn.noteType, locale, "finance.invoices.noteType")} —{" "}
                        {cn.reason}
                      </p>
                    </div>
                    <MoneyDisplay
                      amount={`-${cn.amount}`}
                      currencyCode={cn.currencyCode}
                      className="text-xs font-semibold"
                    />
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("finance.invoices.detail.einvoiceTitle", "External E-Invoice Integration")}
              </CardTitle>
              <CardDescription>
                {t(
                  "finance.invoices.detail.einvoiceDescription",
                  "Integration-ready record (no live ETA provider connected in V1).",
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {inv.integrations.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("finance.invoices.detail.noIntegrations", "No external integration record.")}
                </p>
              ) : (
                inv.integrations.map((eii) => (
                  <div
                    key={eii.id}
                    className="flex items-center justify-between rounded-md border p-3 text-sm"
                  >
                    <div>
                      <p dir="ltr" className="font-mono text-xs w-fit">
                        {eii.providerCode}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {t(
                          "finance.invoices.detail.attempts",
                          { count: formatLocaleNumber(eii.attemptCount, locale) },
                          `Attempts: ${eii.attemptCount}`,
                        )}
                      </p>
                    </div>
                    <FinanceStatusBadge status={eii.submissionStatus} />
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t(
                  "finance.invoices.detail.voidDialogTitle",
                  { invoiceNumber: inv.invoiceNumber },
                  `Void Invoice ${inv.invoiceNumber}`,
                )}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "finance.invoices.detail.voidDialogDescription",
                  "Voiding generates an immutable Credit Note and preserves the original invoice record for audit compliance.",
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="void-reason">
                {t("finance.invoices.detail.voidReasonLabel", "Void Reason *")}
              </Label>
              <Textarea
                id="void-reason"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setVoidOpen(false)}>
                {t("finance.common.cancel", "Cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={voidMutation.isPending || voidReason.trim().length < 3}
                onClick={() => voidMutation.mutate()}
              >
                {t(
                  "finance.invoices.detail.voidConfirmBtn",
                  "Confirm Void & Issue Credit Note",
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </ProtectedRoute>
  );
}
