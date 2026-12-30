import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, FileText } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DocumentToolbar } from "@/features/finance/components/document-toolbar";
import { printElementIsolated } from "@/features/finance/components/print-utils";
import { ReceiptDocumentTemplate } from "@/features/finance/components/receipt-document-template";
import { SendDocumentDialog } from "@/features/finance/components/send-document-dialog";
import {
  getDefaultPaperSize,
  getSavedPaperSize,
  savePaperSize,
  type PrintableReceiptData,
} from "@/features/finance/document-format";
import { receiptDetailsQueryOptions } from "@/features/finance/queries";
import type { DocumentLocale, DocumentPaperSize } from "@/features/finance/schemas";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_app/receipts/$receiptId")({
  head: () => ({ meta: [{ title: `Receipt Details · ${APP_NAME}` }] }),
  component: ReceiptDetailPage,
});

function ReceiptDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.receipts.detail.pageTitle", "Receipt Details");

  const { receiptId } = Route.useParams();
  const printRef = React.useRef<HTMLElement | null>(null);

  const [paperSize, setPaperSize] = React.useState<DocumentPaperSize>(() =>
    getDefaultPaperSize("receipt"),
  );
  const [docLocaleOverride, setDocLocaleOverride] = React.useState<DocumentLocale | null>(null);
  const [isPrinting, setIsPrinting] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);
  const [shareChannel, setShareChannel] = React.useState<"email" | "whatsapp">("email");

  React.useEffect(() => {
    setPaperSize(getSavedPaperSize("receipt"));
  }, []);

  const docLocale: DocumentLocale = docLocaleOverride ?? locale;

  const handlePaperSizeChange = (next: DocumentPaperSize) => {
    setPaperSize(next);
    savePaperSize("receipt", next);
  };

  const query = useQuery(receiptDetailsQueryOptions(receiptId));

  if (query.isPending) return <Skeleton className="h-96 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const r = query.data;
  const printableReceipt: PrintableReceiptData = {
    id: r.id,
    receiptNumber: r.receiptNumber,
    status: r.status,
    amount: r.amount,
    currencyCode: r.currencyCode,
    paymentMethodCode: r.paymentMethodCode,
    paymentMethodName: r.paymentMethodName,
    transactionReference: r.transactionReference,
    paymentDate: r.paymentDate,
    issuedAt: r.issuedAt,
    receivedByName: r.receivedByName,
    confirmedByName: r.confirmedByName,
    seller: r.seller,
    buyer: r.buyer,
    subscription: r.subscription,
    payment: r.payment,
    invoice: r.invoice,
    einvoiceQrData: r.einvoiceQrData,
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
        title: r.receiptNumber,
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
    <ProtectedRoute permission="receipts.view_details" screenCode="SCR-RCP-02">
      <div className="space-y-6">
        <div className="print:hidden">
          <PageHeader
            title={t(
              "finance.receipts.detail.title",
              { receiptNumber: r.receiptNumber },
              `Receipt ${r.receiptNumber}`,
            )}
            description={t(
              "finance.receipts.detail.description",
              { paymentNumber: r.payment.paymentNumber },
              `Proof of payment for ${r.payment.paymentNumber}`,
            )}
            actions={
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link to="/invoices/$invoiceId" params={{ invoiceId: r.invoice.id }}>
                    <FileText className="size-4" aria-hidden="true" />
                    {t(
                      "finance.receipts.detail.invoiceBtn",
                      { invoiceNumber: r.invoice.invoiceNumber },
                      `Invoice ${r.invoice.invoiceNumber}`,
                    )}
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link to="/receipts">
                    <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                    {t("finance.receipts.detail.backBtn", "Receipts")}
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
          <ReceiptDocumentTemplate
            ref={printRef}
            receipt={printableReceipt}
            paperSize={paperSize}
            locale={docLocale}
          />
        </div>

        <SendDocumentDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          initialChannel={shareChannel}
          sourceType="receipt"
          documentId={r.id}
          defaultLocale={docLocale}
          memberContacts={r.memberContacts}
          receipt={printableReceipt}
          hasLinkedInvoice={Boolean(r.invoice.id)}
        />
      </div>
    </ProtectedRoute>
  );
}
