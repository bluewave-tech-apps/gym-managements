import { describe, expect, it } from "vitest";
import { getSecurityHeaders, getSessionCookieOptions } from "@/server/lib/security";

describe("getSecurityHeaders", () => {
  it("includes the core OWASP header set", () => {
    const headers = getSecurityHeaders({ isProduction: true, isDevelopment: false });
    expect(headers["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  });

  it("only sends HSTS in production and unsafe-eval only in development", () => {
    const prod = getSecurityHeaders({ isProduction: true, isDevelopment: false });
    const dev = getSecurityHeaders({ isProduction: false, isDevelopment: true });
    expect(prod["Strict-Transport-Security"]).toContain("max-age=");
    expect(prod["Content-Security-Policy"]).not.toContain("unsafe-eval");
    expect(dev["Strict-Transport-Security"]).toBeUndefined();
    expect(dev["Content-Security-Policy"]).toContain("unsafe-eval");
  });
});

describe("getSessionCookieOptions", () => {
  it("is httpOnly + lax, secure only in production", () => {
    expect(getSessionCookieOptions(true).secure).toBe(true);
    expect(getSessionCookieOptions(false).secure).toBe(false);
    expect(getSessionCookieOptions(true)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    });
  });
});
