/**
 * Bilingual (EN/AR, LTR/RTL) transactional email templates for employee onboarding.
 * Security rules:
 *  - Every dynamic string interpolated into HTML MUST pass through `escapeHtml`.
 *  - Never include plaintext passwords or reusable secrets in any template.
 */

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.toString();
  } catch {
    // fall through
  }
  return "#";
}

function wrapLayout(opts: {
  locale: "en" | "ar";
  orgName: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote: string;
  supportEmail?: string | null;
}): string {
  const dir = opts.locale === "ar" ? "rtl" : "ltr";
  const align = opts.locale === "ar" ? "right" : "left";
  const button =
    opts.ctaLabel && opts.ctaUrl
      ? `<div style="margin:28px 0;text-align:${align};">
           <a href="${escapeHtml(safeUrl(opts.ctaUrl))}"
              style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;">
             ${escapeHtml(opts.ctaLabel)}
           </a>
         </div>
         <p style="font-size:12px;color:#64748b;word-break:break-all;margin:0 0 16px;">
           ${opts.locale === "ar" ? "أو انسخ الرابط التالي:" : "Or copy and paste this link:"}<br/>
           <a href="${escapeHtml(safeUrl(opts.ctaUrl))}" style="color:#0f172a;">${escapeHtml(safeUrl(opts.ctaUrl))}</a>
         </p>`
      : "";

  const supportLine = opts.supportEmail
    ? `<p style="font-size:12px;color:#64748b;margin:8px 0 0;">
         ${opts.locale === "ar" ? "للمساعدة تواصل معنا عبر:" : "Need help? Contact"} 
         <a href="mailto:${escapeHtml(opts.supportEmail)}" style="color:#0f172a;">${escapeHtml(opts.supportEmail)}</a>
       </p>`
    : "";

  return `<!doctype html>
<html lang="${opts.locale}" dir="${dir}">
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'IBM Plex Sans Arabic',Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
    <div style="background:#0f172a;color:#ffffff;padding:20px 28px;text-align:${align};">
      <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;opacity:0.8;">${escapeHtml(opts.orgName)}</div>
      <h1 style="margin:6px 0 0;font-size:20px;font-weight:600;">${escapeHtml(opts.heading)}</h1>
    </div>
    <div style="padding:28px;font-size:14px;line-height:1.65;text-align:${align};color:#1e293b;">
      ${opts.bodyHtml}
      ${button}
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 16px;" />
      <p style="font-size:12px;color:#64748b;margin:0;">${escapeHtml(opts.footerNote)}</p>
      ${supportLine}
    </div>
  </div>
</body>
</html>`;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export function buildEmployeeInvitationEmail(input: {
  orgName: string;
  inviteeName: string;
  inviterName: string;
  acceptUrl: string;
  expiresAt: Date;
  message?: string | null;
  supportEmail?: string | null;
  locale?: "en" | "ar";
}): RenderedEmail {
  const locale = input.locale ?? "en";
  const expiryStr = input.expiresAt.toUTCString();
  const safeMsg = input.message?.trim() ?? "";

  if (locale === "ar") {
    const subject = `دعوة للانضمام إلى فريق ${input.orgName}`;
    const msgHtml = safeMsg
      ? `<blockquote style="margin:16px 0;padding:12px 16px;background:#f1f5f9;border-right:3px solid #0f172a;border-radius:4px;">${escapeHtml(safeMsg)}</blockquote>`
      : "";
    const bodyHtml = `
      <p>مرحباً <strong>${escapeHtml(input.inviteeName)}</strong>،</p>
      <p>قام <strong>${escapeHtml(input.inviterName)}</strong> بدعوتك للانضمام إلى <strong>${escapeHtml(input.orgName)}</strong>.</p>
      ${msgHtml}
      <p>لإكمال تفعيل حسابك، يرجى فتح رابط الدعوة، وتعيين كلمة المرور الخاصة بك، ثم تفعيل المصادقة الثنائية (MFA) الإلزامية.</p>
      <p style="font-size:13px;color:#475569;">تنتهي صلاحية هذه الدعوة في: <strong>${escapeHtml(expiryStr)}</strong></p>`;
    const text = [
      `مرحباً ${input.inviteeName}،`,
      `قام ${input.inviterName} بدعوتك للانضمام إلى ${input.orgName}.`,
      safeMsg ? `رسالة: ${safeMsg}` : "",
      `رابط التفعيل: ${input.acceptUrl}`,
      `تنتهي الصلاحية في: ${expiryStr}`,
      `ملاحظة: ستحتاج لتعيين كلمة مرور خاصة بك وتفعيل المصادقة الثنائية (MFA) قبل الدخول.`,
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      subject,
      text,
      html: wrapLayout({
        locale,
        orgName: input.orgName,
        heading: "دعوة انضمام للموظف",
        bodyHtml,
        ctaLabel: "قبول الدعوة وإعداد الحساب",
        ctaUrl: input.acceptUrl,
        footerNote: "هذه الدعوة للاستخدام لمرة واحدة فقط. إذا لم تتوقع هذه الرسالة، يمكنك تجاهلها بأمان.",
        supportEmail: input.supportEmail,
      }),
    };
  }

  const subject = `You're invited to join ${input.orgName}`;
  const msgHtml = safeMsg
    ? `<blockquote style="margin:16px 0;padding:12px 16px;background:#f1f5f9;border-left:3px solid #0f172a;border-radius:4px;">${escapeHtml(safeMsg)}</blockquote>`
    : "";
  const bodyHtml = `
    <p>Hello <strong>${escapeHtml(input.inviteeName)}</strong>,</p>
    <p><strong>${escapeHtml(input.inviterName)}</strong> has invited you to join <strong>${escapeHtml(input.orgName)}</strong> as a staff member.</p>
    ${msgHtml}
    <p>To activate your account, open the link below, set your own password, and complete mandatory Multi-Factor Authentication (MFA) setup.</p>
    <p style="font-size:13px;color:#475569;">This single-use invitation expires on: <strong>${escapeHtml(expiryStr)}</strong></p>`;
  const text = [
    `Hello ${input.inviteeName},`,
    `${input.inviterName} has invited you to join ${input.orgName} as a staff member.`,
    safeMsg ? `Message: ${safeMsg}` : "",
    `Accept invitation: ${input.acceptUrl}`,
    `Expires on: ${expiryStr}`,
    `Security note: You will be required to set your own password and enroll in MFA before accessing the application.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    subject,
    text,
    html: wrapLayout({
      locale,
      orgName: input.orgName,
      heading: "Employee Invitation",
      bodyHtml,
      ctaLabel: "Accept Invitation & Set Up Account",
      ctaUrl: input.acceptUrl,
      footerNote:
        "This single-use link is personal to you. If you were not expecting this invitation, you can safely ignore this email.",
      supportEmail: input.supportEmail,
    }),
  };
}

export function buildEmployeeSetupLinkEmail(input: {
  orgName: string;
  fullName: string;
  setupUrl: string;
  supportEmail?: string | null;
  locale?: "en" | "ar";
}): RenderedEmail {
  const locale = input.locale ?? "en";
  if (locale === "ar") {
    return {
      subject: `إعداد حسابك في ${input.orgName}`,
      text: `مرحباً ${input.fullName}،\n\nتم إنشاء حساب الموظف الخاص بك في ${input.orgName}.\nاستخدم الرابط التالي لتعيين كلمة المرور وإعداد المصادقة الثنائية (MFA):\n${input.setupUrl}`,
      html: wrapLayout({
        locale,
        orgName: input.orgName,
        heading: "إكمال إعداد حسابك",
        bodyHtml: `<p>مرحباً <strong>${escapeHtml(input.fullName)}</strong>،</p>
          <p>تم إنشاء حسابك في <strong>${escapeHtml(input.orgName)}</strong>. اضغط على الزر أدناه لتعيين كلمة المرور الخاصة بك ثم إكمال تفعيل المصادقة الثنائية (MFA).</p>`,
        ctaLabel: "تعيين كلمة المرور",
        ctaUrl: input.setupUrl,
        footerNote: "لا نرسل كلمات المرور عبر البريد الإلكتروني أبداً. هذا الرابط للاستخدام لمرة واحدة.",
        supportEmail: input.supportEmail,
      }),
    };
  }

  return {
    subject: `Complete your ${input.orgName} account setup`,
    text: `Hello ${input.fullName},\n\nYour employee account at ${input.orgName} has been created.\nUse this one-time link to set your password and complete mandatory MFA enrollment:\n${input.setupUrl}`,
    html: wrapLayout({
      locale,
      orgName: input.orgName,
      heading: "Complete Your Account Setup",
      bodyHtml: `<p>Hello <strong>${escapeHtml(input.fullName)}</strong>,</p>
        <p>Your employee account at <strong>${escapeHtml(input.orgName)}</strong> has been created. Use the secure one-time link below to choose your password and enroll in mandatory Multi-Factor Authentication (MFA).</p>`,
      ctaLabel: "Set Your Password",
      ctaUrl: input.setupUrl,
      footerNote: "We never send passwords by email. This setup link is time-limited and single-use.",
      supportEmail: input.supportEmail,
    }),
  };
}

export function buildEmployeePasswordResetEmail(input: {
  orgName: string;
  fullName: string;
  resetUrl: string;
  supportEmail?: string | null;
  locale?: "en" | "ar";
}): RenderedEmail {
  const locale = input.locale ?? "en";
  if (locale === "ar") {
    return {
      subject: `طلب إعادة تعيين كلمة المرور — ${input.orgName}`,
      text: `مرحباً ${input.fullName}،\n\nقام أحد المسؤولين بطلب إعادة تعيين كلمة المرور لحسابك في ${input.orgName}.\nاستخدم الرابط التالي لاختيار كلمة مرور جديدة:\n${input.resetUrl}`,
      html: wrapLayout({
        locale,
        orgName: input.orgName,
        heading: "إعادة تعيين كلمة المرور",
        bodyHtml: `<p>مرحباً <strong>${escapeHtml(input.fullName)}</strong>،</p>
          <p>قام أحد المسؤولين المعتمدين ببدء إعادة تعيين إلزامية لكلمة المرور لحسابك في <strong>${escapeHtml(input.orgName)}</strong>.</p>`,
        ctaLabel: "اختيار كلمة مرور جديدة",
        ctaUrl: input.resetUrl,
        footerNote: "إذا لم تتوقع هذا الإجراء، يرجى التواصل مع مسؤول النظام فوراً.",
        supportEmail: input.supportEmail,
      }),
    };
  }

  return {
    subject: `Password reset required — ${input.orgName}`,
    text: `Hello ${input.fullName},\n\nAn administrator initiated a forced password reset for your ${input.orgName} account.\nUse this link to set a new password:\n${input.resetUrl}`,
    html: wrapLayout({
      locale,
      orgName: input.orgName,
      heading: "Password Reset Required",
      bodyHtml: `<p>Hello <strong>${escapeHtml(input.fullName)}</strong>,</p>
        <p>An authorized administrator initiated a mandatory password reset for your <strong>${escapeHtml(input.orgName)}</strong> account. Please choose a new password using the link below.</p>`,
      ctaLabel: "Set New Password",
      ctaUrl: input.resetUrl,
      footerNote: "If you did not expect this reset, contact your organization administrator immediately.",
      supportEmail: input.supportEmail,
    }),
  };
}

export function buildEmployeeApprovalEmail(input: {
  orgName: string;
  fullName: string;
  decision: "approved" | "rejected";
  loginUrl: string;
  reason?: string | null;
  supportEmail?: string | null;
  locale?: "en" | "ar";
}): RenderedEmail {
  const locale = input.locale ?? "en";
  if (input.decision === "approved") {
    return locale === "ar"
      ? {
          subject: `تمت الموافقة على حساب الموظف — ${input.orgName}`,
          text: `مرحباً ${input.fullName}،\n\nتمت الموافقة على حسابك في ${input.orgName}. يمكنك تسجيل الدخول عبر: ${input.loginUrl}`,
          html: wrapLayout({
            locale,
            orgName: input.orgName,
            heading: "تمت الموافقة على حسابك",
            bodyHtml: `<p>مرحباً <strong>${escapeHtml(input.fullName)}</strong>،</p>
              <p>تمت الموافقة على انضمامك إلى <strong>${escapeHtml(input.orgName)}</strong>. عند تسجيل الدخول، قد يُطلب منك إكمال إعداد كلمة المرور والمصادقة الثنائية (MFA).</p>`,
            ctaLabel: "تسجيل الدخول",
            ctaUrl: input.loginUrl,
            footerNote: "جميع الصلاحيات تخضع لدورك المعتمد.",
            supportEmail: input.supportEmail,
          }),
        }
      : {
          subject: `Your employee account has been approved — ${input.orgName}`,
          text: `Hello ${input.fullName},\n\nYour employee account at ${input.orgName} has been approved. Sign in at: ${input.loginUrl}`,
          html: wrapLayout({
            locale,
            orgName: input.orgName,
            heading: "Employee Account Approved",
            bodyHtml: `<p>Hello <strong>${escapeHtml(input.fullName)}</strong>,</p>
              <p>Your employee account at <strong>${escapeHtml(input.orgName)}</strong> has been approved. On sign-in, you will complete any remaining password setup and mandatory MFA enrollment.</p>`,
            ctaLabel: "Sign In",
            ctaUrl: input.loginUrl,
            footerNote: "Access is scoped to your assigned roles and branches.",
            supportEmail: input.supportEmail,
          }),
        };
  }

  const reasonText = input.reason?.trim() ?? "";
  return locale === "ar"
    ? {
        subject: `تحديث حول طلب انضمامك — ${input.orgName}`,
        text: `مرحباً ${input.fullName}،\n\nلم تتم الموافقة على طلب انضمامك إلى ${input.orgName}.${reasonText ? `\nالسبب: ${reasonText}` : ""}`,
        html: wrapLayout({
          locale,
          orgName: input.orgName,
          heading: "تحديث حالة الطلب",
          bodyHtml: `<p>مرحباً <strong>${escapeHtml(input.fullName)}</strong>،</p>
            <p>نأسف لإبلاغك بأنه لم تتم الموافقة على طلب انضمامك إلى <strong>${escapeHtml(input.orgName)}</strong>.</p>
            ${reasonText ? `<p><strong>السبب:</strong> ${escapeHtml(reasonText)}</p>` : ""}`,
          footerNote: "يمكنك التواصل مع مسؤول الموارد البشرية لمزيد من التفاصيل.",
          supportEmail: input.supportEmail,
        }),
      }
    : {
        subject: `Update on your registration request — ${input.orgName}`,
        text: `Hello ${input.fullName},\n\nYour registration request for ${input.orgName} was not approved.${reasonText ? `\nReason: ${reasonText}` : ""}`,
        html: wrapLayout({
          locale,
          orgName: input.orgName,
          heading: "Registration Request Update",
          bodyHtml: `<p>Hello <strong>${escapeHtml(input.fullName)}</strong>,</p>
            <p>Your employee registration request for <strong>${escapeHtml(input.orgName)}</strong> was not approved.</p>
            ${reasonText ? `<p><strong>Reason:</strong> ${escapeHtml(reasonText)}</p>` : ""}`,
          footerNote: "Contact your organization HR administrator if you have questions.",
          supportEmail: input.supportEmail,
        }),
      };
}
