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

export const Route = createFileRoute("/_app/receipts/$receiptId")({
  head: () => ({ meta: [{ title: `Receipt Details · ${APP_NAME}` }] }),
  component: ReceiptDetailPage,
});

function ReceiptDetailPage() {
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
            title={`Receipt ${r.receiptNumber}`}
            description={`Proof of payment for ${r.payment.paymentNumber}`}
            actions={
              <div className="flex gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link to="/invoices/$invoiceId" params={{ invoiceId: r.invoice.id }}>
                    <FileText className="size-4" aria-hidden="true" />
                    Invoice {r.invoice.invoiceNumber}
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link to="/receipts">
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    Receipts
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
          footerNote="This receipt confirms payment received. For itemized charges and tax details, refer to the linked Official Invoice."
        >
          <div className="rounded-lg border border-emerald-600/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-5 text-center space-y-1">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Amount Received</p>
            <p className="text-3xl font-bold text-emerald-700 dark:text-emerald-400">
              <MoneyDisplay amount={r.amount} currencyCode={r.currencyCode} />
            </p>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2 border-t pt-4">
            <div><dt className="text-xs text-muted-foreground">Payment Number</dt><dd className="font-mono font-medium">{r.payment.paymentNumber}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Related Invoice</dt><dd className="font-mono font-medium">{r.invoice.invoiceNumber}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Payment Method</dt><dd>{r.paymentMethodName}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Transaction Reference</dt><dd className="font-mono">{r.transactionReference ?? "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Received By</dt><dd>{r.receivedByName}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Confirmed By</dt><dd>{r.confirmedByName ?? "—"}</dd></div>
            <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">Payment Date</dt><dd>{new Date(r.paymentDate).toLocaleString()}</dd></div>
          </dl>
        </PrintableDocumentLayout>
      </div>
    </ProtectedRoute>
  );
}
