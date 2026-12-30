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
import { DocumentToolbar } from "@/features/finance/components/document-toolbar";
import { InvoiceDocumentTemplate } from "@/features/finance/components/invoice-document-template";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { printElementIsolated } from "@/features/finance/components/print-utils";
import { SendDocumentDialog } from "@/features/finance/components/send-document-dialog";
import { FinanceStatusBadge } from "@/features/finance/components/status-badges";
import {
  getDefaultPaperSize,
  getSavedPaperSize,
  savePaperSize,
  type PrintableInvoiceData,
} from "@/features/finance/document-format";
import { invoiceDetailsQueryOptions } from "@/features/finance/queries";
import type { DocumentLocale, DocumentPaperSize } from "@/features/finance/schemas";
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
  const printRef = React.useRef<HTMLElement | null>(null);

  const [voidOpen, setVoidOpen] = React.useState(false);
  const [voidReason, setVoidReason] = React.useState("");
  const [paperSize, setPaperSize] = React.useState<DocumentPaperSize>(() =>
    getDefaultPaperSize("invoice"),
  );
  const [docLocaleOverride, setDocLocaleOverride] = React.useState<DocumentLocale | null>(null);
  const [isPrinting, setIsPrinting] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);
  const [shareChannel, setShareChannel] = React.useState<"email" | "whatsapp">("email");

  React.useEffect(() => {
    setPaperSize(getSavedPaperSize("invoice"));
  }, []);

  const docLocale: DocumentLocale = docLocaleOverride ?? locale;

  const handlePaperSizeChange = (next: DocumentPaperSize) => {
    setPaperSize(next);
    savePaperSize("invoice", next);
  };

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
  const printableInvoice: PrintableInvoiceData = {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    status: inv.status,
    issueDate: inv.issueDate,
    currencyCode: inv.currencyCode,
    subtotalAmount: inv.subtotalAmount,
    discountAmount: inv.discountAmount,
    taxAmount: inv.taxAmount,
    totalAmount: inv.totalAmount,
    taxInclusive: inv.taxInclusive,
    notes: inv.notes,
    seller: inv.seller,
    buyer: inv.buyer,
    subscription: inv.subscription,
    payment: inv.payment,
    receipt: inv.receipt,
    issuedByName: inv.issuedByName,
    voidedByName: inv.voidedByName,
    voidedAt: inv.voidedAt,
    voidReason: inv.voidReason,
    items: inv.items,
    creditNotes: inv.creditNotes,
    einvoiceQrData: inv.einvoiceQrData,
  };

  const handlePrint = async () => {
    const el = printRef.current;
    if (!el) return;
    setIsPrinting(true);
    try {
      await printElementIsolated({
        element: el,
        paperSize,
        locale: docLocale,
        title: inv.invoiceNumber,
      });
    } finally {
      setIsPrinting(false);
    }
  };

  const openShare = (channel: "email" | "whatsapp") => {
    setShareChannel(channel);
    setShareOpen(true);
  };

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

        <DocumentToolbar
          paperSize={paperSize}
          onPaperSizeChange={handlePaperSizeChange}
          docLocale={docLocale}
          onDocLocaleChange={setDocLocaleOverride}
          onPrint={() => void handlePrint()}
          isPrinting={isPrinting}
          onShareWhatsApp={() => openShare("whatsapp")}
          onShareEmail={() => openShare("email")}
        />

        {/* Live paper preview desk (chrome excluded from isolated iframe print) */}
        <div className="overflow-x-auto rounded-lg border bg-muted/30 p-4 sm:p-6 print:border-0 print:bg-white print:p-0">
          <InvoiceDocumentTemplate
            ref={printRef}
            invoice={printableInvoice}
            paperSize={paperSize}
            locale={docLocale}
          />
        </div>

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
                      <p dir="ltr" className="w-fit font-mono text-xs font-medium">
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
                      <p dir="ltr" className="w-fit font-mono text-xs">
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

        <SendDocumentDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          initialChannel={shareChannel}
          sourceType="invoice"
          documentId={inv.id}
          defaultLocale={docLocale}
          memberContacts={inv.memberContacts}
          invoice={printableInvoice}
          hasLinkedReceipt={Boolean(inv.receipt)}
        />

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
