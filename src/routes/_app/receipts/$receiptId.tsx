import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, FileText } from "lucide-react";
import { APP_NAME } from "@/config/app";
import { ProtectedRoute } from "@/components/auth/permission-guard";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MoneyDisplay } from "@/features/finance/components/money-display";
import { PrintableDocumentLayout } from "@/features/finance/components/printable-document-layout";
import { receiptDetailsQueryOptions } from "@/features/finance/queries";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime } from "@/lib/i18n-utils";

export const Route = createFileRoute("/_app/receipts/$receiptId")({
  head: () => ({ meta: [{ title: `Receipt Details · ${APP_NAME}` }] }),
  component: ReceiptDetailPage,
});

function ReceiptDetailPage() {
  const { t, locale } = useI18n();
  useDocumentTitle("finance.receipts.detail.pageTitle", "Receipt Details");

  const { receiptId } = Route.useParams();
  const query = useQuery(receiptDetailsQueryOptions(receiptId));

  if (query.isPending) return <Skeleton className="h-96 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  const r = query.data;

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
              <div className="flex gap-2">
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

        <PrintableDocumentLayout
          kind="receipt"
          documentNumber={r.receiptNumber}
          status={r.payment.status}
          issuedAt={r.issuedAt}
          sellerSnapshot={r.sellerSnapshot}
          buyerSnapshot={r.buyerSnapshot}
          footerNote={t(
            "finance.receipts.detail.footerNote",
            "This receipt confirms payment received. For itemized charges and tax details, refer to the linked Official Invoice.",
          )}
        >
          <div className="rounded-lg border border-emerald-600/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-5 text-center space-y-1">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              {t("finance.receipts.detail.amountReceived", "Amount Received")}
            </p>
            <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-400">
              <MoneyDisplay amount={r.amount} currencyCode={r.currencyCode} />
            </p>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2 border-t pt-4">
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.paymentNumber", "Payment Number")}
              </dt>
              <dd dir="ltr" className="font-mono font-medium w-fit">
                {r.payment.paymentNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.relatedInvoice", "Related Invoice")}
              </dt>
              <dd dir="ltr" className="font-mono font-medium w-fit">
                {r.invoice.invoiceNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.paymentMethod", "Payment Method")}
              </dt>
              <dd>{r.paymentMethodName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.transactionRef", "Transaction Reference")}
              </dt>
              <dd dir="ltr" className="font-mono w-fit">
                {r.transactionReference ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.receivedBy", "Received By")}
              </dt>
              <dd>{r.receivedByName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.confirmedBy", "Confirmed By")}
              </dt>
              <dd>{r.confirmedByName ?? "—"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">
                {t("finance.receipts.detail.paymentDate", "Payment Date")}
              </dt>
              <dd>{formatLocaleDateTime(r.paymentDate, locale)}</dd>
            </div>
          </dl>
        </PrintableDocumentLayout>
      </div>
    </ProtectedRoute>
  );
}
