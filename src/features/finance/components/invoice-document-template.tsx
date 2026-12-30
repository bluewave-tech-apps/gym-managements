import * as React from "react";
import { DocumentQr } from "@/features/finance/components/document-qr";
import {
  amountToWords,
  buildVerificationQrPayload,
  formatDocumentDate,
  formatDocumentMoney,
  formatDocumentNumber,
  localizeCreditNoteType,
  localizeDocumentStatus,
  localizePaymentMethod,
  type PrintableInvoiceData,
} from "@/features/finance/document-format";
import type { DocumentLocale, DocumentPaperSize } from "@/features/finance/schemas";
import { cn } from "@/lib/utils";

export interface InvoiceDocumentTemplateProps {
  invoice: PrintableInvoiceData;
  paperSize: DocumentPaperSize;
  locale: DocumentLocale;
}

const LABELS = {
  en: {
    officialInvoice: "OFFICIAL INVOICE",
    docType: "Official Service Invoice",
    issued: "Issued",
    status: "Status",
    trn: "TRN",
    taxOffice: "Tax Office",
    billedTo: "Billed To",
    memberNo: "Member #",
    subscriptionDetails: "Subscription & Reference",
    plan: "Plan",
    period: "Period",
    paymentRef: "Payment Ref",
    receiptRef: "Receipt #",
    txRef: "Transaction Ref",
    method: "Payment Method",
    issuedBy: "Issued By",
    currency: "Currency",
    colNum: "#",
    colDesc: "Description",
    colQty: "Qty",
    colUnit: "Unit Price",
    colDiscount: "Discount",
    colTaxIncl: "Tax (Incl.)",
    colTaxExcl: "Tax (Excl.)",
    colTotal: "Total",
    subtotal: "Subtotal",
    discount: "Discount",
    taxIncl: "Tax (included)",
    taxExcl: "Tax (added)",
    grandTotal: "Grand Total",
    amountInWords: "Amount in words",
    creditNotesTitle: "Credit Notes Summary",
    cnNumber: "Credit Note #",
    cnType: "Type",
    cnReason: "Reason",
    cnAmount: "Amount",
    voided: "VOIDED",
    voidReason: "Void Reason",
    signature: "Authorized Signature",
    stamp: "Gym Stamp",
    scanToVerify: "Scan to verify reference",
    footer:
      "Official immutable invoice. Corrections are recorded strictly via Credit Notes.",
    thermalFooter: "Thank you for training with us!",
    notes: "Notes",
    taxShort: "Tax",
    discShort: "Disc",
  },
  ar: {
    officialInvoice: "فاتورة رسمية",
    docType: "فاتورة خدمة رسمية",
    issued: "تاريخ الإصدار",
    status: "الحالة",
    trn: "الرقم الضريبي",
    taxOffice: "المأمورية",
    billedTo: "مفوترة إلى",
    memberNo: "رقم العضو",
    subscriptionDetails: "بيانات الاشتراك والمرجع",
    plan: "الباقة",
    period: "الفترة",
    paymentRef: "مرجع الدفع",
    receiptRef: "رقم الإيصال",
    txRef: "مرجع المعاملة",
    method: "طريقة الدفع",
    issuedBy: "أصدرت بواسطة",
    currency: "العملة",
    colNum: "#",
    colDesc: "الوصف",
    colQty: "الكمية",
    colUnit: "سعر الوحدة",
    colDiscount: "الخصم",
    colTaxIncl: "الضريبة (شاملة)",
    colTaxExcl: "الضريبة (مضافة)",
    colTotal: "الإجمالي",
    subtotal: "المجموع الفرعي",
    discount: "الخصم",
    taxIncl: "الضريبة (مشمولة)",
    taxExcl: "الضريبة (مضافة)",
    grandTotal: "الإجمالي النهائي",
    amountInWords: "المبلغ كتابةً",
    creditNotesTitle: "ملخص الإشعارات الدائنة",
    cnNumber: "رقم الإشعار",
    cnType: "النوع",
    cnReason: "السبب",
    cnAmount: "المبلغ",
    voided: "ملغاة",
    voidReason: "سبب الإلغاء",
    signature: "التوقيع المعتمد",
    stamp: "ختم النادي",
    scanToVerify: "امسح للتحقق من المرجع",
    footer:
      "فاتورة رسمية غير قابلة للتعديل. يتم تسجيل التصحيحات حصرًا عبر الإشعارات الدائنة.",
    thermalFooter: "شكرًا لاشتراكك معنا!",
    notes: "ملاحظات",
    taxShort: "ضريبة",
    discShort: "خصم",
  },
} as const;

export const InvoiceDocumentTemplate = React.forwardRef<
  HTMLElement,
  InvoiceDocumentTemplateProps
>(function InvoiceDocumentTemplate({ invoice, paperSize, locale }, ref) {
  const l = LABELS[locale];
  const dir = locale === "ar" ? "rtl" : "ltr";
  const isThermal = paperSize === "80mm";
  const isA5 = paperSize === "a5";
  const seller = invoice.seller;
  const buyer = invoice.buyer;
  const sub = invoice.subscription;
  const orgTitle = seller.legalName || seller.organizationName;
  const paymentMethodLabel = localizePaymentMethod(
    invoice.payment.methodCode,
    invoice.payment.methodName,
    locale,
  );
  const statusLabel = localizeDocumentStatus(
    invoice.status === "issued" && invoice.payment.status === "completed"
      ? "paid"
      : invoice.status,
    locale,
  );
  const qrPayload = buildVerificationQrPayload({
    einvoiceQrData: invoice.einvoiceQrData,
    documentNumber: invoice.invoiceNumber,
    issueDate: invoice.issueDate,
    amount: invoice.totalAmount,
    currencyCode: invoice.currencyCode,
    status: invoice.status,
  });

  if (isThermal) {
    return (
      <article
        ref={ref}
        dir={dir}
        lang={locale}
        className="print-doc-root mx-auto w-[302px] max-w-full bg-white p-3 font-sans text-[11px] leading-snug text-black shadow-sm ring-1 ring-neutral-200 print:shadow-none print:ring-0"
      >
        {/* Centered Header */}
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
              {l.trn}: <span dir="ltr" className="font-mono font-semibold">{seller.taxRegistrationNumber}</span>
            </p>
          ) : null}
        </header>

        {/* Doc Title & Number */}
        <section className="space-y-0.5 border-b border-dashed border-black py-2 text-center">
          <p className="text-[10px] font-bold tracking-wider uppercase">{l.officialInvoice}</p>
          <p dir="ltr" className="font-mono text-sm font-bold">
            {invoice.invoiceNumber}
          </p>
          <p className="text-[10px]">{formatDocumentDate(invoice.issueDate, locale, true)}</p>
          <div className="pt-0.5">
            <span className="inline-block border border-black px-2 py-0.5 text-[9px] font-bold uppercase">
              {statusLabel}
            </span>
          </div>
        </section>

        {/* Buyer & Subscription */}
        <section className="space-y-1 border-b border-dashed border-black py-2 text-[10px]">
          <div className="flex justify-between gap-2">
            <span className="font-medium">{l.billedTo}:</span>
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
              <span>{locale === "ar" ? "الهاتف" : "Phone"}:</span>
              <span dir="ltr" className="font-mono">
                {buyer.primaryPhone}
              </span>
            </div>
          ) : null}
          {sub ? (
            <>
              <div className="flex justify-between gap-2 pt-0.5">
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
        </section>

        {/* Stacked Items (never overflows 74mm) */}
        <section className="space-y-2 border-b border-dashed border-black py-2">
          {invoice.items.map((item) => (
            <div key={item.id} className="space-y-0.5 print-break-avoid">
              <div className="flex items-start justify-between gap-2 font-semibold">
                <span className="min-w-0 flex-1 break-words">
                  {item.lineNumber}. {item.description}
                </span>
                <span dir="ltr" className="shrink-0 font-mono whitespace-nowrap">
                  {formatDocumentMoney(item.lineTotal, invoice.currencyCode, locale)}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 text-[9px] text-neutral-800">
                <span dir="ltr" className="font-mono">
                  {formatDocumentNumber(item.quantity)} ×{" "}
                  {formatDocumentMoney(item.unitPrice, invoice.currencyCode, locale)}
                </span>
                <span>
                  {Number(item.discountAmount) > 0
                    ? `${l.discShort}: ${formatDocumentMoney(`-${item.discountAmount}`, invoice.currencyCode, locale)} · `
                    : ""}
                  {l.taxShort} ({formatDocumentNumber(item.taxRatePercent)}%):{" "}
                  <span dir="ltr" className="font-mono">
                    {formatDocumentMoney(item.taxAmount, invoice.currencyCode, locale)}
                  </span>
                </span>
              </div>
            </div>
          ))}
        </section>

        {/* Totals */}
        <section className="space-y-1 border-b border-dashed border-black py-2 text-[10px]">
          <div className="flex justify-between gap-2">
            <span>{l.subtotal}</span>
            <span dir="ltr" className="font-mono whitespace-nowrap">
              {formatDocumentMoney(invoice.subtotalAmount, invoice.currencyCode, locale)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{l.discount}</span>
            <span dir="ltr" className="font-mono whitespace-nowrap">
              {formatDocumentMoney(
                Number(invoice.discountAmount) > 0 ? `-${invoice.discountAmount}` : "0.00",
                invoice.currencyCode,
                locale,
              )}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{invoice.taxInclusive ? l.taxIncl : l.taxExcl}</span>
            <span dir="ltr" className="font-mono whitespace-nowrap">
              {formatDocumentMoney(invoice.taxAmount, invoice.currencyCode, locale)}
            </span>
          </div>
          <div className="flex justify-between gap-2 border-t border-black pt-1.5 text-xs font-bold">
            <span>{l.grandTotal}</span>
            <span dir="ltr" className="font-mono whitespace-nowrap">
              {formatDocumentMoney(invoice.totalAmount, invoice.currencyCode, locale)}
            </span>
          </div>
        </section>

        {/* Payment Meta */}
        <section className="space-y-0.5 border-b border-dashed border-black py-2 text-[10px]">
          <div className="flex justify-between gap-2">
            <span>{l.paymentRef}:</span>
            <span dir="ltr" className="font-mono">
              {invoice.payment.paymentNumber}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>{l.method}:</span>
            <span className="font-semibold">{paymentMethodLabel}</span>
          </div>
          {invoice.receipt ? (
            <div className="flex justify-between gap-2">
              <span>{l.receiptRef}:</span>
              <span dir="ltr" className="font-mono">
                {invoice.receipt.receiptNumber}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <span>{l.issuedBy}:</span>
            <span>{invoice.issuedByName}</span>
          </div>
        </section>

        {invoice.voidReason ? (
          <section className="mt-2 border border-black p-1.5 text-[10px]">
            <strong>{l.voided}:</strong> {invoice.voidReason}
          </section>
        ) : null}

        {/* QR & Footer */}
        <footer className="flex flex-col items-center gap-1.5 pt-2.5 text-center">
          <DocumentQr value={qrPayload} size={68} caption={l.scanToVerify} />
          <p className="text-[9px] font-medium">{l.thermalFooter}</p>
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
      {/* Top Header */}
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
            <div className={cn("flex flex-wrap gap-x-3 gap-y-0.5 text-neutral-700", isA5 ? "text-[9px]" : "text-[11px]")}>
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
            {l.officialInvoice}
          </p>
          <p dir="ltr" className={cn("font-mono font-bold text-black", isA5 ? "text-base" : "text-2xl")}>
            {invoice.invoiceNumber}
          </p>
          <p className={cn("text-neutral-700", isA5 ? "text-[9px]" : "text-[11px]")}>
            {l.issued}: {formatDocumentDate(invoice.issueDate, locale, true)}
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

      {/* Billed To & Subscription Grid */}
      <section
        className={cn(
          "grid grid-cols-2 gap-4 border-b border-neutral-300",
          isA5 ? "my-3 pb-3" : "my-5 pb-4",
        )}
      >
        <div className="space-y-0.5 rounded-sm border border-neutral-300 p-3">
          <p className="text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
            {l.billedTo}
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
            {l.subscriptionDetails}
          </p>
          {sub ? (
            <>
              <p className={cn("font-bold text-black", isA5 ? "text-xs" : "text-sm")}>
                {sub.planName ?? "—"}
                {sub.planCode ? (
                  <span dir="ltr" className="ms-1.5 font-mono text-[10px] font-normal text-neutral-600">
                    [{sub.planCode}]
                  </span>
                ) : null}
              </p>
              <p className="text-[11px] text-neutral-800">
                <span dir="ltr" className="font-mono">
                  {sub.subscriptionNumber}
                </span>
                {sub.durationLabel ? ` · ${sub.durationLabel}` : ""}
              </p>
              <p className="text-[11px] text-neutral-700">
                {l.period}:{" "}
                <span className="font-medium">
                  {formatDocumentDate(sub.startDate, locale)} → {formatDocumentDate(sub.endDate, locale)}
                </span>
              </p>
            </>
          ) : (
            <p className="text-[11px] font-medium text-neutral-800">{l.docType}</p>
          )}
          <div className="flex flex-wrap gap-x-3 pt-1 text-[10px] text-neutral-700">
            <span>
              {l.currency}: <span dir="ltr" className="font-mono font-semibold">{invoice.currencyCode}</span>
            </span>
            {invoice.receipt ? (
              <span>
                {l.receiptRef}:{" "}
                <span dir="ltr" className="font-mono font-semibold">
                  {invoice.receipt.receiptNumber}
                </span>
              </span>
            ) : null}
          </div>
        </div>
      </section>

      {/* Line Items Table (fixed layout, crisp column separation) */}
      <section className="print-break-avoid">
        <table className="w-full table-fixed border-collapse border border-neutral-900">
          <thead>
            <tr className="border-b-2 border-neutral-900 bg-neutral-100 text-neutral-900">
              <th
                className={cn(
                  "border-e border-neutral-300 font-bold",
                  isA5 ? "w-[6%] px-1.5 py-1.5 text-[9px]" : "w-[6%] px-2 py-2 text-[11px]",
                  "text-center",
                )}
              >
                {l.colNum}
              </th>
              <th
                className={cn(
                  "border-e border-neutral-300 text-start font-bold",
                  isA5 ? "w-[32%] px-2 py-1.5 text-[9px]" : "w-[34%] px-3 py-2 text-[11px]",
                )}
              >
                {l.colDesc}
              </th>
              <th
                className={cn(
                  "border-e border-neutral-300 text-center font-bold",
                  isA5 ? "w-[7%] px-1 py-1.5 text-[9px]" : "w-[7%] px-2 py-2 text-[11px]",
                )}
              >
                {l.colQty}
              </th>
              <th
                className={cn(
                  "border-e border-neutral-300 text-end font-bold",
                  isA5 ? "w-[14%] px-1.5 py-1.5 text-[9px]" : "w-[14%] px-2.5 py-2 text-[11px]",
                )}
              >
                {l.colUnit}
              </th>
              <th
                className={cn(
                  "border-e border-neutral-300 text-end font-bold",
                  isA5 ? "w-[13%] px-1.5 py-1.5 text-[9px]" : "w-[12%] px-2.5 py-2 text-[11px]",
                )}
              >
                {l.colDiscount}
              </th>
              <th
                className={cn(
                  "border-e border-neutral-300 text-end font-bold",
                  isA5 ? "w-[14%] px-1.5 py-1.5 text-[9px]" : "w-[13%] px-2.5 py-2 text-[11px]",
                )}
              >
                {invoice.taxInclusive ? l.colTaxIncl : l.colTaxExcl}
              </th>
              <th
                className={cn(
                  "text-end font-bold",
                  isA5 ? "w-[14%] px-1.5 py-1.5 text-[9px]" : "w-[14%] px-2.5 py-2 text-[11px]",
                )}
              >
                {l.colTotal}
              </th>
            </tr>
          </thead>
          <tbody>
            {invoice.items.map((item) => (
              <tr key={item.id} className="border-b border-neutral-300 align-top">
                <td
                  dir="ltr"
                  className={cn(
                    "border-e border-neutral-200 text-center font-mono text-neutral-700",
                    isA5 ? "px-1.5 py-2 text-[9px]" : "px-2 py-2.5 text-xs",
                  )}
                >
                  {item.lineNumber}
                </td>
                <td
                  className={cn(
                    "border-e border-neutral-200 text-start break-words",
                    isA5 ? "px-2 py-2 text-[10px]" : "px-3 py-2.5 text-xs",
                  )}
                >
                  <p className="font-semibold text-black">{item.description}</p>
                  {item.metadata?.startDate && item.metadata?.endDate ? (
                    <p className="mt-0.5 text-[10px] text-neutral-600">
                      {formatDocumentDate(item.metadata.startDate, locale)} →{" "}
                      {formatDocumentDate(item.metadata.endDate, locale)}
                    </p>
                  ) : null}
                </td>
                <td
                  dir="ltr"
                  className={cn(
                    "border-e border-neutral-200 text-center font-mono whitespace-nowrap",
                    isA5 ? "px-1 py-2 text-[9px]" : "px-2 py-2.5 text-xs",
                  )}
                >
                  {formatDocumentNumber(item.quantity)}
                </td>
                <td
                  dir="ltr"
                  className={cn(
                    "border-e border-neutral-200 text-end font-mono whitespace-nowrap",
                    isA5 ? "px-1.5 py-2 text-[9px]" : "px-2.5 py-2.5 text-xs",
                  )}
                >
                  {formatDocumentMoney(item.unitPrice, invoice.currencyCode, locale)}
                </td>
                <td
                  dir="ltr"
                  className={cn(
                    "border-e border-neutral-200 text-end font-mono whitespace-nowrap",
                    isA5 ? "px-1.5 py-2 text-[9px]" : "px-2.5 py-2.5 text-xs",
                  )}
                >
                  {formatDocumentMoney(item.discountAmount, invoice.currencyCode, locale)}
                </td>
                <td
                  className={cn(
                    "border-e border-neutral-200 text-end",
                    isA5 ? "px-1.5 py-2 text-[9px]" : "px-2.5 py-2.5 text-xs",
                  )}
                >
                  <span dir="ltr" className="block font-mono whitespace-nowrap">
                    {formatDocumentMoney(item.taxAmount, invoice.currencyCode, locale)}
                  </span>
                  <span
                    dir="ltr"
                    className="mt-0.5 inline-block border border-neutral-400 px-1 text-[9px] font-medium text-neutral-700"
                  >
                    {formatDocumentNumber(item.taxRatePercent)}%
                  </span>
                </td>
                <td
                  dir="ltr"
                  className={cn(
                    "text-end font-mono font-bold whitespace-nowrap",
                    isA5 ? "px-1.5 py-2 text-[9px]" : "px-2.5 py-2.5 text-xs",
                  )}
                >
                  {formatDocumentMoney(item.lineTotal, invoice.currencyCode, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Totals + Payment Strip */}
      <section className={cn("grid grid-cols-12 gap-4 print-break-avoid", isA5 ? "mt-3" : "mt-5")}>
        {/* Left/Start: Payment Meta & Notes */}
        <div className="col-span-6 space-y-2">
          <div className="rounded-sm border border-neutral-300 p-3 text-[11px]">
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
              <div>
                <dt className="text-[9px] font-bold tracking-wider text-neutral-600 uppercase">
                  {l.paymentRef}
                </dt>
                <dd dir="ltr" className="w-fit font-mono font-semibold text-black">
                  {invoice.payment.paymentNumber}
                </dd>
              </div>
              <div>
                <dt className="text-[9px] font-bold tracking-wider text-neutral-600 uppercase">
                  {l.method}
                </dt>
                <dd className="font-semibold text-black">{paymentMethodLabel}</dd>
              </div>
              <div>
                <dt className="text-[9px] font-bold tracking-wider text-neutral-600 uppercase">
                  {l.issuedBy}
                </dt>
                <dd className="text-neutral-900">{invoice.issuedByName}</dd>
              </div>
              {invoice.payment.transactionReference ? (
                <div>
                  <dt className="text-[9px] font-bold tracking-wider text-neutral-600 uppercase">
                    {l.txRef}
                  </dt>
                  <dd dir="ltr" className="w-fit font-mono text-neutral-900">
                    {invoice.payment.transactionReference}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {invoice.notes ? (
            <div className="rounded-sm border border-neutral-300 p-2.5 text-[10px] text-neutral-800">
              <strong className="me-1">{l.notes}:</strong>
              {invoice.notes}
            </div>
          ) : null}
        </div>

        {/* Right/End: Totals Box */}
        <div className="col-span-6">
          <div className="rounded-sm border-2 border-neutral-900 p-3">
            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-700">{l.subtotal}</span>
                <span dir="ltr" className="font-mono font-medium whitespace-nowrap">
                  {formatDocumentMoney(invoice.subtotalAmount, invoice.currencyCode, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-700">{l.discount}</span>
                <span dir="ltr" className="font-mono font-medium whitespace-nowrap">
                  {formatDocumentMoney(
                    Number(invoice.discountAmount) > 0 ? `-${invoice.discountAmount}` : "0.00",
                    invoice.currencyCode,
                    locale,
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-700">
                  {invoice.taxInclusive ? l.taxIncl : l.taxExcl}
                </span>
                <span dir="ltr" className="font-mono font-medium whitespace-nowrap">
                  {formatDocumentMoney(invoice.taxAmount, invoice.currencyCode, locale)}
                </span>
              </div>
              <div
                className={cn(
                  "flex items-center justify-between gap-2 border-t-2 border-neutral-900 pt-2 font-bold text-black",
                  isA5 ? "text-sm" : "text-base",
                )}
              >
                <span>{l.grandTotal}</span>
                <span dir="ltr" className="font-mono whitespace-nowrap">
                  {formatDocumentMoney(invoice.totalAmount, invoice.currencyCode, locale)}
                </span>
              </div>
            </div>
            <p className="mt-2 border-t border-neutral-300 pt-1.5 text-[10px] leading-snug text-neutral-700">
              <strong className="me-1 text-neutral-900">{l.amountInWords}:</strong>
              {amountToWords(invoice.totalAmount, invoice.currencyCode, locale)}
            </p>
          </div>
        </div>
      </section>

      {/* Void Banner */}
      {invoice.voidReason ? (
        <section className="mt-4 rounded-sm border-2 border-neutral-900 bg-neutral-100 p-3 text-xs print-break-avoid">
          <strong>{l.voided} — {l.voidReason}:</strong> {invoice.voidReason}
          {invoice.voidedByName || invoice.voidedAt ? (
            <span className="ms-2 text-neutral-700">
              ({invoice.voidedByName ?? ""}
              {invoice.voidedAt ? ` · ${formatDocumentDate(invoice.voidedAt, locale, true)}` : ""})
            </span>
          ) : null}
        </section>
      ) : null}

      {/* Credit Notes Summary Table (when present) */}
      {invoice.creditNotes.length > 0 ? (
        <section className="mt-4 space-y-1.5 print-break-avoid">
          <h3 className="text-[11px] font-bold tracking-wider text-neutral-800 uppercase">
            {l.creditNotesTitle}
          </h3>
          <table className="w-full border-collapse border border-neutral-400 text-[11px]">
            <thead>
              <tr className="bg-neutral-100">
                <th className="border border-neutral-300 px-2 py-1 text-start font-bold">
                  {l.cnNumber}
                </th>
                <th className="border border-neutral-300 px-2 py-1 text-start font-bold">
                  {l.cnType}
                </th>
                <th className="border border-neutral-300 px-2 py-1 text-start font-bold">
                  {l.cnReason}
                </th>
                <th className="border border-neutral-300 px-2 py-1 text-end font-bold">
                  {l.cnAmount}
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.creditNotes.map((cn) => (
                <tr key={cn.id}>
                  <td dir="ltr" className="border border-neutral-300 px-2 py-1 font-mono">
                    {cn.creditNoteNumber}
                  </td>
                  <td className="border border-neutral-300 px-2 py-1">
                    {localizeCreditNoteType(cn.noteType, locale)}
                  </td>
                  <td className="border border-neutral-300 px-2 py-1">{cn.reason}</td>
                  <td dir="ltr" className="border border-neutral-300 px-2 py-1 text-end font-mono font-semibold whitespace-nowrap">
                    {formatDocumentMoney(`-${cn.amount}`, cn.currencyCode, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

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
