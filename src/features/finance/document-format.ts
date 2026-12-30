import type {
  DocumentLocale,
  DocumentPaperSize,
  DocumentShareScope,
} from "@/features/finance/schemas";

export interface PrintableSellerInfo {
  organizationName: string;
  legalName: string | null;
  logoUrl: string | null;
  orgPhone: string | null;
  orgEmail: string | null;
  branchName: string;
  branchCode: string;
  branchAddress: string | null;
  branchPhone: string | null;
  branchEmail: string | null;
  taxRegistrationNumber: string | null;
  taxOfficeCode: string | null;
}

export interface PrintableBuyerInfo {
  fullName: string;
  memberNumber: string;
  primaryPhone: string | null;
  email: string | null;
}

export interface PrintableMemberContacts {
  email: string | null;
  primaryPhone: string | null;
  whatsappPhone: string | null;
}

export interface PrintableSubscriptionInfo {
  subscriptionNumber: string;
  planName: string | null;
  planCode: string | null;
  startDate: string;
  endDate: string;
  durationLabel: string | null;
}

export interface PrintableInvoiceItem {
  id: string;
  lineNumber: number;
  itemType: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxRatePercent: string;
  taxAmount: string;
  lineTotal: string;
  metadata?: {
    subscriptionNumber?: string | null;
    planCode?: string | null;
    planVersionNumber?: number | string | null;
    startDate?: string | null;
    endDate?: string | null;
    taxInclusive?: boolean | null;
  } | null;
}

export interface PrintableCreditNote {
  id: string;
  creditNoteNumber: string;
  noteType: string;
  amount: string;
  taxAmount: string;
  currencyCode: string;
  reason: string;
  issuedAt: string;
}

export interface PrintableInvoiceData {
  id: string;
  invoiceNumber: string;
  status: string;
  issueDate: string;
  currencyCode: string;
  subtotalAmount: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  taxInclusive: boolean;
  notes?: string | null;
  seller: PrintableSellerInfo;
  buyer: PrintableBuyerInfo;
  subscription: PrintableSubscriptionInfo | null;
  payment: {
    id: string;
    paymentNumber: string;
    status: string;
    methodCode: string | null;
    methodName: string | null;
    transactionReference: string | null;
    paymentDate: string | null;
  };
  receipt: {
    id: string;
    receiptNumber: string;
    amount?: string;
    issuedAt?: string;
  } | null;
  issuedByName: string;
  voidedByName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  items: PrintableInvoiceItem[];
  creditNotes: PrintableCreditNote[];
  einvoiceQrData: string | null;
}

export interface PrintableReceiptData {
  id: string;
  receiptNumber: string;
  status: string;
  amount: string;
  currencyCode: string;
  paymentMethodCode: string;
  paymentMethodName: string;
  transactionReference: string | null;
  paymentDate: string;
  issuedAt: string;
  receivedByName: string;
  confirmedByName: string | null;
  seller: PrintableSellerInfo;
  buyer: PrintableBuyerInfo;
  subscription: PrintableSubscriptionInfo | null;
  payment: {
    id: string;
    paymentNumber: string;
    status: string;
  };
  invoice: {
    id: string;
    invoiceNumber: string;
    status?: string;
    issueDate?: string;
    totalAmount?: string;
    currencyCode?: string;
  };
  einvoiceQrData: string | null;
}

const CURRENCY_LABELS: Record<
  string,
  {
    en: string;
    ar: string;
    majorEn: [string, string];
    minorEn: [string, string];
    majorAr: string;
    majorArPlural: string;
    minorAr: string;
    minorArPlural: string;
  }
> = {
  EGP: {
    en: "EGP",
    ar: "ج.م",
    majorEn: ["Egyptian pound", "Egyptian pounds"],
    minorEn: ["piaster", "piasters"],
    majorAr: "جنيه مصري",
    majorArPlural: "جنيهًا مصريًا",
    minorAr: "قرش",
    minorArPlural: "قرشًا",
  },
  SAR: {
    en: "SAR",
    ar: "ر.س",
    majorEn: ["Saudi riyal", "Saudi riyals"],
    minorEn: ["halala", "halalas"],
    majorAr: "ريال سعودي",
    majorArPlural: "ريالًا سعوديًا",
    minorAr: "هللة",
    minorArPlural: "هللة",
  },
  AED: {
    en: "AED",
    ar: "د.إ",
    majorEn: ["UAE dirham", "UAE dirhams"],
    minorEn: ["fils", "fils"],
    majorAr: "درهم إماراتي",
    majorArPlural: "درهمًا إماراتيًا",
    minorAr: "فلس",
    minorArPlural: "فلسًا",
  },
  USD: {
    en: "USD",
    ar: "دولار",
    majorEn: ["US dollar", "US dollars"],
    minorEn: ["cent", "cents"],
    majorAr: "دولار أمريكي",
    majorArPlural: "دولارًا أمريكيًا",
    minorAr: "سنت",
    minorArPlural: "سنتًا",
  },
  EUR: {
    en: "EUR",
    ar: "يورو",
    majorEn: ["euro", "euros"],
    minorEn: ["cent", "cents"],
    majorAr: "يورو",
    majorArPlural: "يورو",
    minorAr: "سنت",
    minorArPlural: "سنتًا",
  },
};

/**
 * Clean document-grade monetary formatting using Western digits (0-9),
 * eliminating the trailing dot and RTL bidi artifacts emitted by `Intl` for `ar-EG`.
 * Examples:
 * - EN: `350.00 EGP`, `-50.00 EGP`
 * - AR: `350.00 ج.م`, `-50.00 ج.م`
 */
export function formatDocumentMoney(
  amount: string | number | null | undefined,
  currencyCode: string,
  locale: DocumentLocale,
  options?: { negateZeroSafe?: boolean; showPositiveSign?: boolean },
): string {
  const num = Number(amount);
  const code = (currencyCode || "EGP").trim().toUpperCase();
  const label = CURRENCY_LABELS[code]?.[locale] ?? code;

  if (!Number.isFinite(num)) {
    return `${String(amount ?? "0.00")} ${label}`;
  }

  const normalized = Math.abs(num) < 0.005 ? 0 : num;
  const absFormatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(normalized));

  const sign =
    normalized < 0 ? "-" : options?.showPositiveSign && normalized > 0 ? "+" : "";

  return `${sign}${absFormatted} ${label}`;
}

/** Format a number with crisp Western digits (0-9) for documents. */
export function formatDocumentNumber(
  value: string | number | null | undefined,
  fractionDigits?: number,
): string {
  if (value === null || value === undefined || value === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  if (fractionDigits !== undefined) {
    return new Intl.NumberFormat("en-US", {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(num);
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  }).format(num);
}

/** Format date or date-time in document language using Western digits (`0-9`). */
export function formatDocumentDate(
  value: string | Date | null | undefined,
  locale: DocumentLocale,
  includeTime = false,
): string {
  if (!value) return "—";
  const d =
    typeof value === "string"
      ? new Date(value.length === 10 ? `${value}T00:00:00Z` : value)
      : value;
  if (Number.isNaN(d.getTime())) return String(value);
  const intlLocale = locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
  if (includeTime) {
    return new Intl.DateTimeFormat(intlLocale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  }
  return new Intl.DateTimeFormat(intlLocale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
}

const PAYMENT_METHOD_LABELS: Record<string, { en: string; ar: string }> = {
  cash: { en: "Cash", ar: "نقدي" },
  card: { en: "Card", ar: "بطاقة" },
  credit_card: { en: "Credit Card", ar: "بطاقة ائتمان" },
  debit_card: { en: "Debit Card", ar: "بطاقة خصم" },
  pos: { en: "Card (POS)", ar: "بطاقة (نقطة بيع)" },
  bank_transfer: { en: "Bank Transfer", ar: "تحويل بنكي" },
  bank: { en: "Bank Transfer", ar: "تحويل بنكي" },
  transfer: { en: "Bank Transfer", ar: "تحويل بنكي" },
  instapay: { en: "InstaPay", ar: "إنستاباي" },
  wallet: { en: "Mobile Wallet", ar: "محفظة إلكترونية" },
  mobile_wallet: { en: "Mobile Wallet", ar: "محفظة إلكترونية" },
  vodafone_cash: { en: "Vodafone Cash", ar: "فودافون كاش" },
  cheque: { en: "Cheque", ar: "شيك" },
  check: { en: "Cheque", ar: "شيك" },
  online: { en: "Online Payment", ar: "دفع إلكتروني" },
  other: { en: "Other", ar: "أخرى" },
};

/** Localize payment method code or name cleanly for AR/EN documents. */
export function localizePaymentMethod(
  code: string | null | undefined,
  fallbackName: string | null | undefined,
  locale: DocumentLocale,
): string {
  const candidates = [code, fallbackName]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase().replace(/[\s-]+/g, "_"));

  for (const key of candidates) {
    const match = PAYMENT_METHOD_LABELS[key];
    if (match) return match[locale];
  }

  return fallbackName?.trim() || code?.trim() || "—";
}

const DOC_STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  issued: { en: "ISSUED", ar: "صادرة" },
  paid: { en: "PAID", ar: "مدفوعة" },
  completed: { en: "COMPLETED", ar: "مكتمل" },
  partially_refunded: { en: "PARTIALLY REFUNDED", ar: "مستردة جزئيًا" },
  refunded: { en: "REFUNDED", ar: "مستردة" },
  voided: { en: "VOIDED", ar: "ملغاة" },
  pending: { en: "PENDING", ar: "قيد الانتظار" },
  cancelled: { en: "CANCELLED", ar: "ملغى" },
  awaiting_verification: { en: "AWAITING VERIFICATION", ar: "بانتظار التحقق" },
  failed: { en: "FAILED", ar: "فاشل" },
};

export function localizeDocumentStatus(
  status: string | null | undefined,
  locale: DocumentLocale,
): string {
  if (!status) return "—";
  const key = status.trim().toLowerCase();
  const match = DOC_STATUS_LABELS[key];
  if (match) return match[locale];
  return status.replace(/[_-]+/g, " ").toUpperCase();
}

const NOTE_TYPE_LABELS: Record<string, { en: string; ar: string }> = {
  full_void: { en: "Full Void", ar: "إلغاء كامل" },
  full_refund: { en: "Full Refund", ar: "استرداد كامل" },
  partial_refund: { en: "Partial Refund", ar: "استرداد جزئي" },
  adjustment: { en: "Adjustment", ar: "تسوية" },
};

export function localizeCreditNoteType(
  noteType: string,
  locale: DocumentLocale,
): string {
  const key = noteType.trim().toLowerCase();
  return NOTE_TYPE_LABELS[key]?.[locale] ?? noteType.replace(/[_-]+/g, " ");
}

// --- Amount in words (English & Arabic) ---

const EN_ONES = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const EN_TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
];

function intToWordsEn(n: number): string {
  if (n === 0) return "zero";
  const chunk = (num: number): string => {
    const parts: string[] = [];
    if (num >= 100) {
      parts.push(`${EN_ONES[Math.floor(num / 100)] ?? ""} hundred`);
      num %= 100;
    }
    if (num >= 20) {
      const ten = Math.floor(num / 10);
      const one = num % 10;
      const tenWord = EN_TENS[ten] ?? "";
      const oneWord = EN_ONES[one] ?? "";
      parts.push(one > 0 ? `${tenWord}-${oneWord}` : tenWord);
    } else if (num > 0) {
      parts.push(EN_ONES[num] ?? "");
    }
    return parts.join(" ");
  };

  const scales: Array<[number, string]> = [
    [1_000_000_000, "billion"],
    [1_000_000, "million"],
    [1_000, "thousand"],
    [1, ""],
  ];

  const words: string[] = [];
  let rem = n;
  for (const [value, label] of scales) {
    if (rem >= value) {
      const count = Math.floor(rem / value);
      rem %= value;
      words.push(label ? `${chunk(count)} ${label}` : chunk(count));
    }
  }
  return words.join(" ");
}

const AR_ONES = [
  "",
  "واحد",
  "اثنان",
  "ثلاثة",
  "أربعة",
  "خمسة",
  "ستة",
  "سبعة",
  "ثمانية",
  "تسعة",
  "عشرة",
  "أحد عشر",
  "اثنا عشر",
  "ثلاثة عشر",
  "أربعة عشر",
  "خمسة عشر",
  "ستة عشر",
  "سبعة عشر",
  "ثمانية عشر",
  "تسعة عشر",
];
const AR_TENS = [
  "",
  "",
  "عشرون",
  "ثلاثون",
  "أربعون",
  "خمسون",
  "ستون",
  "سبعون",
  "ثمانون",
  "تسعون",
];
const AR_HUNDREDS = [
  "",
  "مائة",
  "مائتان",
  "ثلاثمائة",
  "أربعمائة",
  "خمسمائة",
  "ستمائة",
  "سبعمائة",
  "ثمانمائة",
  "تسعمائة",
];

function chunkToWordsAr(num: number): string {
  const parts: string[] = [];
  if (num >= 100) {
    parts.push(AR_HUNDREDS[Math.floor(num / 100)] ?? "");
    num %= 100;
  }
  if (num >= 20) {
    const one = num % 10;
    const ten = Math.floor(num / 10);
    const oneWord = AR_ONES[one] ?? "";
    const tenWord = AR_TENS[ten] ?? "";
    if (one > 0) parts.push(`${oneWord} و${tenWord}`);
    else parts.push(tenWord);
  } else if (num > 0) {
    parts.push(AR_ONES[num] ?? "");
  }
  return parts.filter(Boolean).join(" و");
}

function intToWordsAr(n: number): string {
  if (n === 0) return "صفر";
  const parts: string[] = [];
  let rem = n;

  const billions = Math.floor(rem / 1_000_000_000);
  if (billions > 0) {
    rem %= 1_000_000_000;
    parts.push(
      billions === 1
        ? "مليار"
        : billions === 2
          ? "ملياران"
          : billions <= 10
            ? `${chunkToWordsAr(billions)} مليارات`
            : `${chunkToWordsAr(billions)} مليارًا`,
    );
  }

  const millions = Math.floor(rem / 1_000_000);
  if (millions > 0) {
    rem %= 1_000_000;
    parts.push(
      millions === 1
        ? "مليون"
        : millions === 2
          ? "مليونان"
          : millions <= 10
            ? `${chunkToWordsAr(millions)} ملايين`
            : `${chunkToWordsAr(millions)} مليونًا`,
    );
  }

  const thousands = Math.floor(rem / 1_000);
  if (thousands > 0) {
    rem %= 1_000;
    parts.push(
      thousands === 1
        ? "ألف"
        : thousands === 2
          ? "ألفان"
          : thousands <= 10
            ? `${chunkToWordsAr(thousands)} آلاف`
            : `${chunkToWordsAr(thousands)} ألفًا`,
    );
  }

  if (rem > 0) {
    parts.push(chunkToWordsAr(rem));
  }

  return parts.join(" و");
}

/**
 * Convert a monetary amount into readable EN or AR words for formal A4/A5 invoices & receipts.
 */
export function amountToWords(
  amount: string | number,
  currencyCode: string,
  locale: DocumentLocale,
): string {
  const num = Number(amount);
  if (!Number.isFinite(num)) return "";
  const abs = Math.abs(num);
  const roundedCents = Math.round(abs * 100);
  const integerPart = Math.floor(roundedCents / 100);
  const fractionPart = roundedCents % 100;

  if (integerPart > 999_999_999_999) {
    return formatDocumentMoney(amount, currencyCode, locale);
  }

  const code = (currencyCode || "EGP").trim().toUpperCase();
  const meta = CURRENCY_LABELS[code];

  if (locale === "ar") {
    const majorWords = intToWordsAr(integerPart);
    const majorLabel = meta
      ? integerPart === 1 || integerPart === 2 || integerPart % 100 === 0
        ? meta.majorAr
        : meta.majorArPlural
      : code;
    const prefix = num < 0 ? "سالب " : "";
    if (fractionPart === 0) {
      return `${prefix}${majorWords} ${majorLabel} لا غير`;
    }
    const minorWords = intToWordsAr(fractionPart);
    const minorLabel = meta
      ? fractionPart <= 10
        ? meta.minorAr
        : meta.minorArPlural
      : "جزء";
    return `${prefix}${majorWords} ${majorLabel} و${minorWords} ${minorLabel} لا غير`;
  }

  const majorWords = intToWordsEn(integerPart);
  const majorLabel = meta ? (integerPart === 1 ? meta.majorEn[0] : meta.majorEn[1]) : code;
  const prefix = num < 0 ? "Minus " : "";
  const body =
    fractionPart === 0
      ? `${majorWords} ${majorLabel} only`
      : `${majorWords} ${majorLabel} and ${intToWordsEn(fractionPart)} ${
          meta ? (fractionPart === 1 ? meta.minorEn[0] : meta.minorEn[1]) : "cents"
        } only`;
  const combined = `${prefix}${body}`;
  return combined.charAt(0).toUpperCase() + combined.slice(1);
}

/**
 * Compact, zero-PII verification QR payload. Prefers external e-invoice QR data
 * when present; otherwise emits a concise document reference string.
 */
export function buildVerificationQrPayload(params: {
  einvoiceQrData?: string | null;
  documentNumber: string;
  issueDate: string;
  amount: string;
  currencyCode: string;
  status: string;
}): string {
  const existing = params.einvoiceQrData?.trim();
  if (existing) return existing;
  const dateOnly = params.issueDate.slice(0, 10);
  const amt = Number.isFinite(Number(params.amount))
    ? Number(params.amount).toFixed(2)
    : params.amount;
  return `DOC:${params.documentNumber}|DATE:${dateOnly}|AMT:${amt}|CUR:${params.currencyCode.toUpperCase()}|STATUS:${params.status.toUpperCase()}`;
}

/**
 * Normalize phone number to WhatsApp `wa.me` digits format.
 * Handles Egyptian local mobile format (`01XXXXXXXXX` -> `201XXXXXXXXX`).
 */
export function normalizeWhatsAppPhone(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  let digits = rawPhone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (/^01[0125]\d{8}$/.test(digits)) {
    digits = `20${digits.slice(1)}`;
  } else if (/^1[0125]\d{8}$/.test(digits)) {
    digits = `20${digits}`;
  }
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

/**
 * Build a readable, WhatsApp-formatted summary message in Arabic or English
 * for an Invoice, a Receipt, or Both.
 */
export function buildWhatsAppShareMessage(params: {
  scope: DocumentShareScope;
  locale: DocumentLocale;
  invoice?: PrintableInvoiceData | null;
  receipt?: PrintableReceiptData | null;
  customNote?: string | null;
}): string {
  const { scope, locale, invoice, receipt, customNote } = params;
  const isAr = locale === "ar";
  const seller = invoice?.seller ?? receipt?.seller;
  const buyer = invoice?.buyer ?? receipt?.buyer;
  const subscription = invoice?.subscription ?? receipt?.subscription;
  const orgTitle = seller?.legalName || seller?.organizationName || (isAr ? "النادي الرياضي" : "Gym");
  const lines: string[] = [];

  lines.push(`*${orgTitle}*`);
  if (seller?.branchName) {
    lines.push(seller.branchName + (seller.branchCode ? ` (${seller.branchCode})` : ""));
  }
  lines.push("──────────────");

  if (buyer?.fullName) {
    lines.push(
      isAr
        ? `مرحبًا *${buyer.fullName}* (${buyer.memberNumber})،`
        : `Hello *${buyer.fullName}* (${buyer.memberNumber}),`,
    );
  }

  if (scope === "both") {
    lines.push(isAr ? "تفاصيل الفاتورة وإيصال الدفع:" : "Here are your Invoice and Payment Receipt details:");
  } else if (scope === "invoice") {
    lines.push(isAr ? "تفاصيل الفاتورة الرسمية:" : "Here are your Official Invoice details:");
  } else {
    lines.push(isAr ? "تفاصيل إيصال استلام الدفعة:" : "Here are your Payment Receipt details:");
  }

  if (subscription) {
    lines.push("");
    lines.push(
      isAr
        ? `*الاشتراك:* ${subscription.planName ?? "—"} (${subscription.subscriptionNumber})`
        : `*Subscription:* ${subscription.planName ?? "—"} (${subscription.subscriptionNumber})`,
    );
    lines.push(
      isAr
        ? `*الفترة:* ${formatDocumentDate(subscription.startDate, locale)} → ${formatDocumentDate(subscription.endDate, locale)}`
        : `*Period:* ${formatDocumentDate(subscription.startDate, locale)} → ${formatDocumentDate(subscription.endDate, locale)}`,
    );
  }

  if ((scope === "invoice" || scope === "both") && invoice) {
    lines.push("");
    lines.push(isAr ? `📄 *فاتورة رسمية:* ${invoice.invoiceNumber}` : `📄 *Official Invoice:* ${invoice.invoiceNumber}`);
    lines.push(
      isAr
        ? `• التاريخ: ${formatDocumentDate(invoice.issueDate, locale, true)}`
        : `• Date: ${formatDocumentDate(invoice.issueDate, locale, true)}`,
    );
    lines.push(
      isAr
        ? `• الحالة: ${localizeDocumentStatus(invoice.status, locale)}`
        : `• Status: ${localizeDocumentStatus(invoice.status, locale)}`,
    );
    if (invoice.items.length > 0) {
      lines.push(isAr ? "• البنود:" : "• Items:");
      for (const item of invoice.items) {
        lines.push(
          `  - ${item.description} (${formatDocumentNumber(item.quantity)}x) = ${formatDocumentMoney(item.lineTotal, invoice.currencyCode, locale)}`,
        );
      }
    }
    if (Number(invoice.discountAmount) > 0) {
      lines.push(
        isAr
          ? `• الخصم: ${formatDocumentMoney(`-${invoice.discountAmount}`, invoice.currencyCode, locale)}`
          : `• Discount: ${formatDocumentMoney(`-${invoice.discountAmount}`, invoice.currencyCode, locale)}`,
      );
    }
    if (Number(invoice.taxAmount) > 0) {
      const mode = invoice.taxInclusive
        ? isAr
          ? "مشمولة"
          : "incl."
        : isAr
          ? "مضافة"
          : "added";
      lines.push(
        isAr
          ? `• الضريبة (${mode}): ${formatDocumentMoney(invoice.taxAmount, invoice.currencyCode, locale)}`
          : `• Tax (${mode}): ${formatDocumentMoney(invoice.taxAmount, invoice.currencyCode, locale)}`,
      );
    }
    lines.push(
      isAr
        ? `• *الإجمالي:* *${formatDocumentMoney(invoice.totalAmount, invoice.currencyCode, locale)}*`
        : `• *Total:* *${formatDocumentMoney(invoice.totalAmount, invoice.currencyCode, locale)}*`,
    );
  }

  if ((scope === "receipt" || scope === "both") && receipt) {
    lines.push("");
    lines.push(isAr ? `🧾 *إيصال دفع:* ${receipt.receiptNumber}` : `🧾 *Payment Receipt:* ${receipt.receiptNumber}`);
    lines.push(
      isAr
        ? `• *المبلغ المستلم:* *${formatDocumentMoney(receipt.amount, receipt.currencyCode, locale)}*`
        : `• *Amount Received:* *${formatDocumentMoney(receipt.amount, receipt.currencyCode, locale)}*`,
    );
    lines.push(
      isAr
        ? `• طريقة الدفع: ${localizePaymentMethod(receipt.paymentMethodCode, receipt.paymentMethodName, locale)}`
        : `• Method: ${localizePaymentMethod(receipt.paymentMethodCode, receipt.paymentMethodName, locale)}`,
    );
    lines.push(
      isAr
        ? `• رقم الدفعة: ${receipt.payment.paymentNumber}`
        : `• Payment #: ${receipt.payment.paymentNumber}`,
    );
    if (receipt.invoice.invoiceNumber) {
      lines.push(
        isAr
          ? `• الفاتورة المرتبطة: ${receipt.invoice.invoiceNumber}`
          : `• Related Invoice: ${receipt.invoice.invoiceNumber}`,
      );
    }
    if (receipt.transactionReference) {
      lines.push(
        isAr
          ? `• مرجع المعاملة: ${receipt.transactionReference}`
          : `• Transaction Ref: ${receipt.transactionReference}`,
      );
    }
    lines.push(
      isAr
        ? `• التاريخ: ${formatDocumentDate(receipt.paymentDate, locale, true)}`
        : `• Payment Date: ${formatDocumentDate(receipt.paymentDate, locale, true)}`,
    );
  }

  if (customNote?.trim()) {
    lines.push("");
    lines.push(isAr ? `📝 *ملاحظة:* ${customNote.trim()}` : `📝 *Note:* ${customNote.trim()}`);
  }

  if (seller?.branchPhone || seller?.orgPhone) {
    lines.push("");
    lines.push(
      isAr
        ? `للاستفسار: ${seller.branchPhone ?? seller.orgPhone}`
        : `Contact: ${seller.branchPhone ?? seller.orgPhone}`,
    );
  }

  return lines.join("\n");
}

export function buildWhatsAppUrl(phone: string, message: string): string | null {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

// --- Paper size persistence ---

const PAPER_SIZE_STORAGE_PREFIX = "gym_doc_paper_size_v1_";

export function getDefaultPaperSize(kind: "invoice" | "receipt"): DocumentPaperSize {
  return kind === "receipt" ? "80mm" : "a4";
}

export function getSavedPaperSize(kind: "invoice" | "receipt"): DocumentPaperSize {
  const fallback = getDefaultPaperSize(kind);
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(`${PAPER_SIZE_STORAGE_PREFIX}${kind}`);
    if (raw === "80mm" || raw === "a5" || raw === "a4") return raw;
  } catch {
    // Ignore storage access errors
  }
  return fallback;
}

export function savePaperSize(kind: "invoice" | "receipt", size: DocumentPaperSize): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${PAPER_SIZE_STORAGE_PREFIX}${kind}`, size);
  } catch {
    // Ignore storage access errors
  }
}
