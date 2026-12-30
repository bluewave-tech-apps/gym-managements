import {
  amountToWords,
  formatDocumentDate,
  formatDocumentMoney,
  formatDocumentNumber,
  localizeCreditNoteType,
  localizeDocumentStatus,
  localizePaymentMethod,
  type PrintableInvoiceData,
  type PrintableReceiptData,
} from "@/features/finance/document-format";
import type { DocumentLocale, DocumentShareScope } from "@/features/finance/schemas";

export interface BuiltDocumentEmail {
  subject: string;
  html: string;
  text: string;
  fromName: string;
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function ltrSpan(text: string): string {
  return `<span dir="ltr" style="display:inline-block;unicode-bidi:isolate;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">${escapeHtml(text)}</span>`;
}

/**
 * Builds an XSS-safe, table-based bilingual (EN LTR / AR RTL) HTML + plain-text email
 * for an Invoice, a Payment Receipt, or Both.
 */
export function buildDocumentEmailContent(params: {
  scope: DocumentShareScope;
  locale: DocumentLocale;
  invoice?: PrintableInvoiceData | null;
  receipt?: PrintableReceiptData | null;
  customNote?: string | null;
}): BuiltDocumentEmail {
  const { scope, locale, invoice, receipt, customNote } = params;
  const isAr = locale === "ar";
  const dir = isAr ? "rtl" : "ltr";
  const alignStart = isAr ? "right" : "left";
  const alignEnd = isAr ? "left" : "right";

  const seller = invoice?.seller ?? receipt?.seller;
  const buyer = invoice?.buyer ?? receipt?.buyer;
  const subscription = invoice?.subscription ?? receipt?.subscription;
  const gymName = seller?.legalName || seller?.organizationName || (isAr ? "النادي الرياضي" : "Gym");

  const subject =
    scope === "both"
      ? isAr
        ? `الفاتورة ${invoice?.invoiceNumber ?? ""} وإيصال الدفع ${receipt?.receiptNumber ?? ""} — ${gymName}`
        : `Invoice ${invoice?.invoiceNumber ?? ""} & Receipt ${receipt?.receiptNumber ?? ""} — ${gymName}`
      : scope === "invoice"
        ? isAr
          ? `فاتورة رسمية ${invoice?.invoiceNumber ?? ""} — ${gymName}`
          : `Official Invoice ${invoice?.invoiceNumber ?? ""} — ${gymName}`
        : isAr
          ? `إيصال استلام دفعة ${receipt?.receiptNumber ?? ""} — ${gymName}`
          : `Payment Receipt ${receipt?.receiptNumber ?? ""} — ${gymName}`;

  const sectionsHtml: string[] = [];
  const textLines: string[] = [];

  textLines.push(gymName);
  if (seller?.branchName) {
    textLines.push(`${seller.branchName} (${seller.branchCode})`);
  }
  if (seller?.branchAddress) textLines.push(seller.branchAddress);
  if (seller?.branchPhone || seller?.orgPhone) {
    textLines.push(seller.branchPhone ?? seller.orgPhone ?? "");
  }
  if (seller?.taxRegistrationNumber) {
    textLines.push(`${isAr ? "الرقم الضريبي" : "TRN"}: ${seller.taxRegistrationNumber}`);
  }
  textLines.push("----------------------------------------");

  if (customNote?.trim()) {
    sectionsHtml.push(`
      <div style="margin:0 0 18px;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-${alignStart}:3px solid #111827;font-size:13px;line-height:1.6;color:#111827;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#475569;margin-bottom:4px;">
          ${isAr ? "ملاحظة من الإدارة" : "Message"}
        </div>
        <div>${escapeHtml(customNote.trim()).replace(/\n/g, "<br/>")}</div>
      </div>
    `);
    textLines.push(`${isAr ? "ملاحظة" : "Note"}: ${customNote.trim()}`);
    textLines.push("");
  }

  // Buyer + Subscription block
  sectionsHtml.push(`
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin:0 0 18px;background:#f8fafc;border:1px solid #e2e8f0;">
      <tr>
        <td style="padding:12px 14px;vertical-align:top;width:50%;text-align:${alignStart};">
          <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;margin-bottom:4px;">
            ${scope === "receipt" ? (isAr ? "استلمنا من" : "Received From") : isAr ? "مفوترة إلى" : "Billed To"}
          </div>
          <div style="font-size:14px;font-weight:700;color:#0f172a;">${escapeHtml(buyer?.fullName ?? "—")}</div>
          <div style="font-size:12px;color:#475569;">${isAr ? "رقم العضو" : "Member #"}: ${ltrSpan(buyer?.memberNumber ?? "—")}</div>
          ${buyer?.primaryPhone ? `<div style="font-size:12px;color:#475569;">${ltrSpan(buyer.primaryPhone)}</div>` : ""}
          ${buyer?.email ? `<div style="font-size:12px;color:#475569;">${ltrSpan(buyer.email)}</div>` : ""}
        </td>
        <td style="padding:12px 14px;vertical-align:top;width:50%;text-align:${alignStart};border-${alignStart}:1px solid #e2e8f0;">
          ${
            subscription
              ? `
            <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;margin-bottom:4px;">
              ${isAr ? "بيانات الاشتراك" : "Subscription"}
            </div>
            <div style="font-size:13px;font-weight:700;color:#0f172a;">${escapeHtml(subscription.planName ?? "—")}</div>
            <div style="font-size:12px;color:#475569;">${ltrSpan(subscription.subscriptionNumber)}</div>
            <div style="font-size:12px;color:#475569;">
              ${isAr ? "الفترة" : "Period"}: ${escapeHtml(formatDocumentDate(subscription.startDate, locale))} &rarr; ${escapeHtml(formatDocumentDate(subscription.endDate, locale))}
            </div>
          `
              : ""
          }
        </td>
      </tr>
    </table>
  `);

  textLines.push(`${isAr ? "العضو" : "Member"}: ${buyer?.fullName ?? "—"} (${buyer?.memberNumber ?? "—"})`);
  if (subscription) {
    textLines.push(
      `${isAr ? "الاشتراك" : "Subscription"}: ${subscription.planName ?? "—"} (${subscription.subscriptionNumber})`,
    );
    textLines.push(
      `${isAr ? "الفترة" : "Period"}: ${formatDocumentDate(subscription.startDate, locale)} -> ${formatDocumentDate(subscription.endDate, locale)}`,
    );
  }
  textLines.push("");

  // Invoice section
  if ((scope === "invoice" || scope === "both") && invoice) {
    const taxMode = invoice.taxInclusive
      ? isAr
        ? "مشمولة"
        : "Incl."
      : isAr
        ? "مضافة"
        : "Excl.";

    const itemsRows = invoice.items
      .map(
        (item) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:12px;text-align:center;color:#475569;">${escapeHtml(item.lineNumber)}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:12px;text-align:${alignStart};color:#0f172a;">
          <div style="font-weight:600;">${escapeHtml(item.description)}</div>
          ${
            item.metadata?.startDate && item.metadata?.endDate
              ? `<div style="font-size:11px;color:#64748b;">${escapeHtml(formatDocumentDate(item.metadata.startDate, locale))} &rarr; ${escapeHtml(formatDocumentDate(item.metadata.endDate, locale))}</div>`
              : ""
          }
        </td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:12px;text-align:center;white-space:nowrap;">${escapeHtml(formatDocumentNumber(item.quantity))}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:12px;text-align:${alignEnd};white-space:nowrap;">${escapeHtml(formatDocumentMoney(item.unitPrice, invoice.currencyCode, locale))}</td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:12px;text-align:${alignEnd};white-space:nowrap;">${escapeHtml(formatDocumentMoney(item.taxAmount, invoice.currencyCode, locale))}<br/><span style="font-size:10px;color:#64748b;">${escapeHtml(formatDocumentNumber(item.taxRatePercent))}%</span></td>
        <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:12px;text-align:${alignEnd};font-weight:700;white-space:nowrap;">${escapeHtml(formatDocumentMoney(item.lineTotal, invoice.currencyCode, locale))}</td>
      </tr>
    `,
      )
      .join("");

    const creditNotesHtml =
      invoice.creditNotes.length > 0
        ? `
      <div style="margin-top:14px;">
        <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;margin-bottom:6px;">
          ${isAr ? "الإشعارات الدائنة" : "Credit Notes"}
        </div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #e2e8f0;">
          ${invoice.creditNotes
            .map(
              (cn) => `
            <tr>
              <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:11px;">${ltrSpan(cn.creditNoteNumber)} — ${escapeHtml(localizeCreditNoteType(cn.noteType, locale))}: ${escapeHtml(cn.reason)}</td>
              <td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-size:11px;text-align:${alignEnd};font-weight:700;white-space:nowrap;">${escapeHtml(formatDocumentMoney(`-${cn.amount}`, cn.currencyCode, locale))}</td>
            </tr>`,
            )
            .join("")}
        </table>
      </div>
    `
        : "";

    sectionsHtml.push(`
      <div style="margin:0 0 22px;padding:16px;border:1px solid #111827;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-bottom:12px;border-bottom:2px solid #111827;padding-bottom:8px;">
          <tr>
            <td style="padding-bottom:10px;text-align:${alignStart};">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#475569;text-transform:uppercase;">
                ${isAr ? "فاتورة رسمية" : "OFFICIAL INVOICE"}
              </div>
              <div style="font-size:18px;font-weight:700;color:#0f172a;">${ltrSpan(invoice.invoiceNumber)}</div>
              <div style="font-size:11px;color:#64748b;">${isAr ? "تاريخ الإصدار" : "Issued"}: ${escapeHtml(formatDocumentDate(invoice.issueDate, locale, true))}</div>
            </td>
            <td style="padding-bottom:10px;text-align:${alignEnd};vertical-align:top;">
              <span style="display:inline-block;padding:4px 10px;border:1px solid #111827;font-size:11px;font-weight:700;color:#111827;">
                ${escapeHtml(localizeDocumentStatus(invoice.status, locale))}
              </span>
            </td>
          </tr>
        </table>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="padding:8px;border-bottom:1px solid #111827;font-size:11px;text-align:center;">#</th>
              <th style="padding:8px;border-bottom:1px solid #111827;font-size:11px;text-align:${alignStart};">${isAr ? "الوصف" : "Description"}</th>
              <th style="padding:8px;border-bottom:1px solid #111827;font-size:11px;text-align:center;">${isAr ? "الكمية" : "Qty"}</th>
              <th style="padding:8px;border-bottom:1px solid #111827;font-size:11px;text-align:${alignEnd};">${isAr ? "سعر الوحدة" : "Unit Price"}</th>
              <th style="padding:8px;border-bottom:1px solid #111827;font-size:11px;text-align:${alignEnd};">${isAr ? `الضريبة (${taxMode})` : `Tax (${taxMode})`}</th>
              <th style="padding:8px;border-bottom:1px solid #111827;font-size:11px;text-align:${alignEnd};">${isAr ? "الإجمالي" : "Total"}</th>
            </tr>
          </thead>
          <tbody>
            ${itemsRows}
          </tbody>
        </table>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-top:14px;">
          <tr>
            <td style="width:50%;"></td>
            <td style="width:50%;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:12px;">
                <tr>
                  <td style="padding:4px 0;color:#475569;text-align:${alignStart};">${isAr ? "المجموع الفرعي" : "Subtotal"}</td>
                  <td style="padding:4px 0;text-align:${alignEnd};white-space:nowrap;">${escapeHtml(formatDocumentMoney(invoice.subtotalAmount, invoice.currencyCode, locale))}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#475569;text-align:${alignStart};">${isAr ? "الخصم" : "Discount"}</td>
                  <td style="padding:4px 0;text-align:${alignEnd};white-space:nowrap;">${escapeHtml(formatDocumentMoney(Number(invoice.discountAmount) > 0 ? `-${invoice.discountAmount}` : "0.00", invoice.currencyCode, locale))}</td>
                </tr>
                <tr>
                  <td style="padding:4px 0;color:#475569;text-align:${alignStart};">${isAr ? `الضريبة (${taxMode})` : `Tax (${taxMode})`}</td>
                  <td style="padding:4px 0;text-align:${alignEnd};white-space:nowrap;">${escapeHtml(formatDocumentMoney(invoice.taxAmount, invoice.currencyCode, locale))}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0 4px;border-top:2px solid #111827;font-size:14px;font-weight:700;text-align:${alignStart};">${isAr ? "الإجمالي" : "Total"}</td>
                  <td style="padding:8px 0 4px;border-top:2px solid #111827;font-size:14px;font-weight:700;text-align:${alignEnd};white-space:nowrap;">${escapeHtml(formatDocumentMoney(invoice.totalAmount, invoice.currencyCode, locale))}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <div style="margin-top:10px;padding:8px 10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:11px;color:#334155;">
          <strong>${isAr ? "المبلغ كتابةً:" : "Amount in words:"}</strong> ${escapeHtml(amountToWords(invoice.totalAmount, invoice.currencyCode, locale))}
        </div>

        <div style="margin-top:10px;font-size:11px;color:#475569;">
          <strong>${isAr ? "مرجع الدفع:" : "Payment Ref:"}</strong> ${ltrSpan(invoice.payment.paymentNumber)} &nbsp;·&nbsp;
          <strong>${isAr ? "الطريقة:" : "Method:"}</strong> ${escapeHtml(localizePaymentMethod(invoice.payment.methodCode, invoice.payment.methodName, locale))} &nbsp;·&nbsp;
          <strong>${isAr ? "أصدرت بواسطة:" : "Issued By:"}</strong> ${escapeHtml(invoice.issuedByName)}
        </div>
        ${creditNotesHtml}
      </div>
    `);

    textLines.push(`${isAr ? "فاتورة رسمية" : "OFFICIAL INVOICE"}: ${invoice.invoiceNumber}`);
    textLines.push(`${isAr ? "تاريخ الإصدار" : "Issued"}: ${formatDocumentDate(invoice.issueDate, locale, true)}`);
    textLines.push(`${isAr ? "الحالة" : "Status"}: ${localizeDocumentStatus(invoice.status, locale)}`);
    for (const item of invoice.items) {
      textLines.push(
        `  #${item.lineNumber} ${item.description} (${formatDocumentNumber(item.quantity)} x ${formatDocumentMoney(item.unitPrice, invoice.currencyCode, locale)}) = ${formatDocumentMoney(item.lineTotal, invoice.currencyCode, locale)}`,
      );
    }
    textLines.push(`${isAr ? "الإجمالي" : "Total"}: ${formatDocumentMoney(invoice.totalAmount, invoice.currencyCode, locale)}`);
    textLines.push(`${isAr ? "المبلغ كتابةً" : "Amount in words"}: ${amountToWords(invoice.totalAmount, invoice.currencyCode, locale)}`);
    textLines.push(
      `${isAr ? "مرجع الدفع" : "Payment Ref"}: ${invoice.payment.paymentNumber} | ${isAr ? "الطريقة" : "Method"}: ${localizePaymentMethod(invoice.payment.methodCode, invoice.payment.methodName, locale)}`,
    );
    textLines.push("");
  }

  // Receipt section
  if ((scope === "receipt" || scope === "both") && receipt) {
    sectionsHtml.push(`
      <div style="margin:0 0 18px;padding:16px;border:1px solid #111827;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-bottom:12px;border-bottom:2px solid #111827;">
          <tr>
            <td style="padding-bottom:10px;text-align:${alignStart};">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#475569;text-transform:uppercase;">
                ${isAr ? "إيصال استلام نقدي" : "PAYMENT RECEIPT"}
              </div>
              <div style="font-size:18px;font-weight:700;color:#0f172a;">${ltrSpan(receipt.receiptNumber)}</div>
              <div style="font-size:11px;color:#64748b;">${isAr ? "تاريخ الإصدار" : "Issued"}: ${escapeHtml(formatDocumentDate(receipt.issuedAt, locale, true))}</div>
            </td>
            <td style="padding-bottom:10px;text-align:${alignEnd};vertical-align:top;">
              <span style="display:inline-block;padding:4px 10px;border:1px solid #111827;font-size:11px;font-weight:700;color:#111827;">
                ${escapeHtml(localizeDocumentStatus(receipt.status, locale))}
              </span>
            </td>
          </tr>
        </table>

        <div style="margin:0 0 14px;padding:14px;border:2px solid #111827;text-align:center;">
          <div style="font-size:11px;color:#475569;text-transform:uppercase;margin-bottom:4px;">
            ${isAr ? "المبلغ المستلم" : "Amount Received"}
          </div>
          <div style="font-size:26px;font-weight:700;color:#0f172a;">
            ${escapeHtml(formatDocumentMoney(receipt.amount, receipt.currencyCode, locale))}
          </div>
          <div style="font-size:11px;color:#475569;margin-top:4px;">
            ${escapeHtml(amountToWords(receipt.amount, receipt.currencyCode, locale))}
          </div>
        </div>

        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:12px;">
          <tr>
            <td style="padding:5px 0;color:#64748b;width:45%;text-align:${alignStart};">${isAr ? "رقم الدفعة" : "Payment #"}</td>
            <td style="padding:5px 0;font-weight:600;text-align:${alignEnd};">${ltrSpan(receipt.payment.paymentNumber)}</td>
          </tr>
          <tr>
            <td style="padding:5px 0;color:#64748b;border-top:1px solid #e2e8f0;text-align:${alignStart};">${isAr ? "الفاتورة المرتبطة" : "Related Invoice"}</td>
            <td style="padding:5px 0;font-weight:600;border-top:1px solid #e2e8f0;text-align:${alignEnd};">${ltrSpan(receipt.invoice.invoiceNumber)}</td>
          </tr>
          <tr>
            <td style="padding:5px 0;color:#64748b;border-top:1px solid #e2e8f0;text-align:${alignStart};">${isAr ? "طريقة الدفع" : "Payment Method"}</td>
            <td style="padding:5px 0;font-weight:600;border-top:1px solid #e2e8f0;text-align:${alignEnd};">${escapeHtml(localizePaymentMethod(receipt.paymentMethodCode, receipt.paymentMethodName, locale))}</td>
          </tr>
          ${
            receipt.transactionReference
              ? `<tr>
                  <td style="padding:5px 0;color:#64748b;border-top:1px solid #e2e8f0;text-align:${alignStart};">${isAr ? "مرجع المعاملة" : "Transaction Ref"}</td>
                  <td style="padding:5px 0;border-top:1px solid #e2e8f0;text-align:${alignEnd};">${ltrSpan(receipt.transactionReference)}</td>
                </tr>`
              : ""
          }
          <tr>
            <td style="padding:5px 0;color:#64748b;border-top:1px solid #e2e8f0;text-align:${alignStart};">${isAr ? "تاريخ الدفع" : "Payment Date"}</td>
            <td style="padding:5px 0;border-top:1px solid #e2e8f0;text-align:${alignEnd};">${escapeHtml(formatDocumentDate(receipt.paymentDate, locale, true))}</td>
          </tr>
          <tr>
            <td style="padding:5px 0;color:#64748b;border-top:1px solid #e2e8f0;text-align:${alignStart};">${isAr ? "استلمها" : "Received By"}</td>
            <td style="padding:5px 0;border-top:1px solid #e2e8f0;text-align:${alignEnd};">${escapeHtml(receipt.receivedByName)}</td>
          </tr>
          ${
            receipt.confirmedByName
              ? `<tr>
                  <td style="padding:5px 0;color:#64748b;border-top:1px solid #e2e8f0;text-align:${alignStart};">${isAr ? "أكدها" : "Confirmed By"}</td>
                  <td style="padding:5px 0;border-top:1px solid #e2e8f0;text-align:${alignEnd};">${escapeHtml(receipt.confirmedByName)}</td>
                </tr>`
              : ""
          }
        </table>
      </div>
    `);

    textLines.push(`${isAr ? "إيصال استلام دفعة" : "PAYMENT RECEIPT"}: ${receipt.receiptNumber}`);
    textLines.push(`${isAr ? "المبلغ المستلم" : "Amount Received"}: ${formatDocumentMoney(receipt.amount, receipt.currencyCode, locale)}`);
    textLines.push(`${isAr ? "المبلغ كتابةً" : "Amount in words"}: ${amountToWords(receipt.amount, receipt.currencyCode, locale)}`);
    textLines.push(`${isAr ? "رقم الدفعة" : "Payment #"}: ${receipt.payment.paymentNumber}`);
    textLines.push(`${isAr ? "الفاتورة المرتبطة" : "Related Invoice"}: ${receipt.invoice.invoiceNumber}`);
    textLines.push(`${isAr ? "طريقة الدفع" : "Method"}: ${localizePaymentMethod(receipt.paymentMethodCode, receipt.paymentMethodName, locale)}`);
    textLines.push(`${isAr ? "تاريخ الدفع" : "Payment Date"}: ${formatDocumentDate(receipt.paymentDate, locale, true)}`);
    textLines.push("");
  }

  const footerText = isAr
    ? "سجل مالي رسمي غير قابل للتعديل صادر عن النظام. يرجى الاحتفاظ بهذه الرسالة للرجوع إليها."
    : "System-generated immutable financial record. Please preserve this email for your records.";
  textLines.push(footerText);

  const sellerMetaParts = [
    seller?.branchName ? `${escapeHtml(seller.branchName)} (${escapeHtml(seller.branchCode)})` : "",
    seller?.branchAddress ? escapeHtml(seller.branchAddress) : "",
    seller?.branchPhone || seller?.orgPhone
      ? ltrSpan(seller.branchPhone ?? seller.orgPhone ?? "")
      : "",
    seller?.branchEmail || seller?.orgEmail
      ? ltrSpan(seller.branchEmail ?? seller.orgEmail ?? "")
      : "",
    seller?.taxRegistrationNumber
      ? `${isAr ? "الرقم الضريبي" : "TRN"}: ${ltrSpan(seller.taxRegistrationNumber)}`
      : "",
  ].filter(Boolean);

  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#f1f5f9;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;color:#0f172a;direction:${dir};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">
    <tr>
      <td align="center">
        <table role="presentation" width="640" cellspacing="0" cellpadding="0" style="max-width:640px;width:100%;background:#ffffff;border:1px solid #cbd5e1;border-collapse:collapse;direction:${dir};">
          <tr>
            <td style="padding:20px 24px;border-bottom:3px solid #111827;text-align:${alignStart};">
              <div style="font-size:20px;font-weight:700;color:#0f172a;margin:0 0 4px;">${escapeHtml(gymName)}</div>
              <div style="font-size:12px;line-height:1.6;color:#475569;">${sellerMetaParts.join(" &nbsp;·&nbsp; ")}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 24px;text-align:${alignStart};">
              ${sectionsHtml.join("")}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;">
              ${escapeHtml(footerText)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    subject,
    html,
    text: textLines.join("\n"),
    fromName: gymName,
  };
}
