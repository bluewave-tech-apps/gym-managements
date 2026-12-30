import * as React from "react";
import { DocumentQr } from "@/features/finance/components/document-qr";
import {
  amountToWords,
  buildVerificationQrPayload,
  formatDocumentDate,
  formatDocumentMoney,
  localizeDocumentStatus,
  localizePaymentMethod,
  type PrintableReceiptData,
} from "@/features/finance/document-format";
import type { DocumentLocale, DocumentPaperSize } from "@/features/finance/schemas";
import { cn } from "@/lib/utils";

export interface ReceiptDocumentTemplateProps {
  receipt: PrintableReceiptData;
  paperSize: DocumentPaperSize;
  locale: DocumentLocale;
}

const LABELS = {
  en: {
    paymentReceipt: "PAYMENT RECEIPT",
    docType: "Proof of Payment Received",
    separateNote: "Separate from tax / service invoice.",
    issued: "Issued",
    status: "Status",
    trn: "TRN",
    taxOffice: "Tax Office",
    receivedFrom: "Received From",
    memberNo: "Member #",
    phone: "Phone",
    subscriptionInfo: "Subscription & Invoice",
    plan: "Plan",
    period: "Period",
    amountReceived: "Amount Received",
    amountInWords: "Amount in words",
    paymentNumber: "Payment Number",
    relatedInvoice: "Related Invoice",
    paymentMethod: "Payment Method",
    transactionRef: "Transaction Reference",
    receivedBy: "Received By",
    confirmedBy: "Confirmed By",
    paymentDate: "Payment Date",
    signature: "Receiver Signature",
    stamp: "Gym Stamp",
    scanToVerify: "Scan to verify reference",
    footer:
      "This receipt confirms payment received. For itemized charges and tax details, refer to the linked Official Invoice.",
    thermalFooter: "Thank you for your payment!",
  },
  ar: {
    paymentReceipt: "إيصال استلام نقدي",
    docType: "إثبات استلام دفعة",
    separateNote: "مستند منفصل عن الفاتورة الضريبية أو الخدمية.",
    issued: "تاريخ الإصدار",
    status: "الحالة",
    trn: "الرقم الضريبي",
    taxOffice: "المأمورية",
    receivedFrom: "استلمنا من",
    memberNo: "رقم العضو",
    phone: "الهاتف",
    subscriptionInfo: "بيانات الاشتراك والفاتورة",
    plan: "الباقة",
    period: "الفترة",
    amountReceived: "المبلغ المستلم",
    amountInWords: "المبلغ كتابةً",
    paymentNumber: "رقم الدفعة",
    relatedInvoice: "الفاتورة المرتبطة",
    paymentMethod: "طريقة الدفع",
    transactionRef: "مرجع المعاملة",
    receivedBy: "استلمها",
    confirmedBy: "أكدها",
    paymentDate: "تاريخ الدفع",
    signature: "توقيع المستلم",
    stamp: "ختم النادي",
    scanToVerify: "امسح للتحقق من المرجع",
    footer:
      "يؤكد هذا الإيصال استلام الدفعة. للاطلاع على البنود وتفاصيل الضريبة يرجى مراجعة الفاتورة الرسمية المرتبطة.",
    thermalFooter: "شكرًا لدفعك!",
  },
} as const;

export const ReceiptDocumentTemplate = React.forwardRef<
  HTMLElement,
  ReceiptDocumentTemplateProps
>(function ReceiptDocumentTemplate({ receipt, paperSize, locale }, ref) {
  const l = LABELS[locale];
  const dir = locale === "ar" ? "rtl" : "ltr";
  const isThermal = paperSize === "80mm";
  const isA5 = paperSize === "a5";
  const seller = receipt.seller;
  const buyer = receipt.buyer;
  const sub = receipt.subscription;
  const orgTitle = seller.legalName || seller.organizationName;
  const methodLabel = localizePaymentMethod(
    receipt.paymentMethodCode,
    receipt.paymentMethodName,
    locale,
  );
  const statusLabel = localizeDocumentStatus(receipt.status, locale);
  const qrPayload = buildVerificationQrPayload({
    einvoiceQrData: receipt.einvoiceQrData,
    documentNumber: receipt.receiptNumber,
    issueDate: receipt.issuedAt,
    amount: receipt.amount,
    currencyCode: receipt.currencyCode,
    status: receipt.status,
  });

  if (isThermal) {
    return (
      <article
        ref={ref}
        dir={dir}
        lang={locale}
        className="print-doc-root mx-auto w-[302px] max-w-full bg-white p-3 font-sans text-[11px] leading-snug text-black shadow-sm ring-1 ring-neutral-200 print:shadow-none print:ring-0"
      >
        {/* Header */}
        <header className="space-y-1 border-b border-dashed border-black pb-2.5 text-center">
          {seller.logoUrl ? (
            <img
              src={seller.logoUrl}
              alt={orgTitle}
              className="mx-auto mb-1 max-h-10 max-w-32 object-contain grayscale"
            />
          ) : null}
          <h2 className="text-sm font-bold text-black">{orgTitle}</h2>
          <p className="text-[10px]">
            {seller.branchName} <span dir="ltr">({seller.branchCode})</span>
          </p>
          {seller.branchAddress ? <p className="text-[10px]">{seller.branchAddress}</p> : null}
          {seller.branchPhone || seller.orgPhone ? (
            <p dir="ltr" className="text-[10px]">
              {seller.branchPhone ?? seller.orgPhone}
            </p>
          ) : null}
          {seller.taxRegistrationNumber ? (
            <p className="text-[10px]">
              {l.trn}:{" "}
              <span dir="ltr" className="font-mono font-semibold">
                {seller.taxRegistrationNumber}
              </span>
            </p>
          ) : null}
        </header>

        {/* Title & Receipt Number */}
        <section className="space-y-0.5 border-b border-dashed border-black py-2 text-center">
          <p className="text-[10px] font-bold tracking-wider uppercase">{l.paymentReceipt}</p>
          <p dir="ltr" className="font-mono text-sm font-bold">
            {receipt.receiptNumber}
          </p>
          <p className="text-[10px]">{formatDocumentDate(receipt.issuedAt, locale, true)}</p>
          <div className="pt-0.5">
            <span className="inline-block border border-black px-2 py-0.5 text-[9px] font-bold uppercase">
              {statusLabel}
            </span>
          </div>
        </section>

        {/* Payer */}
        <section className="space-y-0.5 border-b border-dashed border-black py-2 text-[10px]">
          <div className="flex justify-between gap-2">
            <span>{l.receivedFrom}:</span>
            <span className="text-end font-bold">{buyer.fullName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{l.memberNo}:</span>
            <span dir="ltr" className="font-mono">
              {buyer.memberNumber}
            </span>
          </div>
          {buyer.primaryPhone ? (
            <div className="flex justify-between gap-2">
              <span>{l.phone}:</span>
              <span dir="ltr" className="font-mono">
                {buyer.primaryPhone}
              </span>
            </div>
          ) : null}
        </section>

        {/* Bold Highlighted Amount Received Box */}
        <section className="my-2 border-2 border-black p-2.5 text-center">
          <p className="text-[9px] font-bold tracking-wider uppercase">{l.amountReceived}</p>
          <p dir="ltr" className="mt-0.5 font-mono text-xl font-bold whitespace-nowrap">
            {formatDocumentMoney(receipt.amount, receipt.currencyCode, locale)}
          </p>
        </section>

        {/* Payment & Subscription Meta */}
        <section className="space-y-1 border-b border-dashed border-black py-2 text-[10px]">
          <div className="flex justify-between gap-2">
            <span>{l.paymentNumber}:</span>
            <span dir="ltr" className="font-mono font-medium">
              {receipt.payment.paymentNumber}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{l.relatedInvoice}:</span>
            <span dir="ltr" className="font-mono font-medium">
              {receipt.invoice.invoiceNumber}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{l.paymentMethod}:</span>
            <span className="font-semibold">{methodLabel}</span>
          </div>
          {receipt.transactionReference ? (
            <div className="flex justify-between gap-2">
              <span>{l.transactionRef}:</span>
              <span dir="ltr" className="font-mono">
                {receipt.transactionReference}
              </span>
            </div>
          ) : null}
          {sub ? (
            <>
              <div className="flex justify-between gap-2">
                <span>{l.plan}:</span>
                <span className="text-end font-medium">{sub.planName ?? "—"}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>{l.period}:</span>
                <span className="text-end text-[9px]">
                  {formatDocumentDate(sub.startDate, locale)} → {formatDocumentDate(sub.endDate, locale)}
                </span>
              </div>
            </>
          ) : null}
          <div className="flex justify-between gap-2">
            <span>{l.paymentDate}:</span>
            <span className="text-end">{formatDocumentDate(receipt.paymentDate, locale, true)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{l.receivedBy}:</span>
            <span className="text-end">{receipt.receivedByName}</span>
          </div>
          {receipt.confirmedByName ? (
            <div className="flex justify-between gap-2">
              <span>{l.confirmedBy}:</span>
              <span className="text-end">{receipt.confirmedByName}</span>
            </div>
          ) : null}
        </section>

        {/* QR & Footer */}
        <footer className="flex flex-col items-center gap-1.5 pt-2.5 text-center">
          <DocumentQr value={qrPayload} size={68} caption={l.scanToVerify} />
          <p className="text-[9px] font-semibold">{l.thermalFooter}</p>
          <p className="text-[8px] leading-tight text-neutral-700">{l.footer}</p>
        </footer>
      </article>
    );
  }

  // --- A4 / A5 Formal Print Layout ---
  return (
    <article
      ref={ref}
      dir={dir}
      lang={locale}
      className={cn(
        "print-doc-root mx-auto w-full bg-white text-black shadow-sm ring-1 ring-neutral-200 print:shadow-none print:ring-0",
        isA5 ? "max-w-[560px] p-5 text-[11px]" : "max-w-[794px] p-8 text-[13px]",
      )}
    >
      {/* Header */}
      <header
        className={cn(
          "flex items-start justify-between gap-4 border-b-2 border-neutral-900",
          isA5 ? "pb-3" : "pb-5",
        )}
      >
        <div className="flex items-start gap-3">
          {seller.logoUrl ? (
            <img
              src={seller.logoUrl}
              alt={orgTitle}
              className={cn(
                "shrink-0 object-contain grayscale",
                isA5 ? "max-h-10 max-w-20" : "max-h-14 max-w-28",
              )}
            />
          ) : null}
          <div className="space-y-0.5">
            <h2 className={cn("font-bold tracking-tight text-black", isA5 ? "text-base" : "text-xl")}>
              {orgTitle}
            </h2>
            <p className={cn("font-medium text-neutral-800", isA5 ? "text-[10px]" : "text-xs")}>
              {seller.branchName} <span dir="ltr" className="font-mono">({seller.branchCode})</span>
            </p>
            {seller.branchAddress ? (
              <p className={cn("text-neutral-700", isA5 ? "text-[9px]" : "text-[11px]")}>
                {seller.branchAddress}
              </p>
            ) : null}
            <div className={cn("flex flex-wrap gap-x-3 text-neutral-700", isA5 ? "text-[9px]" : "text-[11px]")}>
              {seller.branchPhone || seller.orgPhone ? (
                <span dir="ltr" className="font-mono">
                  {seller.branchPhone ?? seller.orgPhone}
                </span>
              ) : null}
              {seller.branchEmail || seller.orgEmail ? (
                <span dir="ltr">{seller.branchEmail ?? seller.orgEmail}</span>
              ) : null}
            </div>
            {seller.taxRegistrationNumber || seller.taxOfficeCode ? (
              <div className={cn("flex flex-wrap gap-x-3 pt-0.5 text-neutral-800", isA5 ? "text-[9px]" : "text-[11px]")}>
                {seller.taxRegistrationNumber ? (
                  <span>
                    {l.trn}:{" "}
                    <span dir="ltr" className="font-mono font-semibold">
                      {seller.taxRegistrationNumber}
                    </span>
                  </span>
                ) : null}
                {seller.taxOfficeCode ? (
                  <span>
                    {l.taxOffice}:{" "}
                    <span dir="ltr" className="font-mono font-medium">
                      {seller.taxOfficeCode}
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="shrink-0 space-y-1 text-end">
          <p className={cn("font-bold tracking-widest text-neutral-700 uppercase", isA5 ? "text-[9px]" : "text-[11px]")}>
            {l.paymentReceipt}
          </p>
          <p dir="ltr" className={cn("font-mono font-bold text-black", isA5 ? "text-base" : "text-2xl")}>
            {receipt.receiptNumber}
          </p>
          <p className={cn("text-neutral-700", isA5 ? "text-[9px]" : "text-[11px]")}>
            {l.issued}: {formatDocumentDate(receipt.issuedAt, locale, true)}
          </p>
          <div className="pt-1">
            <span
              className={cn(
                "inline-block border-2 border-neutral-900 font-bold tracking-wider uppercase",
                isA5 ? "px-2 py-0.5 text-[9px]" : "px-3 py-0.5 text-[11px]",
              )}
            >
              {statusLabel}
            </span>
          </div>
        </div>
      </header>

      {/* Payer & Subscription Info */}
      <section className={cn("grid grid-cols-2 gap-4", isA5 ? "my-3" : "my-5")}>
        <div className="space-y-0.5 rounded-sm border border-neutral-300 p-3">
          <p className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
            {l.receivedFrom}
          </p>
          <p className={cn("font-bold text-black", isA5 ? "text-xs" : "text-sm")}>
            {buyer.fullName}
          </p>
          <p className="text-[11px] text-neutral-800">
            {l.memberNo}:{" "}
            <span dir="ltr" className="font-mono font-medium">
              {buyer.memberNumber}
            </span>
          </p>
          {buyer.primaryPhone ? (
            <p dir="ltr" className="w-fit font-mono text-[11px] text-neutral-700">
              {buyer.primaryPhone}
            </p>
          ) : null}
          {buyer.email ? (
            <p dir="ltr" className="w-fit text-[11px] text-neutral-700">
              {buyer.email}
            </p>
          ) : null}
        </div>

        <div className="space-y-0.5 rounded-sm border border-neutral-300 p-3">
          <p className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
            {l.subscriptionInfo}
          </p>
          <p className={cn("font-bold text-black", isA5 ? "text-xs" : "text-sm")}>{l.docType}</p>
          <p className="text-[10px] text-neutral-600">{l.separateNote}</p>
          {sub ? (
            <div className="pt-1 text-[11px] text-neutral-800">
              <p>
                <strong>{l.plan}:</strong> {sub.planName ?? "—"}{" "}
                <span dir="ltr" className="font-mono text-[10px] text-neutral-600">
                  ({sub.subscriptionNumber})
                </span>
              </p>
              <p className="text-[10px] text-neutral-700">
                {l.period}: {formatDocumentDate(sub.startDate, locale)} →{" "}
                {formatDocumentDate(sub.endDate, locale)}
              </p>
            </div>
          ) : null}
        </div>
      </section>

      {/* High-Contrast Amount Received Box */}
      <section className={cn("rounded-sm border-2 border-neutral-900 bg-white text-center print-break-avoid", isA5 ? "my-3 p-4" : "my-5 p-6")}>
        <p className="text-[10px] font-bold tracking-widest text-neutral-700 uppercase">
          {l.amountReceived}
        </p>
        <p
          dir="ltr"
          className={cn(
            "mt-1 font-mono font-bold text-black whitespace-nowrap",
            isA5 ? "text-2xl" : "text-4xl",
          )}
        >
          {formatDocumentMoney(receipt.amount, receipt.currencyCode, locale)}
        </p>
        <p className={cn("mt-2 text-neutral-700", isA5 ? "text-[10px]" : "text-xs")}>
          <strong className="me-1 text-neutral-900">{l.amountInWords}:</strong>
          {amountToWords(receipt.amount, receipt.currencyCode, locale)}
        </p>
      </section>

      {/* Metadata Details Grid */}
      <section className="rounded-sm border border-neutral-300 p-4 print-break-avoid">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs">
          <div>
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.paymentNumber}
            </dt>
            <dd dir="ltr" className="mt-0.5 w-fit font-mono font-semibold text-black">
              {receipt.payment.paymentNumber}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.relatedInvoice}
            </dt>
            <dd dir="ltr" className="mt-0.5 w-fit font-mono font-semibold text-black">
              {receipt.invoice.invoiceNumber}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.paymentMethod}
            </dt>
            <dd className="mt-0.5 font-semibold text-black">{methodLabel}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.transactionRef}
            </dt>
            <dd dir="ltr" className="mt-0.5 w-fit font-mono text-neutral-900">
              {receipt.transactionReference ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.receivedBy}
            </dt>
            <dd className="mt-0.5 text-neutral-900">{receipt.receivedByName}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.confirmedBy}
            </dt>
            <dd className="mt-0.5 text-neutral-900">{receipt.confirmedByName ?? "—"}</dd>
          </div>
          <div className="col-span-2 border-t border-neutral-200 pt-2">
            <dt className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
              {l.paymentDate}
            </dt>
            <dd className="mt-0.5 font-medium text-neutral-900">
              {formatDocumentDate(receipt.paymentDate, locale, true)}
            </dd>
          </div>
        </dl>
      </section>

      {/* QR + Signature / Stamp Footer */}
      <footer
        className={cn(
          "border-t border-neutral-300 print-break-avoid",
          isA5 ? "mt-5 pt-3" : "mt-8 pt-4",
        )}
      >
        <div className="flex items-end justify-between gap-6">
          <DocumentQr
            value={qrPayload}
            size={isA5 ? 64 : 80}
            caption={l.scanToVerify}
          />
          <div className="grid flex-1 grid-cols-2 gap-6 pb-2 text-center text-[10px] text-neutral-700">
            <div className="space-y-1">
              <div className="mx-auto h-10 w-36 border-b border-dashed border-neutral-500" />
              <p className="font-semibold text-neutral-900">{l.signature}</p>
            </div>
            <div className="space-y-1">
              <div className="mx-auto h-10 w-24 border-b border-dashed border-neutral-500" />
              <p className="font-semibold text-neutral-900">{l.stamp}</p>
            </div>
          </div>
        </div>
        <p className="mt-4 border-t border-neutral-200 pt-2 text-center text-[10px] text-neutral-600">
          {l.footer}
        </p>
      </footer>
    </article>
  );
});
