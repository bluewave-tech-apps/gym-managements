import type { BilingualNamespace } from "@/lib/i18n/types";

const en = {
  "error.title": "Something went wrong",
  "error.retry": "Try again",
  "error.reload": "Reload",
  "error.unexpectedDescription":
    "An unexpected error occurred. Please try again — if the problem persists, contact support with the details below.",
  "error.notFound.title": "Page not found",
  "error.notFound.description": "The page you are looking for does not exist or may have moved.",
  "error.notFound.goHome": "Go to dashboard",
  "error.code.VALIDATION_ERROR": "Please check your input and try again.",
  "error.code.UNAUTHORIZED": "Authentication is required.",
  "error.code.SESSION_EXPIRED": "Your session has expired. Please sign in again.",
  "error.code.FORBIDDEN": "You do not have permission to perform this action.",
  "error.code.ACCOUNT_SUSPENDED": "Your account is currently suspended.",
  "error.code.ORG_SUSPENDED": "This organization is currently suspended.",
  "error.code.EMAIL_MISMATCH": "The email address does not match this account.",
  "error.code.MFA_REQUIRED": "Two-factor verification is required.",
  "error.code.NOT_FOUND": "The requested record could not be found.",
  "error.code.CONFLICT": "This action conflicts with an existing record.",
  "error.code.RATE_LIMITED": "Too many requests. Please wait a moment and try again.",
  "error.code.INTERNAL_ERROR": "An unexpected server error occurred.",
};

const ar: Record<keyof typeof en, string> = {
  "error.title": "حدث خطأ ما",
  "error.retry": "إعادة المحاولة",
  "error.reload": "إعادة التحميل",
  "error.unexpectedDescription":
    "حدث خطأ غير متوقع. يرجى المحاولة مرة أخرى — وإذا استمرت المشكلة، تواصل مع الدعم بالتفاصيل أدناه.",
  "error.notFound.title": "الصفحة غير موجودة",
  "error.notFound.description": "الصفحة التي تبحث عنها غير موجودة أو ربما تم نقلها.",
  "error.notFound.goHome": "الانتقال إلى لوحة التحكم",
  "error.code.VALIDATION_ERROR": "يرجى التحقق من البيانات المدخلة والمحاولة مرة أخرى.",
  "error.code.UNAUTHORIZED": "يجب تسجيل الدخول للمتابعة.",
  "error.code.SESSION_EXPIRED": "انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى.",
  "error.code.FORBIDDEN": "ليس لديك صلاحية لتنفيذ هذا الإجراء.",
  "error.code.ACCOUNT_SUSPENDED": "حسابك موقوف حاليًا.",
  "error.code.ORG_SUSPENDED": "هذه المؤسسة موقوفة حاليًا.",
  "error.code.EMAIL_MISMATCH": "البريد الإلكتروني لا يطابق هذا الحساب.",
  "error.code.MFA_REQUIRED": "مطلوب تأكيد التحقق الثنائي.",
  "error.code.NOT_FOUND": "تعذر العثور على السجل المطلوب.",
  "error.code.CONFLICT": "يتعارض هذا الإجراء مع سجل موجود بالفعل.",
  "error.code.RATE_LIMITED": "عدد الطلبات مرتفع جدًا. يرجى الانتظار قليلًا والمحاولة مرة أخرى.",
  "error.code.INTERNAL_ERROR": "حدث خطأ غير متوقع في الخادم.",
};

export const errorMessages: BilingualNamespace<typeof en> = { en, ar };
