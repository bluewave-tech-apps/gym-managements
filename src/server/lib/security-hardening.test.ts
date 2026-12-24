// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  getTrustedSiteOrigin,
  verifySameOriginRequest,
} from "./security";
import { redactSensitiveString, redactSensitiveValue } from "./logger";
import { runWithLogContext, getLogContext } from "./log-context";
import {
  __resetAlertEvaluatorForTests,
  evaluateSecuritySignal,
  signAlertPayload,
} from "@/server/security/alert-evaluator";
import { decodeJwtAmr } from "@/server/auth/cookies";

describe("Security headers & CSP", () => {
  it("emits CSP, CORP, HSTS (prod), and private no-store for non-static responses", () => {
    const headers = buildSecurityHeaders(true, "req-12345678", {
      supabaseUrl: "https://supa.gym.example",
    });
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["cross-origin-resource-policy"]).toBe("same-origin");
    expect(headers["strict-transport-security"]).toContain("max-age=31536000");
    expect(headers["cache-control"]).toBe("private, no-store");
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["content-security-policy"]).toContain("https://supa.gym.example");
    expect(headers["content-security-policy"]).toContain("wss://supa.gym.example");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"]).toContain("upgrade-insecure-requests");
  });

  it("supports nonce-based script-src without unsafe-inline when nonce supplied", () => {
    const csp = buildContentSecurityPolicy(true, { cspNonce: "abc123nonce" });
    expect(csp).toContain("script-src 'self' 'nonce-abc123nonce'");
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
  });

  it("omits cache-control override for static assets", () => {
    const headers = buildSecurityHeaders(true, "req-12345678", { isStaticAsset: true });
    expect(headers["cache-control"]).toBeUndefined();
  });
});

describe("CSRF verifySameOriginRequest", () => {
  it("allows matching Origin and rejects foreign or null Origin", () => {
    const same = new Request("https://app.gym.example/api/sync/push", {
      method: "POST",
      headers: { Origin: "https://app.gym.example", "Sec-Fetch-Site": "same-origin" },
    });
    expect(verifySameOriginRequest(same)).toBe(true);

    const cross = new Request("https://app.gym.example/api/sync/push", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    expect(verifySameOriginRequest(cross)).toBe(false);

    const nullOrigin = new Request("https://app.gym.example/api/sync/push", {
      method: "POST",
      headers: { Origin: "null" },
    });
    expect(verifySameOriginRequest(nullOrigin)).toBe(false);

    const crossFetchSite = new Request("https://app.gym.example/api/sync/push", {
      method: "POST",
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(verifySameOriginRequest(crossFetchSite)).toBe(false);
  });
});

describe("getTrustedSiteOrigin", () => {
  const originalSiteUrl = process.env.SITE_URL;
  afterEach(() => {
    if (originalSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = originalSiteUrl;
  });

  it("throws in production if SITE_URL is missing or non-HTTPS", () => {
    delete process.env.SITE_URL;
    expect(() => getTrustedSiteOrigin(true)).toThrow();

    process.env.SITE_URL = "http://insecure.example";
    expect(() => getTrustedSiteOrigin(true)).toThrow();

    process.env.SITE_URL = "https://app.gym.example/some/path";
    expect(getTrustedSiteOrigin(true)).toBe("https://app.gym.example");
  });
});

describe("Logger redaction & AsyncLocalStorage context", () => {
  it("redacts sensitive keys and embedded JWT/gym tokens/card numbers", () => {
    const fakeJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop";
    expect(redactSensitiveString(`auth=${fakeJwt}`)).toBe("auth=[REDACTED_JWT]");
    expect(redactSensitiveString("Authorization: Bearer supersecretvalue12345")).toBe(
      "Authorization: Bearer [REDACTED]",
    );
    expect(redactSensitiveString("card 4111 1111 1111 1234")).toContain("[REDACTED_CARD_1234]");

    const redacted = redactSensitiveValue({
      nationalId: "29901010101234",
      rawKey: "gmp_secretkey12345",
      qrToken: "gml_opaque12345",
      safeField: "hello",
    }) as Record<string, unknown>;

    expect(redacted.nationalId).toBe("[REDACTED]");
    expect(redacted.rawKey).toBe("[REDACTED]");
    expect(redacted.qrToken).toBe("[REDACTED]");
    expect(redacted.safeField).toBe("hello");
  });

  it("propagates correlation ID across async boundaries", async () => {
    const observed = await runWithLogContext(
      { requestId: "req-xyz", correlationId: "corr-xyz", organizationId: "org-1" },
      async () => {
        await Promise.resolve();
        return getLogContext();
      },
    );
    expect(observed?.requestId).toBe("req-xyz");
    expect(observed?.correlationId).toBe("corr-xyz");
    expect(observed?.organizationId).toBe("org-1");
  });
});

describe("Security Alert Evaluator", () => {
  beforeEach(() => {
    __resetAlertEvaluatorForTests();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fires immediate critical alert for privilege escalation and dedupes within cooldown", () => {
    const first = evaluateSecuritySignal({
      eventType: "privilege_escalation_attempt",
      organizationId: "org-1",
      actorUserId: "u-1",
    });
    expect(first?.severity).toBe("critical");

    const second = evaluateSecuritySignal({
      eventType: "privilege_escalation_attempt",
      organizationId: "org-1",
      actorUserId: "u-1",
    });
    expect(second).toBeNull();
  });

  it("fires high alert on 5th failed login and signs webhook payload with HMAC-SHA256", () => {
    for (let i = 0; i < 4; i++) {
      expect(evaluateSecuritySignal({ eventType: "login_failed", actorUserId: "u-2" })).toBeNull();
    }
    const alert = evaluateSecuritySignal({ eventType: "login_failed", actorUserId: "u-2" });
    expect(alert?.severity).toBe("high");
    expect(alert?.count).toBe(5);

    const sig = signAlertPayload(JSON.stringify(alert), "webhook-secret");
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("decodeJwtAmr", () => {
  it("extracts recovery method from object or string amr claims", () => {
    const payloadObj = Buffer.from(
      JSON.stringify({ sub: "u1", amr: [{ method: "recovery", timestamp: 1 }] }),
    ).toString("base64url");
    expect(decodeJwtAmr(`h.${payloadObj}.s`)).toEqual(["recovery"]);

    const payloadPwd = Buffer.from(JSON.stringify({ sub: "u1", amr: ["password"] })).toString(
      "base64url",
    );
    expect(decodeJwtAmr(`h.${payloadPwd}.s`)).toEqual(["password"]);
    expect(decodeJwtAmr("not-a-jwt")).toEqual([]);
  });
});
