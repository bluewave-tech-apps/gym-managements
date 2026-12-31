import { describe, expect, it } from "vitest";
import {
  buildEmployeeApprovalEmail,
  buildEmployeeInvitationEmail,
  buildEmployeePasswordResetEmail,
  buildEmployeeSetupLinkEmail,
  escapeHtml,
} from "@/server/lib/email-templates";

describe("email-templates", () => {
  it("escapes HTML/XSS payloads in invitation fields", () => {
    const rendered = buildEmployeeInvitationEmail({
      orgName: 'Gym <script>alert("x")</script>',
      inviteeName: "<b>Jane</b>",
      inviterName: "Admin & Co",
      acceptUrl: "https://example.com/invitations/accept?token=abc",
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      message: '<img src=x onerror="alert(1)">',
      locale: "en",
    });

    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).not.toContain("<img src=x");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).toContain("Admin &amp; Co");
  });

  it("renders RTL Arabic invitation email cleanly", () => {
    const rendered = buildEmployeeInvitationEmail({
      orgName: "نادي القمة",
      inviteeName: "أحمد",
      inviterName: "محمد",
      acceptUrl: "https://example.com/invitations/accept?token=xyz",
      expiresAt: new Date("2027-01-01T00:00:00Z"),
      locale: "ar",
    });
    expect(rendered.html).toContain('dir="rtl"');
    expect(rendered.html).toContain('lang="ar"');
    expect(rendered.subject).toContain("نادي القمة");
  });

  it("blocks javascript: URLs in CTA links", () => {
    const rendered = buildEmployeeSetupLinkEmail({
      orgName: "Peak Gym",
      fullName: "Alex",
      setupUrl: "javascript:alert(1)",
      locale: "en",
    });
    expect(rendered.html).not.toContain("javascript:");
  });

  it("renders password reset and approval emails without leaking secrets", () => {
    const reset = buildEmployeePasswordResetEmail({
      orgName: "Peak Gym",
      fullName: "Alex",
      resetUrl: "https://example.com/reset-password",
    });
    const approved = buildEmployeeApprovalEmail({
      orgName: "Peak Gym",
      fullName: "Alex",
      decision: "approved",
      loginUrl: "https://example.com/login",
    });
    const rejected = buildEmployeeApprovalEmail({
      orgName: "Peak Gym",
      fullName: "Alex",
      decision: "rejected",
      loginUrl: "https://example.com/login",
      reason: "Role filled",
      locale: "en",
    });

    expect(reset.html).toContain("Password Reset Required");
    expect(approved.html).toContain("Employee Account Approved");
    expect(rejected.html).toContain("Role filled");
    expect(escapeHtml(`'"&<>`)).toBe("&#39;&quot;&amp;&lt;&gt;");
  });
});
