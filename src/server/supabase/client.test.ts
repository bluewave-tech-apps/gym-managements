import { describe, expect, it } from "vitest";
import { getSupabaseServerConfig } from "@/server/supabase/client";

describe("getSupabaseServerConfig", () => {
  it("returns null when Supabase is not configured", () => {
    expect(getSupabaseServerConfig({ SUPABASE_URL: undefined })).toBeNull();
    expect(
      getSupabaseServerConfig({ SUPABASE_URL: undefined, SUPABASE_SECRET_KEY: undefined }),
    ).toBeNull();
    expect(
      getSupabaseServerConfig({
        SUPABASE_URL: "http://localhost:8000",
        SUPABASE_SECRET_KEY: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
      }),
    ).toBeNull();
  });

  it("prefers the new secret key over the legacy service-role key", () => {
    expect(
      getSupabaseServerConfig({
        SUPABASE_URL: "http://localhost:8005",
        SUPABASE_SECRET_KEY: "sb_secret_example",
        SUPABASE_SERVICE_ROLE_KEY: "legacy-service-role",
      }),
    ).toEqual({ url: "http://localhost:8005", secretKey: "sb_secret_example" });
  });

  it("falls back to the legacy service-role key", () => {
    expect(
      getSupabaseServerConfig({
        SUPABASE_URL: "http://localhost:8005",
        SUPABASE_SECRET_KEY: undefined,
        SUPABASE_SERVICE_ROLE_KEY: "legacy-service-role",
      }),
    ).toEqual({ url: "http://localhost:8005", secretKey: "legacy-service-role" });
  });
});
