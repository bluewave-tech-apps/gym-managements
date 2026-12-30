import * as React from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { formatLocaleDateTime, formatStatusLabel } from "@/lib/i18n-utils";
import { cn } from "@/lib/utils";

export interface PrintableDocumentLayoutProps {
  kind: "invoice" | "receipt" | "credit_note";
  documentNumber: string;
  status: string;
  issuedAt: string;
  sellerSnapshot: Record<string, unknown>;
  buyerSnapshot: Record<string, unknown>;
  children: React.ReactNode;
  footerNote?: string;
}

const ACCENT_MAP = {
  invoice: "border-primary text-primary",
  receipt: "border-emerald-600 text-emerald-700 dark:text-emerald-400",
  credit_note: "border-amber-600 text-amber-700 dark:text-amber-400",
} as const;

/**
 * Clean printable document layout supporting A4/PDF browser printing (`window.print()`),
 * thermal-friendly receipts, and EN/AR RTL layout.
 */
export function PrintableDocumentLayout({
  kind,
  documentNumber,
  status,
  issuedAt,
  sellerSnapshot,
  buyerSnapshot,
  children,
  footerNote,
}: PrintableDocumentLayoutProps) {
  const { t, locale } = useI18n();
  const accent = ACCENT_MAP[kind];
  const isReceipt = kind === "receipt";

  const kindLabel =
    kind === "invoice"
      ? t("finance.doc.kind.invoice", "OFFICIAL INVOICE")
      : kind === "receipt"
        ? t("finance.doc.kind.receipt", "PAYMENT RECEIPT")
        : t("finance.doc.kind.credit_note", "CREDIT NOTE");

  const docTypeLabel =
    kind === "invoice"
      ? t("finance.doc.type.invoice", "Official Service Invoice")
      : kind === "receipt"
        ? t("finance.doc.type.receipt", "Proof of Payment Received")
        : t("finance.doc.type.credit_note", "Official Credit Note");

  const statusLabel = formatStatusLabel(status, locale, "finance.status");

  return (
    <div className="space-y-4">
      <div className="flex justify-end print:hidden">
        <Button size="sm" variant="outline" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          {t("finance.doc.printSavePdf", "Print / Save PDF")}
        </Button>
      </div>

      <article
        className={cn(
          "print-doc-root mx-auto rounded-lg border bg-white p-6 text-black shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none",
          isReceipt ? "max-w-lg" : "max-w-4xl",
        )}
      >
        <header className={cn("flex flex-wrap items-start justify-between gap-4 border-b-2 pb-4", accent)}>
          <div className="space-y-1">
            <p className="text-xs font-semibold tracking-widest uppercase">{kindLabel}</p>
            <h2 dir="ltr" className="font-mono text-2xl font-bold text-foreground w-fit">
              {documentNumber}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("finance.doc.issued", "Issued")}: {formatLocaleDateTime(issuedAt, locale)} ·{" "}
              {t("finance.doc.status", "Status")}:{" "}
              <span className="font-medium">{statusLabel}</span>
            </p>
          </div>
          <div className="text-end text-sm">
            <p className="font-semibold text-foreground">
              {String(
                sellerSnapshot.legalName ??
                  sellerSnapshot.organizationName ??
                  t("finance.doc.defaultSellerName", "Gym"),
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {String(sellerSnapshot.branchName ?? "")}{" "}
              <span dir="ltr">({String(sellerSnapshot.branchCode ?? "")})</span>
            </p>
            {sellerSnapshot.branchAddress ? (
              <p className="text-xs text-muted-foreground">{String(sellerSnapshot.branchAddress)}</p>
            ) : null}
            {sellerSnapshot.branchPhone ? (
              <p dir="ltr" className="text-xs text-muted-foreground">
                {String(sellerSnapshot.branchPhone)}
              </p>
            ) : null}
            {sellerSnapshot.taxRegistrationNumber ? (
              <p className="text-xs font-mono text-muted-foreground">
                {t("finance.doc.trnLabel", "TRN")}:{" "}
                <span dir="ltr">{String(sellerSnapshot.taxRegistrationNumber)}</span>
              </p>
            ) : null}
          </div>
        </header>

        <section className="my-5 grid gap-4 sm:grid-cols-2 rounded-md bg-muted/40 p-4 text-sm">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {kind === "receipt"
                ? t("finance.doc.receivedFrom", "Received From")
                : t("finance.doc.billedTo", "Billed To")}
            </p>
            <p className="font-semibold">
              {String(buyerSnapshot.fullName ?? buyerSnapshot.memberNumber ?? "—")}
            </p>
            <p className="text-xs font-mono text-muted-foreground">
              {t("finance.doc.memberNumber", "Member #")}:{" "}
              <span dir="ltr">{String(buyerSnapshot.memberNumber ?? "—")}</span>
            </p>
            {buyerSnapshot.primaryPhone ? (
              <p dir="ltr" className="text-xs text-muted-foreground w-fit">
                {String(buyerSnapshot.primaryPhone)}
              </p>
            ) : null}
            {buyerSnapshot.email ? (
              <p dir="ltr" className="text-xs text-muted-foreground w-fit">
                {String(buyerSnapshot.email)}
              </p>
            ) : null}
          </div>
          <div className="sm:text-end">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t("finance.doc.documentType", "Document Type")}
            </p>
            <p className="font-medium">{docTypeLabel}</p>
            {kind === "receipt" ? (
              <p className="text-xs text-muted-foreground">
                {t("finance.doc.receiptSeparateNote", "Separate from tax/service invoice.")}
              </p>
            ) : null}
          </div>
        </section>

        <div className="space-y-4">{children}</div>

        <footer className="mt-8 border-t pt-4 text-center text-xs text-muted-foreground">
          {footerNote ??
            t(
              "finance.doc.defaultFooter",
              "System-generated immutable financial record. Preserve for your records.",
            )}
        </footer>
      </article>
    </div>
  );
}
