/**
 * Centralized bilingual (EN / AR) denial & decision reason catalog.
 * Authoritative source used by Access Eligibility Engine, backend APIs,
 * immutable attempt logging, and scanner UI.
 */

export type AccessDecision =
  | "ALLOWED"
  | "DENIED"
  | "ALREADY_CHECKED_IN"
  | "MANUAL_REVIEW_REQUIRED";

export type CanonicalDenialCode =
  | "INVALID_QR"
  | "REVOKED_CREDENTIAL"
  | "EXPIRED_CREDENTIAL"
  | "REPLAYED_CREDENTIAL"
  | "INACTIVE_MEMBER"
  | "SUSPENDED_MEMBER"
  | "BLOCKED_MEMBER"
  | "ARCHIVED_MEMBER"
  | "PENDING_MEMBER"
  | "MEMBER_NOT_FOUND"
  | "NO_ACTIVE_SUBSCRIPTION"
  | "SUBSCRIPTION_NOT_STARTED"
  | "EXPIRED_SUBSCRIPTION"
  | "FROZEN_SUBSCRIPTION"
  | "SUSPENDED_SUBSCRIPTION"
  | "CANCELLED_SUBSCRIPTION"
  | "PAYMENT_REQUIREMENT_NOT_MET"
  | "BRANCH_NOT_ALLOWED"
  | "BRANCH_INACTIVE"
  | "ENTITLEMENT_EXHAUSTED"
  | "OUTSIDE_ALLOWED_HOURS"
  | "DUPLICATE_CHECKIN"
  | "ALREADY_CHECKED_IN"
  | "NO_OPEN_SESSION"
  | "DEVICE_NOT_AUTHORIZED"
  | "USER_NOT_AUTHORIZED"
  | "ACCESS_RESTRICTED"
  | "ATTENDANCE_DISABLED"
  | "QR_CHECKIN_DISABLED"
  | "STATIC_QR_DISABLED"
  | "DYNAMIC_QR_DISABLED"
  | "MANUAL_CHECKIN_DISABLED"
  | "MANUAL_CHECKOUT_DISABLED"
  | "BRANCH_QR_INVALID"
  | "BRANCH_QR_REVOKED"
  | "SELF_CHECKIN_DISABLED"
  | "CHALLENGE_EXPIRED"
  | "CHALLENGE_REPLAYED"
  | "CHALLENGE_INVALID"
  | "GPS_PERMISSION_DENIED"
  | "GPS_UNAVAILABLE"
  | "GPS_ACCURACY_TOO_LOW"
  | "OUTSIDE_GEOFENCE"
  | "SELF_CHECKIN_COOLDOWN"
  | "PENDING_RECEPTION_REVIEW";

/** Legacy lowercase codes used by existing `access-engine.ts` tests and DB logs. */
export type LegacyDenialCode =
  | "branch_inactive"
  | "invalid_credential"
  | "credential_revoked"
  | "credential_expired"
  | "credential_replayed"
  | "member_not_found"
  | "member_blocked"
  | "member_suspended"
  | "member_archived"
  | "member_inactive"
  | "member_pending"
  | "no_subscription"
  | "payment_incomplete"
  | "subscription_not_started"
  | "subscription_expired"
  | "subscription_frozen"
  | "subscription_suspended"
  | "subscription_cancelled"
  | "branch_not_allowed"
  | "daily_visit_limit_reached"
  | "outside_allowed_hours"
  | "duplicate_checkin"
  | "already_checked_in"
  | "no_open_session"
  | "device_not_authorized"
  | "user_not_authorized"
  | "access_restricted"
  | "attendance_disabled"
  | "qr_checkin_disabled"
  | "static_qr_disabled"
  | "dynamic_qr_disabled"
  | "manual_checkin_disabled"
  | "manual_checkout_disabled"
  | "branch_qr_invalid"
  | "branch_qr_revoked"
  | "self_checkin_disabled"
  | "challenge_expired"
  | "challenge_replayed"
  | "challenge_invalid"
  | "gps_permission_denied"
  | "gps_unavailable"
  | "gps_accuracy_too_low"
  | "outside_geofence"
  | "self_checkin_cooldown"
  | "pending_reception_review";

export interface DenialReasonMetadata {
  code: CanonicalDenialCode;
  legacyCode: LegacyDenialCode;
  messageEn: string;
  messageAr: string;
  httpStatus: number;
  securitySeverity: "none" | "low" | "medium" | "high";
}

export const DENIAL_REASON_CATALOG: Record<CanonicalDenialCode, DenialReasonMetadata> = {
  INVALID_QR: {
    code: "INVALID_QR",
    legacyCode: "invalid_credential",
    messageEn: "Invalid or unrecognized QR credential.",
    messageAr: "رمز QR غير صالح أو غير معروف.",
    httpStatus: 403,
    securitySeverity: "high",
  },
  REVOKED_CREDENTIAL: {
    code: "REVOKED_CREDENTIAL",
    legacyCode: "credential_revoked",
    messageEn: "This QR credential has been revoked.",
    messageAr: "تم إلغاء صلاحية رمز QR هذا.",
    httpStatus: 403,
    securitySeverity: "medium",
  },
  EXPIRED_CREDENTIAL: {
    code: "EXPIRED_CREDENTIAL",
    legacyCode: "credential_expired",
    messageEn: "This QR credential has expired. Please refresh or reissue.",
    messageAr: "انتهت صلاحية رمز QR هذا. يرجى التحديث أو إعادة الإصدار.",
    httpStatus: 403,
    securitySeverity: "low",
  },
  REPLAYED_CREDENTIAL: {
    code: "REPLAYED_CREDENTIAL",
    legacyCode: "credential_replayed",
    messageEn: "This dynamic QR code has already been used. Please refresh your code.",
    messageAr: "تم استخدام رمز QR الديناميكي هذا مسبقًا. يرجى تحديث الرمز.",
    httpStatus: 403,
    securitySeverity: "high",
  },
  MEMBER_NOT_FOUND: {
    code: "MEMBER_NOT_FOUND",
    legacyCode: "member_not_found",
    messageEn: "Member record not found.",
    messageAr: "لم يتم العثور على سجل العضو.",
    httpStatus: 404,
    securitySeverity: "low",
  },
  INACTIVE_MEMBER: {
    code: "INACTIVE_MEMBER",
    legacyCode: "member_inactive",
    messageEn: "Member account is inactive.",
    messageAr: "حساب العضو غير نشط.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  SUSPENDED_MEMBER: {
    code: "SUSPENDED_MEMBER",
    legacyCode: "member_suspended",
    messageEn: "Member account is suspended.",
    messageAr: "حساب العضو موقوف.",
    httpStatus: 403,
    securitySeverity: "low",
  },
  BLOCKED_MEMBER: {
    code: "BLOCKED_MEMBER",
    legacyCode: "member_blocked",
    messageEn: "Member account is blocked.",
    messageAr: "حساب العضو محظور.",
    httpStatus: 403,
    securitySeverity: "medium",
  },
  ARCHIVED_MEMBER: {
    code: "ARCHIVED_MEMBER",
    legacyCode: "member_archived",
    messageEn: "Member account is archived.",
    messageAr: "حساب العضو مؤرشف.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  PENDING_MEMBER: {
    code: "PENDING_MEMBER",
    legacyCode: "member_pending",
    messageEn: "Member account is pending verification.",
    messageAr: "حساب العضو قيد التحقق.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  NO_ACTIVE_SUBSCRIPTION: {
    code: "NO_ACTIVE_SUBSCRIPTION",
    legacyCode: "no_subscription",
    messageEn: "No active subscription found for this member.",
    messageAr: "لا يوجد اشتراك نشط لهذا العضو.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  SUBSCRIPTION_NOT_STARTED: {
    code: "SUBSCRIPTION_NOT_STARTED",
    legacyCode: "subscription_not_started",
    messageEn: "Subscription has not started yet.",
    messageAr: "لم يبدأ الاشتراك بعد.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  EXPIRED_SUBSCRIPTION: {
    code: "EXPIRED_SUBSCRIPTION",
    legacyCode: "subscription_expired",
    messageEn: "Subscription has expired.",
    messageAr: "انتهت صلاحية الاشتراك.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  FROZEN_SUBSCRIPTION: {
    code: "FROZEN_SUBSCRIPTION",
    legacyCode: "subscription_frozen",
    messageEn: "Subscription is currently frozen.",
    messageAr: "الاشتراك مجمد حاليًا.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  SUSPENDED_SUBSCRIPTION: {
    code: "SUSPENDED_SUBSCRIPTION",
    legacyCode: "subscription_suspended",
    messageEn: "Subscription is currently suspended.",
    messageAr: "الاشتراك موقوف حاليًا.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  CANCELLED_SUBSCRIPTION: {
    code: "CANCELLED_SUBSCRIPTION",
    legacyCode: "subscription_cancelled",
    messageEn: "Subscription has been cancelled.",
    messageAr: "تم إلغاء الاشتراك.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  PAYMENT_REQUIREMENT_NOT_MET: {
    code: "PAYMENT_REQUIREMENT_NOT_MET",
    legacyCode: "payment_incomplete",
    messageEn: "Subscription payment requirement is not met.",
    messageAr: "لم يتم استيفاء متطلبات دفع الاشتراك.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  BRANCH_INACTIVE: {
    code: "BRANCH_INACTIVE",
    legacyCode: "branch_inactive",
    messageEn: "This branch is currently inactive.",
    messageAr: "هذا الفرع غير نشط حاليًا.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  BRANCH_NOT_ALLOWED: {
    code: "BRANCH_NOT_ALLOWED",
    legacyCode: "branch_not_allowed",
    messageEn: "Membership does not permit access to this branch.",
    messageAr: "لا يسمح الاشتراك بالدخول إلى هذا الفرع.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  ENTITLEMENT_EXHAUSTED: {
    code: "ENTITLEMENT_EXHAUSTED",
    legacyCode: "daily_visit_limit_reached",
    messageEn: "Daily visit limit or access entitlement has been exhausted.",
    messageAr: "تم استنفاد الحد اليومي للزيارات أو استحقاق الدخول.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  OUTSIDE_ALLOWED_HOURS: {
    code: "OUTSIDE_ALLOWED_HOURS",
    legacyCode: "outside_allowed_hours",
    messageEn: "Entry is outside the allowed hours for this membership plan.",
    messageAr: "الوقت الحالي خارج ساعات الدخول المسموح بها لهذه الباقة.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  DUPLICATE_CHECKIN: {
    code: "DUPLICATE_CHECKIN",
    legacyCode: "duplicate_checkin",
    messageEn: "Duplicate check-in prevented within the configured cooldown interval.",
    messageAr: "تم منع تسجيل الدخول المكرر خلال الفترة الزمنية المحددة.",
    httpStatus: 409,
    securitySeverity: "low",
  },
  ALREADY_CHECKED_IN: {
    code: "ALREADY_CHECKED_IN",
    legacyCode: "already_checked_in",
    messageEn: "Member already has an open attendance session. Check out first.",
    messageAr: "لدى العضو جلسة حضور مفتوحة بالفعل. يجب تسجيل الخروج أولًا.",
    httpStatus: 409,
    securitySeverity: "none",
  },
  NO_OPEN_SESSION: {
    code: "NO_OPEN_SESSION",
    legacyCode: "no_open_session",
    messageEn: "No open attendance session found to check out.",
    messageAr: "لا توجد جلسة حضور مفتوحة لتسجيل الخروج.",
    httpStatus: 409,
    securitySeverity: "none",
  },
  DEVICE_NOT_AUTHORIZED: {
    code: "DEVICE_NOT_AUTHORIZED",
    legacyCode: "device_not_authorized",
    messageEn: "Scanner device is not authorized for this branch.",
    messageAr: "جهاز المسح غير مصرح له بالعمل في هذا الفرع.",
    httpStatus: 403,
    securitySeverity: "high",
  },
  USER_NOT_AUTHORIZED: {
    code: "USER_NOT_AUTHORIZED",
    legacyCode: "user_not_authorized",
    messageEn: "You are not authorized to perform this attendance action.",
    messageAr: "ليس لديك صلاحية لتنفيذ هذا الإجراء.",
    httpStatus: 403,
    securitySeverity: "medium",
  },
  ACCESS_RESTRICTED: {
    code: "ACCESS_RESTRICTED",
    legacyCode: "access_restricted",
    messageEn: "Access is restricted by gym policy.",
    messageAr: "الدخول مقيد وفقًا لسياسة النادي.",
    httpStatus: 403,
    securitySeverity: "low",
  },
  ATTENDANCE_DISABLED: {
    code: "ATTENDANCE_DISABLED",
    legacyCode: "attendance_disabled",
    messageEn: "Attendance recording is currently disabled by policy.",
    messageAr: "تم تعطيل تسجيل الحضور حاليًا وفقًا للسياسة.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  QR_CHECKIN_DISABLED: {
    code: "QR_CHECKIN_DISABLED",
    legacyCode: "qr_checkin_disabled",
    messageEn: "QR check-in is currently disabled by policy.",
    messageAr: "تم تعطيل تسجيل الدخول برمز QR حاليًا وفقًا للسياسة.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  STATIC_QR_DISABLED: {
    code: "STATIC_QR_DISABLED",
    legacyCode: "static_qr_disabled",
    messageEn: "Static QR membership cards are disabled by policy.",
    messageAr: "تم تعطيل بطاقات QR الثابتة وفقًا للسياسة.",
    httpStatus: 403,
    securitySeverity: "medium",
  },
  DYNAMIC_QR_DISABLED: {
    code: "DYNAMIC_QR_DISABLED",
    legacyCode: "dynamic_qr_disabled",
    messageEn: "Dynamic QR credentials are disabled by policy.",
    messageAr: "تم تعطيل رموز QR الديناميكية وفقًا للسياسة.",
    httpStatus: 403,
    securitySeverity: "low",
  },
  MANUAL_CHECKIN_DISABLED: {
    code: "MANUAL_CHECKIN_DISABLED",
    legacyCode: "manual_checkin_disabled",
    messageEn: "Manual check-in is disabled by policy.",
    messageAr: "تم تعطيل تسجيل الدخول اليدوي وفقًا للسياسة.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  MANUAL_CHECKOUT_DISABLED: {
    code: "MANUAL_CHECKOUT_DISABLED",
    legacyCode: "manual_checkout_disabled",
    messageEn: "Manual check-out is disabled by policy.",
    messageAr: "تم تعطيل تسجيل الخروج اليدوي وفقًا للسياسة.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  BRANCH_QR_INVALID: {
    code: "BRANCH_QR_INVALID",
    legacyCode: "branch_qr_invalid",
    messageEn: "This branch QR code is invalid or no longer recognized.",
    messageAr: "رمز QR الخاص بالفرع غير صالح أو غير معروف.",
    httpStatus: 404,
    securitySeverity: "medium",
  },
  BRANCH_QR_REVOKED: {
    code: "BRANCH_QR_REVOKED",
    legacyCode: "branch_qr_revoked",
    messageEn: "This branch QR code has been revoked. Please ask reception for the latest QR poster.",
    messageAr: "تم إلغاء صلاحية رمز QR الخاص بالفرع. يرجى سؤال الاستقبال عن الرمز الجديد.",
    httpStatus: 403,
    securitySeverity: "medium",
  },
  SELF_CHECKIN_DISABLED: {
    code: "SELF_CHECKIN_DISABLED",
    legacyCode: "self_checkin_disabled",
    messageEn: "Member self-check-in is currently disabled for this branch.",
    messageAr: "تسجيل الدخول الذاتي للأعضاء معطّل حاليًا لهذا الفرع.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  CHALLENGE_EXPIRED: {
    code: "CHALLENGE_EXPIRED",
    legacyCode: "challenge_expired",
    messageEn: "Your check-in session expired. Please tap Retry to start a fresh verification.",
    messageAr: "انتهت صلاحية جلسة تسجيل الدخول. يرجى إعادة المحاولة لبدء تحقق جديد.",
    httpStatus: 403,
    securitySeverity: "low",
  },
  CHALLENGE_REPLAYED: {
    code: "CHALLENGE_REPLAYED",
    legacyCode: "challenge_replayed",
    messageEn: "This check-in challenge was already used. Please start a new check-in.",
    messageAr: "تم استخدام طلب التحقق هذا مسبقًا. يرجى بدء تسجيل دخول جديد.",
    httpStatus: 409,
    securitySeverity: "high",
  },
  CHALLENGE_INVALID: {
    code: "CHALLENGE_INVALID",
    legacyCode: "challenge_invalid",
    messageEn: "Check-in verification could not be validated. Please try again.",
    messageAr: "تعذّر التحقق من صلاحية طلب تسجيل الدخول. يرجى المحاولة مرة أخرى.",
    httpStatus: 403,
    securitySeverity: "high",
  },
  GPS_PERMISSION_DENIED: {
    code: "GPS_PERMISSION_DENIED",
    legacyCode: "gps_permission_denied",
    messageEn: "Location permission was denied. Enable location access or visit reception to confirm your arrival.",
    messageAr: "تم رفض إذن الموقع. فعّل خدمة الموقع أو راجع الاستقبال لتأكيد حضورك.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  GPS_UNAVAILABLE: {
    code: "GPS_UNAVAILABLE",
    legacyCode: "gps_unavailable",
    messageEn: "Your location could not be determined right now. Please move near an entrance or ask reception.",
    messageAr: "تعذّر تحديد موقعك حاليًا. يرجى الاقتراب من المدخل أو مراجعة الاستقبال.",
    httpStatus: 403,
    securitySeverity: "none",
  },
  GPS_ACCURACY_TOO_LOW: {
    code: "GPS_ACCURACY_TOO_LOW",
    legacyCode: "gps_accuracy_too_low",
    messageEn: "Location signal accuracy is too low to confirm presence automatically.",
    messageAr: "دقة إشارة الموقع منخفضة جدًا لتأكيد التواجد تلقائيًا.",
    httpStatus: 403,
    securitySeverity: "low",
  },
  OUTSIDE_GEOFENCE: {
    code: "OUTSIDE_GEOFENCE",
    legacyCode: "outside_geofence",
    messageEn: "You appear to be outside this branch's check-in zone. Please check in upon arrival or ask reception.",
    messageAr: "يبدو أنك خارج نطاق تسجيل الدخول لهذا الفرع. يرجى تسجيل الدخول عند الوصول أو مراجعة الاستقبال.",
    httpStatus: 403,
    securitySeverity: "medium",
  },
  SELF_CHECKIN_COOLDOWN: {
    code: "SELF_CHECKIN_COOLDOWN",
    legacyCode: "self_checkin_cooldown",
    messageEn: "You checked in recently. Please wait before checking in again or ask reception for assistance.",
    messageAr: "لقد سجّلت دخولك مؤخرًا. يرجى الانتظار قبل تسجيل الدخول مرة أخرى أو مراجعة الاستقبال.",
    httpStatus: 409,
    securitySeverity: "none",
  },
  PENDING_RECEPTION_REVIEW: {
    code: "PENDING_RECEPTION_REVIEW",
    legacyCode: "pending_reception_review",
    messageEn: "Your check-in request has been sent to reception for quick confirmation.",
    messageAr: "تم إرسال طلب تسجيل دخولك إلى الاستقبال للتأكيد السريع.",
    httpStatus: 409,
    securitySeverity: "none",
  },
};

const LEGACY_TO_CANONICAL: Record<LegacyDenialCode, CanonicalDenialCode> = Object.values(
  DENIAL_REASON_CATALOG,
).reduce(
  (acc, item) => {
    acc[item.legacyCode] = item.code;
    return acc;
  },
  {} as Record<LegacyDenialCode, CanonicalDenialCode>,
);

export function getDenialReason(code: CanonicalDenialCode | LegacyDenialCode): DenialReasonMetadata {
  if (code in DENIAL_REASON_CATALOG) {
    return DENIAL_REASON_CATALOG[code as CanonicalDenialCode];
  }
  const mapped = LEGACY_TO_CANONICAL[code as LegacyDenialCode];
  return DENIAL_REASON_CATALOG[mapped ?? "ACCESS_RESTRICTED"];
}

export function getLocalizedDenialMessage(
  code: string | null | undefined,
  locale: "en" | "ar",
  fallback?: string | null,
): string | null {
  if (!code) return fallback ?? null;
  const meta =
    code in DENIAL_REASON_CATALOG
      ? DENIAL_REASON_CATALOG[code as CanonicalDenialCode]
      : code in LEGACY_TO_CANONICAL
        ? DENIAL_REASON_CATALOG[LEGACY_TO_CANONICAL[code as LegacyDenialCode]]
        : null;
  if (!meta) return fallback ?? null;
  return locale === "ar" ? meta.messageAr : meta.messageEn;
}
