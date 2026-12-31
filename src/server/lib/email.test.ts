// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_ENV = { ...process.env };

function setBaseEnv(overrides: Record<string, string | undefined> = {}) {
  process.env = {
    ...ORIGINAL_ENV,
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/gym",
    SUPABASE_URL: "http://localhost:8005",
    SUPABASE_SECRET_KEY: "sb_secret_opaque_key_should_not_be_used_for_email",
    SUPABASE_SERVICE_ROLE_KEY: "legacy.service.role.jwt",
    EMAIL_FUNCTION_SECRET: "",
    EMAIL_SENDER_NAME: "Gym Test",
    ...overrides,
  };
}

describe("email delivery config and client", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.unstubAllGlobals();
  });

  it("prefers x-email-secret when EMAIL_FUNCTION_SECRET is configured", async () => {
    setBaseEnv({ EMAIL_FUNCTION_SECRET: "shared-secret-64-chars" });
    const { getEmailFunctionConfig } = await import("@/server/env");

    const config = getEmailFunctionConfig();
    expect(config.url).toBe("http://localhost:8005/functions/v1/send-email");
    expect(config.headers["x-email-secret"]).toBe("shared-secret-64-chars");
    expect(config.headers.Authorization).toBeUndefined();
  });

  it("falls back to legacy SUPABASE_SERVICE_ROLE_KEY and never uses opaque SUPABASE_SECRET_KEY", async () => {
    setBaseEnv({
      EMAIL_FUNCTION_SECRET: "",
      SUPABASE_SECRET_KEY: "sb_secret_opaque_key",
      SUPABASE_SERVICE_ROLE_KEY: "eyJ.legacy.jwt",
    });
    const { getEmailFunctionConfig } = await import("@/server/env");

    const config = getEmailFunctionConfig();
    expect(config.headers["x-email-secret"]).toBeUndefined();
    expect(config.headers.Authorization).toBe("Bearer eyJ.legacy.jwt");
  });

  it("returns structured failure when neither EMAIL_FUNCTION_SECRET nor SUPABASE_SERVICE_ROLE_KEY is set", async () => {
    setBaseEnv({
      EMAIL_FUNCTION_SECRET: "",
      SUPABASE_SECRET_KEY: "sb_secret_opaque_key",
      SUPABASE_SERVICE_ROLE_KEY: "",
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { sendTransactionalEmail } = await import("@/server/lib/email");
    const result = await sendTransactionalEmail({
      to: "user@example.com",
      subject: "Invite",
      text: "Hello",
      html: "<p>Hello</p>",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("EMAIL_FUNCTION_SECRET");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends x-email-secret and default sender name on successful dispatch", async () => {
    setBaseEnv({
      EMAIL_FUNCTION_SECRET: "shared-secret-value",
      EMAIL_SENDER_NAME: "Peak Gym",
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, messageId: "msg-123", accepted: ["user@example.com"] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { sendTransactionalEmail } = await import("@/server/lib/email");
    const result = await sendTransactionalEmail({
      to: "user@example.com",
      subject: "Invite",
      text: "Hello",
      html: "<p>Hello</p>",
    });

    expect(result).toEqual({ ok: true, messageId: "msg-123", accepted: ["user@example.com"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:8005/functions/v1/send-email");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-email-secret"]).toBe("shared-secret-value");
    expect(headers.Authorization).toBeUndefined();
    const parsedBody = JSON.parse(String(init.body)) as { fromName?: string };
    expect(parsedBody.fromName).toBe("Peak Gym");
  });

  it("returns structured failure when send-email responds with 401", async () => {
    setBaseEnv({ EMAIL_FUNCTION_SECRET: "wrong-secret" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    const { sendTransactionalEmail } = await import("@/server/lib/email");
    const result = await sendTransactionalEmail({
      to: "user@example.com",
      subject: "Invite",
      text: "Hello",
      html: "<p>Hello</p>",
    });

    expect(result).toEqual({ ok: false, error: "Unauthorized" });
  });
});
