import { z } from "zod";
import { translate, type AppLocale } from "@/lib/i18n/index";

/**
 * Translate common Zod error strings (from framework-free schemas) into the
 * active locale without altering server-side schema definitions.
 */
const MESSAGE_PATTERN_MAP: Array<{ pattern: RegExp; key: string; extract?: (m: RegExpMatchArray) => Record<string, string | number> }> = [
  { pattern: /^required$/i, key: "validation.required" },
  { pattern: /^first name is required$/i, key: "validation.firstNameRequired" },
  { pattern: /^last name is required$/i, key: "validation.lastNameRequired" },
  { pattern: /^name is required$/i, key: "validation.nameRequired" },
  { pattern: /^code is required$/i, key: "validation.codeRequired" },
  { pattern: /^branch is required$/i, key: "validation.branchRequired" },
  { pattern: /^member is required$/i, key: "validation.memberRequired" },
  { pattern: /^plan is required$/i, key: "validation.planRequired" },
  { pattern: /^reason is required$/i, key: "validation.reasonRequired" },
  { pattern: /^invalid email$/i, key: "validation.invalidEmail" },
  { pattern: /^invalid uuid$/i, key: "validation.invalidUuid" },
  { pattern: /^invalid url$/i, key: "validation.invalidUrl" },
  { pattern: /use yyyy-mm-dd format/i, key: "validation.invalidDate" },
  { pattern: /hh:mm/i, key: "validation.invalidTime" },
  { pattern: /passwords do not match/i, key: "validation.passwordMismatch" },
  { pattern: /password must be at least 8/i, key: "validation.passwordMin" },
  { pattern: /must be greater than (0|zero)/i, key: "validation.positiveNumber" },
  { pattern: /must be (0|zero) or greater/i, key: "validation.nonNegativeNumber" },
  {
    pattern: /string must contain at least (\d+) character/i,
    key: "validation.tooSmallString",
    extract: (m) => ({ min: Number(m[1]) }),
  },
  {
    pattern: /string must contain at most (\d+) character/i,
    key: "validation.tooBigString",
    extract: (m) => ({ max: Number(m[1]) }),
  },
  {
    pattern: /number must be greater than or equal to (-?\d+(?:\.\d+)?)/i,
    key: "validation.tooSmallNumber",
    extract: (m) => ({ min: Number(m[1]) }),
  },
  {
    pattern: /number must be less than or equal to (-?\d+(?:\.\d+)?)/i,
    key: "validation.tooBigNumber",
    extract: (m) => ({ max: Number(m[1]) }),
  },
  {
    pattern: /array must contain at least (\d+) element/i,
    key: "validation.tooSmallArray",
    extract: (m) => ({ min: Number(m[1]) }),
  },
  {
    pattern: /array must contain at most (\d+) element/i,
    key: "validation.tooBigArray",
    extract: (m) => ({ max: Number(m[1]) }),
  },
  { pattern: /^invalid enum value/i, key: "validation.invalidEnum" },
  { pattern: /expected number, received nan/i, key: "validation.invalidNumber" },
  { pattern: /end .*must be after start/i, key: "validation.endAfterStart" },
];

export function translateValidationIssue(issue: z.ZodIssueOptionalMessage, locale: AppLocale): string {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      if (issue.received === "undefined" || issue.received === "null") {
        return translate(locale, "validation.required");
      }
      if (issue.expected === "number") {
        return translate(locale, "validation.invalidNumber");
      }
      return translate(locale, "validation.invalidValue");
    case z.ZodIssueCode.invalid_string:
      if (issue.validation === "email") return translate(locale, "validation.invalidEmail");
      if (issue.validation === "url") return translate(locale, "validation.invalidUrl");
      if (issue.validation === "uuid") return translate(locale, "validation.invalidUuid");
      if (issue.validation === "datetime") return translate(locale, "validation.invalidDateTime");
      if (issue.validation === "date") return translate(locale, "validation.invalidDate");
      if (issue.validation === "time") return translate(locale, "validation.invalidTime");
      return translate(locale, "validation.invalidValue");
    case z.ZodIssueCode.too_small:
      if (issue.type === "string") {
        return Number(issue.minimum) <= 1
          ? translate(locale, "validation.required")
          : translate(locale, "validation.tooSmallString", { min: Number(issue.minimum) });
      }
      if (issue.type === "number") {
        return translate(locale, "validation.tooSmallNumber", { min: Number(issue.minimum) });
      }
      if (issue.type === "array") {
        return translate(locale, "validation.tooSmallArray", { min: Number(issue.minimum) });
      }
      return translate(locale, "validation.invalidValue");
    case z.ZodIssueCode.too_big:
      if (issue.type === "string") {
        return translate(locale, "validation.tooBigString", { max: Number(issue.maximum) });
      }
      if (issue.type === "number") {
        return translate(locale, "validation.tooBigNumber", { max: Number(issue.maximum) });
      }
      if (issue.type === "array") {
        return translate(locale, "validation.tooBigArray", { max: Number(issue.maximum) });
      }
      return translate(locale, "validation.invalidValue");
    case z.ZodIssueCode.invalid_enum_value:
      return translate(locale, "validation.invalidEnum");
    case z.ZodIssueCode.invalid_date:
      return translate(locale, "validation.invalidDate");
    default:
      return translate(locale, "validation.invalidValue");
  }
}

/**
 * Translate a ZodIssue, ZodError, or plain validation error string for display
 * in forms and error alerts.
 */
export function translateValidationError(
  error: z.ZodIssue | z.ZodError | string | null | undefined,
  locale: AppLocale,
): string {
  if (!error) return "";
  if (typeof error === "string") {
    const trimmed = error.trim();
    if (!trimmed) return "";
    if (locale === "en") return trimmed;
    for (const rule of MESSAGE_PATTERN_MAP) {
      const match = trimmed.match(rule.pattern);
      if (match) {
        return translate(locale, rule.key, rule.extract ? rule.extract(match) : undefined);
      }
    }
    if (/required/i.test(trimmed)) return translate(locale, "validation.required");
    if (/invalid/i.test(trimmed)) return translate(locale, "validation.invalidValue");
    return trimmed;
  }
  if (error instanceof z.ZodError) {
    const first = error.issues[0];
    if (!first) return translate(locale, "validation.invalidValue");
    return translateValidationError(first, locale);
  }
  if (locale === "ar") {
    // Prefer message pattern translation if a custom schema message matched
    const byMsg = error.message ? translateValidationError(error.message, "ar") : "";
    if (byMsg && byMsg !== error.message) return byMsg;
    return translateValidationIssue(error, "ar");
  }
  return error.message || translateValidationIssue(error, "en");
}

/** Create a Zod error map bound to a specific locale. */
export function createLocalizedZodErrorMap(locale: AppLocale): z.ZodErrorMap {
  return (issue, ctx) => {
    if (locale === "ar") {
      return { message: translateValidationIssue(issue, "ar") };
    }
    return { message: ctx.defaultError };
  };
}
