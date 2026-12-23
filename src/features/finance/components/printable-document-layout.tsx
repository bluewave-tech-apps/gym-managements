import * as React from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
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

const TITLE_MAP = {
  invoice: { label: "OFFICIAL INVOICE", accent: "border-primary text-primary" },
  receipt: { label: "PAYMENT RECEIPT", accent: "border-emerald-600 text-emerald-700 dark:text-emerald-400" },
  credit_note: { label: "CREDIT NOTE", accent: "border-amber-600 text-amber-700 dark:text-amber-400" },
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
  const meta = TITLE_MAP[kind];
  const isReceipt = kind === "receipt";

  return (
    <div className="space-y-4">
      <div className="flex justify-end print:hidden">
        <Button size="sm" variant="outline" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Print / Save PDF
        </Button>
      </div>

      <article
        className={cn(
          "mx-auto rounded-lg border bg-card p-6 text-card-foreground shadow-sm print:border-0 print:shadow-none print:p-0",
          isReceipt ? "max-w-lg" : "max-w-4xl",
        )}
      >
        <header className={cn("flex flex-wrap items-start justify-between gap-4 border-b-2 pb-4", meta.accent)}>
          <div className="space-y-1">
            <p className="text-xs font-semibold tracking-widest uppercase">{meta.label}</p>
            <h2 className="font-mono text-2xl font-bold text-foreground">{documentNumber}</h2>
            <p className="text-xs text-muted-foreground">
              Issued: {new Date(issuedAt).toLocaleString()} · Status: <span className="capitalize font-medium">{status.replace(/_/g, " ")}</span>
            </p>
          </div>
          <div className="text-end text-sm">
            <p className="font-semibold text-foreground">
              {String(sellerSnapshot.legalName ?? sellerSnapshot.organizationName ?? "Gym")}
            </p>
            <p className="text-xs text-muted-foreground">
              {String(sellerSnapshot.branchName ?? "")} ({String(sellerSnapshot.branchCode ?? "")})
            </p>
            {sellerSnapshot.branchAddress ? (
              <p className="text-xs text-muted-foreground">{String(sellerSnapshot.branchAddress)}</p>
            ) : null}
            {sellerSnapshot.branchPhone ? (
              <p className="text-xs text-muted-foreground">{String(sellerSnapshot.branchPhone)}</p>
            ) : null}
            {sellerSnapshot.taxRegistrationNumber ? (
              <p className="text-xs font-mono text-muted-foreground">
                TRN: {String(sellerSnapshot.taxRegistrationNumber)}
              </p>
            ) : null}
          </div>
        </header>

        <section className="my-5 grid gap-4 sm:grid-cols-2 rounded-md bg-muted/40 p-4 text-sm">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {kind === "receipt" ? "Received From" : "Billed To"}
            </p>
            <p className="font-semibold">{String(buyerSnapshot.fullName ?? buyerSnapshot.memberNumber ?? "-")}</p>
            <p className="text-xs font-mono text-muted-foreground">
              Member #: {String(buyerSnapshot.memberNumber ?? "-")}
            </p>
            {buyerSnapshot.primaryPhone ? (
              <p className="text-xs text-muted-foreground">{String(buyerSnapshot.primaryPhone)}</p>
            ) : null}
            {buyerSnapshot.email ? (
              <p className="text-xs text-muted-foreground">{String(buyerSnapshot.email)}</p>
            ) : null}
          </div>
          <div className="sm:text-end">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Document Type</p>
            <p className="font-medium">
              {kind === "invoice"
                ? "Official Service Invoice"
                : kind === "receipt"
                  ? "Proof of Payment Received"
                  : "Official Credit Note"}
            </p>
            {kind === "receipt" ? (
              <p className="text-xs text-muted-foreground">Separate from tax/service invoice.</p>
            ) : null}
          </div>
        </section>

        <div className="space-y-4">{children}</div>

        <footer className="mt-8 border-t pt-4 text-center text-xs text-muted-foreground">
          {footerNote ?? "System-generated immutable financial record. Preserve for your records."}
        </footer>
      </article>
    </div>
  );
}
